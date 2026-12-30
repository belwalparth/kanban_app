"""Per-user undo stacks derived from immutable events; inverses use the typed engine."""
import json
import uuid
from typing import Annotated, Literal
from fastapi import APIRouter, HTTPException, Query
from pydantic import StringConstraints
from pydantic import Field
from app.authorization import board_context, require_authorized, card_actions
from app.boards import BoardId, CurrentUser, DatabasePath, check_board_access, apply_in_transaction
from app.database import begin_read, begin_write, connection
from app.events import append_event, card_snapshot, column_snapshot
from app.models import StrictModel, BoardState
from app.normalization import read_normalized
from app.operations import OperationBatch

router = APIRouter(tags=['history'])
REVERSIBLE = "'create_card','update_card','move_card','delete_card','restore_card','rename_column','assign','unassign'"


class HistoryTarget(StrictModel):
    group_id: Annotated[str, StringConstraints(pattern=r'^[a-f0-9]{32}$')]


def stacks(db, board_id, user_id):
    groups = [dict(row) for row in db.execute(f'''SELECT group_id,action,related_group_id,MIN(seq) AS first_seq,
        MIN(source) AS source,MIN(operation) AS operation,COUNT(*) AS count,
        MIN(CASE WHEN operation IN ({REVERSIBLE}) THEN 1 ELSE 0 END) AS reversible
        FROM board_events WHERE board_id = ? AND actor_id = ?
        GROUP BY group_id,action,related_group_id ORDER BY first_seq''', (board_id, user_id))]
    undo, redo, roots = [], [], set()
    by_id = {group['group_id']: group for group in groups}
    for group in groups:
        id = group['group_id']
        related = group['related_group_id']
        if group['action'] == 'apply':
            redo.clear()
            if group['reversible']:
                roots.add(id)
                undo.append((id, id))
        elif group['action'] == 'undo' and undo and undo[-1][0] == related:
            undo.pop()
            redo.append((related, id))
        elif group['action'] == 'redo' and redo and redo[-1][0] == related:
            redo.pop()
            undo.append((related, id))
    def public(entries):
        if not entries:
            return None
        root, incarnation = entries[-1]
        original = by_id[root]
        return {'group_id': incarnation, 'source': original['source'], 'operation': original['operation'] if original['count'] == 1 else 'bulk_change', 'count': original['count']}
    return undo, redo, roots - {root for root, _ in undo}, {'undo': public(undo), 'redo': public(redo)}


def changed(current=None, message='This data changed since your action. Review its history before undoing or redoing.'):
    raise HTTPException(409, {'message': message, 'current': current})


def group_events(db, board_id, group_id):
    return [{**dict(row), 'before': json.loads(row['before_json']), 'after': json.loads(row['after_json'])}
            for row in db.execute('SELECT * FROM board_events WHERE board_id = ? AND group_id = ? ORDER BY seq', (board_id, group_id))]


def verify_guards(db, board_id, user_id, events, inactive_roots):
    latest = {(event['entity_type'], event['entity_id']): event for event in events if event['entity_type'] in ('card', 'column')}
    for (kind, id), event in latest.items():
        expected = event['after']
        current = card_snapshot(db, board_id, id) if kind == 'card' else column_snapshot(db, board_id, id)
        keys = ('title', 'details', 'column_id', 'deleted_at', 'assignee_ids') if kind == 'card' else ('title',)
        if current is None or any(current[key] != expected[key] for key in keys):
            changed(current)
        version = expected['version']
        if current['version'] == version:
            continue
        # Own later steps can have been undone, leaving equal data with newer versions.
        # Other actors, unrecorded writes and incomplete version chains remain conflicts.
        for row in db.execute('''SELECT actor_id,action,group_id,before_json,after_json FROM board_events
            WHERE board_id = ? AND entity_type = ? AND entity_id = ? AND seq > ? ORDER BY seq''',
                              (board_id, kind, id, event['seq'])):
            before, after = json.loads(row['before_json']), json.loads(row['after_json'])
            allowed = row['actor_id'] == user_id and (row['action'] != 'apply' or row['group_id'] in inactive_roots)
            if not allowed or before is None or before['version'] != version:
                changed(current)
            version = after['version']
        if version != current['version']:
            changed(current)
    return latest


def inverse_operations(db, board_id, events):
    cards = {row['id']: dict(row) for row in db.execute('SELECT * FROM cards WHERE board_id = ?', (board_id,))}
    orders = {row['id']: [] for row in db.execute('SELECT id FROM board_columns WHERE board_id = ?', (board_id,))}
    for row in db.execute('SELECT id,column_id FROM cards WHERE board_id = ? AND deleted_at IS NULL ORDER BY position,id', (board_id,)):
        orders[row['column_id']].append(row['id'])
    members = {row['user_id'] for row in db.execute("SELECT user_id FROM boards WHERE id = ? UNION SELECT user_id FROM board_memberships WHERE board_id = ? AND role = 'member'", (board_id, board_id))}
    columns = {row['id']: row['version'] for row in db.execute('SELECT id,version FROM board_columns WHERE board_id = ?', (board_id,))}
    operations = []
    def placement(id, snapshot):
        for order in orders.values():
            if id in order:
                order.remove(id)
        order = orders[snapshot['column_id']]
        previous, next = snapshot.get('previous_id'), snapshot.get('next_id')
        if previous is not None and previous not in order or next is not None and next not in order:
            changed(message='The destination order changed. Move or restore the card manually.')
        if previous is not None and next is not None and order.index(previous) >= order.index(next):
            changed(message='The destination order changed. Move or restore the card manually.')
        index = order.index(previous) + 1 if previous is not None else order.index(next) if next is not None else 0
        order.insert(index, id)
        return {'column_id': snapshot['column_id'], 'position': index}
    for event in reversed(events):
        operation, before, after = event['operation'], event['before'], event['after']
        if operation == 'noop':
            continue
        id = event['entity_id']
        version = columns[id] if event['entity_type'] == 'column' else cards[id]['version']
        common = {'id': id, 'expected_version': version}
        if operation == 'rename_column':
            if before['title'] != after['title']:
                operations.append({**common, 'type': 'rename_column', 'title': before['title']})
        elif operation in ('create_card', 'restore_card'):
            operations.append({**common, 'type': 'delete_card'})
            for order in orders.values():
                if id in order:
                    order.remove(id)
        elif operation in ('move_card', 'delete_card'):
            operations.append({**common, 'type': 'move_card' if operation == 'move_card' else 'restore_card', **placement(id, before)})
        elif operation == 'update_card':
            fields = {key: before[key] for key in ('title', 'details') if before[key] != after[key]}
            if fields:
                operations.append({**common, 'type': 'update_card', **fields})
        elif operation in ('assign', 'unassign'):
            old, new = set(before['assignee_ids']), set(after['assignee_ids'])
            operations.extend({**common, 'type': 'unassign', 'user_id': id} for id in sorted(new - old))
            operations.extend({**common, 'type': 'assign', 'user_id': id} for id in sorted((old - new) & members))
    return operations


def perform(db, path, board_id, user, action, target):
    require_authorized(user.id, 'change_history', board_context(db, board_id, user.id))
    undo, redo, inactive, status = stacks(db, board_id, user.id)
    entries = undo if action == 'undo' else redo
    if not entries or entries[-1][1] != target.group_id:
        changed(status, 'The undo/redo target changed. Review the latest action before trying again.')
    root, incarnation = entries[-1]
    events = group_events(db, board_id, incarnation)
    latest = verify_guards(db, board_id, user.id, events, inactive)
    operations = inverse_operations(db, board_id, events)
    if operations:
        return apply_in_transaction(db, path, board_id, user, OperationBatch(operations=operations), action=action, related_group_id=root)
    group_id = uuid.uuid4().hex
    for event in latest.values():
        snapshot = card_snapshot(db, board_id, event['entity_id']) if event['entity_type'] == 'card' else column_snapshot(db, board_id, event['entity_id'])
        append_event(db, board_id, user.id, 'noop', snapshot, snapshot, group_id, action=action, related_group_id=root)
    if not latest:
        append_event(db, board_id, user.id, 'noop', None, None, group_id, action=action, related_group_id=root)
    db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
    result = read_normalized(db, board_id, actor_id=user.id)
    result.change_group_id = group_id
    return result


@router.get('/boards/{board_id}/undo-state')
def undo_state(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, lock=False)
        return stacks(db, board_id, user.id)[3]


@router.post('/boards/{board_id}/{action}', response_model=BoardState)
def change_history(board_id: BoardId, action: Literal['undo', 'redo'], target: HistoryTarget, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id)
        result = perform(db, path, board_id, user, action, target)
        db.commit()
        return result


@router.get('/boards/{board_id}/history')
def list_history(board_id: BoardId, user: CurrentUser, path: DatabasePath,
                 before: Annotated[int | None, Query(ge=1, le=2**63 - 1)] = None,
                 limit: Annotated[int, Query(ge=1, le=50)] = 20,
                 card_id: Annotated[str | None, Query(min_length=1, max_length=128)] = None):
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, lock=False)
        where, values = 'e.board_id = ?', [board_id]
        if before is not None:
            where += ' AND e.seq < ?'
            values.append(before)
        if card_id is not None:
            where += " AND e.entity_type = 'card' AND e.entity_id = ?"
            values.append(card_id)
        rows = db.execute(f'''SELECT e.*,g.display_name FROM board_events e
            LEFT JOIN google_identities g ON g.user_id = e.actor_id WHERE {where} ORDER BY e.seq DESC LIMIT ?''', (*values, limit + 1)).fetchall()
        items = []
        for row in rows[:limit]:
            event = dict(row)
            name = (event.pop('display_name') or '').strip()
            event['actor_name'] = name if name and '@' not in name else f"Member {event['actor_id']}" if event['actor_id'] else 'Unknown actor'
            event['before'], event['after'] = json.loads(event.pop('before_json')), json.loads(event.pop('after_json'))
            items.append(event)
        return {'items': items, 'next_cursor': items[-1]['seq'] if len(rows) > limit else None}


@router.get('/boards/{board_id}/deleted-cards')
def deleted_cards(board_id: BoardId, user: CurrentUser, path: DatabasePath,
                  limit: Annotated[int, Query(ge=1, le=50)] = 20,
                  before_time: Annotated[int | None, Query(ge=0, le=2**63 - 1)] = None,
                  before_id: Annotated[str | None, Query(min_length=1, max_length=128)] = None):
    if (before_time is None) != (before_id is None):
        raise HTTPException(422, 'Supply both deleted-card cursor fields')
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, lock=False)
        where, values = 'board_id = ? AND deleted_at IS NOT NULL', [board_id]
        if before_time is not None:
            where += ' AND (deleted_at < ? OR (deleted_at = ? AND id < ?))'
            values += [before_time, before_time, before_id]
        rows = db.execute(f'SELECT * FROM cards WHERE {where} ORDER BY deleted_at DESC,id DESC LIMIT ?', (*values, limit + 1)).fetchall()
        context = board_context(db, board_id, user.id)
        items = [{**dict(row), 'allowed_actions': card_actions(user.id, context, card_snapshot(db, board_id, row['id']))} for row in rows[:limit]]
        return {'items': items, 'next_cursor': {'deleted_at': items[-1]['deleted_at'], 'id': items[-1]['id']} if len(rows) > limit else None}


class HistoryRestore(StrictModel):
    expected_version: Annotated[int, Field(ge=0, le=2**63 - 1)]


@router.post('/boards/{board_id}/history/{seq}/restore', response_model=BoardState)
def restore_values(board_id: BoardId, seq: Annotated[int, Field(gt=0, le=2**63 - 1)], data: HistoryRestore,
                   user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        context = check_board_access(db, path, board_id, user.id)
        require_authorized(user.id, 'restore_history', context)
        event = db.execute("SELECT * FROM board_events WHERE board_id = ? AND seq = ? AND entity_type = 'card'", (board_id, seq)).fetchone()
        if event is None:
            raise HTTPException(404, 'Card history not found')
        target = json.loads(event['after_json'])
        if target is None:
            raise HTTPException(422, 'Choose an event with saved card values')
        card = card_snapshot(db, board_id, event['entity_id'])
        if card is None:
            raise HTTPException(404, 'Card not found')
        common = {'id': card['id'], 'expected_version': data.expected_version}
        operations = []
        if card['deleted_at'] is not None:
            operations.append({**common, 'type': 'restore_card'})
        operations.append({**common, 'type': 'update_card', 'title': target['title'], 'details': target['details']})
        if card['column_id'] != target['column_id']:
            operations.append({**common, 'type': 'move_card', 'column_id': target['column_id']})
        # Restore only assignable people; do not silently reinstate former collaborators.
        eligible = {row['user_id'] for row in db.execute("SELECT user_id FROM boards WHERE id = ? UNION SELECT user_id FROM board_memberships WHERE board_id = ? AND role = 'member'", (board_id, board_id))}
        old, wanted = set(card['assignee_ids']), set(target['assignee_ids']) & eligible
        operations.extend({**common, 'type': 'unassign', 'user_id': uid} for uid in sorted(old - wanted))
        operations.extend({**common, 'type': 'assign', 'user_id': uid} for uid in sorted(wanted - old))
        if target['deleted_at'] is not None:
            operations.append({**common, 'type': 'delete_card'})
        result = apply_in_transaction(db, path, board_id, user, OperationBatch(operations=operations))
        db.commit()
        return result
