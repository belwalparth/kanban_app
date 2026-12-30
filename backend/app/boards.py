from typing import Annotated
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import ValidationError

from app.auth import require_user
from app.database import Database, begin_write, begin_read, board_value, connection, get_database_path, is_postgres
from app.models import BoardName, BoardRename, BoardState, BoardSummary, User
from app.normalization import empty_board, write_initial_board, read_normalized
from app.operations import OperationBatch, diff_boards
from app.events import append_event, card_snapshot, column_snapshot
from app.authorization import board_context, require_authorized, card_actions

router = APIRouter(tags=["board"])
CurrentUser = Annotated[User, Depends(require_user)]
DatabasePath = Annotated[Database, Depends(get_database_path)]
BoardId = Annotated[int, Path(gt=0, le=2**63 - 1)]

ACCESS_SQL = """(user_id = ? OR EXISTS (SELECT 1 FROM board_memberships m
                WHERE m.board_id = boards.id AND m.user_id = ?))"""


def check_board_access(db, path: Database, board_id: int, user_id: int, *, owner: bool = False, lock: bool = True):
    # Every writer/removal locks this row before checking membership.
    suffix = " FOR UPDATE" if lock and is_postgres(path) else ""
    db.execute("SELECT user_id FROM boards WHERE id = ?" + suffix, (board_id,)).fetchone()
    context = board_context(db, board_id, user_id)
    require_authorized(user_id, 'manage_board' if owner else 'view', context)
    return context


def resolve_board_id(user: User, path: Database, board_id: int | None = None) -> int:
    with connection(path) as db:
        if board_id is None:
            row = db.execute("SELECT id FROM boards WHERE user_id = ? ORDER BY id LIMIT 1", (user.id,)).fetchone()
        else:
            row = db.execute("SELECT id FROM boards WHERE id = ? AND " + ACCESS_SQL, (board_id, user.id, user.id)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Board not found")
    return row["id"]


def read_board(user: User, path: Database, board_id: int | None = None) -> BoardState:
    if board_id is None:
        board_id = resolve_board_id(user, path)
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, lock=False)
        return read_normalized(db, board_id, include_history=True, actor_id=user.id)


def update_board(state: BoardState, user: User, path: Database, board_id: int | None = None, *, source='user') -> BoardState:
    # Snapshot adapter for operator/test callers. Public manual and assistant writes use typed operations.
    if board_id is None:
        board_id = resolve_board_id(user, path)
    with connection(path) as db:
        begin_write(db, path)
        context = check_board_access(db, path, board_id, user.id)
        before = read_normalized(db, board_id)
        if before.revision != state.revision:
            raise HTTPException(409, 'Board changed; reload before saving')
        operations = diff_boards(before.board, state.board)
        if not operations:
            require_authorized(user.id, 'change_history', context)
            db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
            db.commit()
            return read_normalized(db, board_id, include_history=True, actor_id=user.id)
        result = apply_in_transaction(db, path, board_id, user, OperationBatch(operations=operations), source=source)
        db.commit()
        return result


def card_record(db, board_id, card_id):
    row = db.execute('SELECT * FROM cards WHERE board_id = ? AND id = ?', (board_id, card_id)).fetchone()
    return dict(row) if row else None


def conflict(current, message='This item changed; review the current values before retrying'):
    raise HTTPException(409, {'message': message, 'current': current})


def place_card(db, board_id, card_id, column_id, position):
    ids = [r['id'] for r in db.execute('''SELECT id FROM cards WHERE board_id = ? AND column_id = ?
        AND deleted_at IS NULL AND id <> ? ORDER BY position,id''', (board_id, column_id, card_id))]
    ids.insert(len(ids) if position is None else min(position, len(ids)), card_id)
    for index, id in enumerate(ids):
        db.execute('UPDATE cards SET column_id = ?, position = ? WHERE board_id = ? AND id = ?',
                   (column_id, index, board_id, id))


def compact_column(db, board_id, column_id):
    for index, row in enumerate(db.execute('''SELECT id FROM cards WHERE board_id = ? AND column_id = ?
        AND deleted_at IS NULL ORDER BY position,id''', (board_id, column_id)).fetchall()):
        db.execute('UPDATE cards SET position = ? WHERE board_id = ? AND id = ?', (index, board_id, row['id']))


def apply_in_transaction(db, path, board_id, user, batch, *, source='user', action='apply', related_group_id=None):
    context = check_board_access(db, path, board_id, user.id)
    group_id = uuid.uuid4().hex
    def record(op, before, after):
        append_event(db, board_id, user.id, op.type, before, after, group_id,
                     source=source, action=action, related_group_id=related_group_id)
    columns = {r['id']: dict(r) for r in db.execute('SELECT * FROM board_columns WHERE board_id = ?', (board_id,))}
    initial = {r['id']: dict(r) for r in db.execute('SELECT * FROM cards WHERE board_id = ?', (board_id,))}
    for card in initial.values():
        card['assignee_ids'] = []
    for assignment in db.execute('SELECT card_id,user_id FROM card_assignees WHERE board_id = ? ORDER BY user_id', (board_id,)):
        initial[assignment['card_id']]['assignee_ids'].append(assignment['user_id'])
    creates = {op.id: op for op in batch.operations if op.type == 'create_card'}
    # Check the entire batch against its initial snapshot before changing any row.
    for op in batch.operations:
        if op.type == 'create_card':
            if op.id in initial:
                conflict(initial[op.id], 'This card ID already exists; restore deleted cards instead')
            continue
        current = columns.get(op.id) if op.type == 'rename_column' else initial.get(op.id)
        if current is None and op.id in creates and op.type != 'rename_column':
            current = {'version': 0}
        if current is None:
            raise HTTPException(404, 'Card or column not found')
        if current['version'] != op.expected_version:
            conflict(current)
    now = int(time.time())
    wrote = False
    for index, op in enumerate(batch.operations, 1):
        policy_card = card_snapshot(db, board_id, op.id) if op.type not in ('create_card', 'rename_column') else None
        try:
            require_authorized(user.id, op.type, context, policy_card,
                               target_column=getattr(op, 'column_id', None), target_user=getattr(op, 'user_id', None))
            # Restoring into a different lane also requires the corresponding move permission.
            if op.type == 'restore_card' and op.column_id and policy_card and op.column_id != policy_card['column_id']:
                require_authorized(user.id, 'move_card', context, policy_card, target_column=op.column_id)
        except HTTPException as error:
            raise HTTPException(error.status_code, f'Operation {index} ({op.type}): {error.detail}') from None
        if op.type == 'rename_column':
            before = column_snapshot(db, board_id, op.id)
            db.execute('UPDATE board_columns SET title = ?, version = version + 1 WHERE board_id = ? AND id = ?',
                       (op.title, board_id, op.id))
            record(op, before, column_snapshot(db, board_id, op.id))
            wrote = True
            continue
        if op.type == 'create_card':
            if card_record(db, board_id, op.id):
                conflict(card_record(db, board_id, op.id))
            db.execute('''INSERT INTO cards (board_id,id,column_id,title,details,position,created_by,created_at,updated_at)
                VALUES (?,?,?,?,?,0,?,?,?)''', (board_id, op.id, op.column_id, op.title, op.details, user.id, now, now))
            place_card(db, board_id, op.id, op.column_id, op.position)
            record(op, None, card_snapshot(db, board_id, op.id))
            wrote = True
            continue
        card = card_record(db, board_id, op.id)
        if card is None:
            raise HTTPException(404, 'Card not found; create it before referencing it')
        if (card['deleted_at'] is not None) != (op.type == 'restore_card'):
            conflict(card, 'This card is deleted' if card['deleted_at'] is not None else 'This card is already live')
        before = card_snapshot(db, board_id, op.id)
        if op.type == 'update_card':
            db.execute('UPDATE cards SET title = ?, details = ? WHERE board_id = ? AND id = ?',
                       (op.title if op.title is not None else card['title'],
                        op.details if op.details is not None else card['details'], board_id, op.id))
        elif op.type == 'move_card':
            place_card(db, board_id, op.id, op.column_id, op.position)
            if card['column_id'] != op.column_id:
                compact_column(db, board_id, card['column_id'])
        elif op.type == 'delete_card':
            db.execute('UPDATE cards SET deleted_at = ?, deleted_by = ? WHERE board_id = ? AND id = ?', (now, user.id, board_id, op.id))
            compact_column(db, board_id, card['column_id'])
        elif op.type == 'restore_card':
            db.execute('UPDATE cards SET deleted_at = NULL, deleted_by = NULL WHERE board_id = ? AND id = ?', (board_id, op.id))
            place_card(db, board_id, op.id, op.column_id or card['column_id'], op.position)
            db.execute('''DELETE FROM card_assignees WHERE board_id = ? AND card_id = ? AND user_id NOT IN
                (SELECT user_id FROM boards WHERE id = ? UNION SELECT user_id FROM board_memberships WHERE board_id = ? AND role = 'member')''',
                       (board_id, op.id, board_id, board_id))
        elif op.type in ('assign', 'unassign'):
            member = db.execute('''SELECT 1 FROM boards WHERE id = ? AND (user_id = ? OR EXISTS
                (SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ? AND role = 'member'))''',
                                (board_id, op.user_id, board_id, op.user_id)).fetchone()
            if member is None and op.type == 'assign':
                raise HTTPException(422, 'Choose the owner or a current board member')
            assigned = before['assignee_ids']
            if (op.type == 'assign' and op.user_id in assigned) or (op.type == 'unassign' and op.user_id not in assigned):
                continue
            if op.type == 'assign' and len(assigned) >= 5:
                raise HTTPException(422, 'A card can have at most 5 assignees')
            if op.type == 'assign':
                db.execute('''INSERT INTO card_assignees (board_id,card_id,user_id,assigned_by,assigned_at)
                    VALUES (?,?,?,?,?) ON CONFLICT(board_id,card_id,user_id) DO NOTHING''',
                           (board_id, op.id, op.user_id, user.id, now))
            else:
                db.execute('DELETE FROM card_assignees WHERE board_id = ? AND card_id = ? AND user_id = ?',
                           (board_id, op.id, op.user_id))
        db.execute('UPDATE cards SET version = version + 1, updated_at = ? WHERE board_id = ? AND id = ?',
                   (now, board_id, op.id))
        record(op, before, card_snapshot(db, board_id, op.id))
        wrote = True
    if wrote:
        db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
    try:
        result = read_normalized(db, board_id, actor_id=user.id)
        result.change_group_id = group_id if wrote else None
        return result
    except ValidationError:
        raise HTTPException(422, 'Board exceeds the 1 MB size limit; shorten card text or remove cards') from None


@router.post('/boards/{board_id}/operations', response_model=BoardState)
def apply_operations(board_id: BoardId, batch: OperationBatch, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id)
        result = apply_in_transaction(db, path, board_id, user, batch)
        db.commit()
    return result


@router.get('/boards/{board_id}/sequence')
def board_sequence(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_read(db, path)
        row = db.execute('SELECT revision FROM boards WHERE id = ? AND ' + ACCESS_SQL,
                         (board_id, user.id, user.id)).fetchone()
        if row is None:
            raise HTTPException(404, 'Board not found')
        return dict(row)


@router.get('/boards/{board_id}/cards/{card_id:path}')
def read_card(board_id: BoardId, card_id: Annotated[str, Path(min_length=1, max_length=128)], user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, lock=False)
        card = card_record(db, board_id, card_id)
        if card is None:
            raise HTTPException(404, 'Card not found')
        card['assignee_ids'] = [row['user_id'] for row in db.execute('SELECT user_id FROM card_assignees WHERE board_id = ? AND card_id = ? ORDER BY user_id', (board_id, card_id))]
        card['allowed_actions'] = card_actions(user.id, board_context(db, board_id, user.id), card)
        return card


@router.get("/boards", response_model=list[BoardSummary])
def list_boards(user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        return [dict(row) for row in db.execute(
            "SELECT id, name, revision, CASE WHEN user_id = ? THEN 'owner' ELSE (SELECT role FROM board_memberships WHERE board_id = boards.id AND user_id = ?) END AS role "
            "FROM boards WHERE " + ACCESS_SQL + " ORDER BY id", (user.id, user.id, user.id, user.id),
        ).fetchall()]


@router.post("/boards", response_model=BoardSummary, status_code=201)
def create_board(data: BoardName, user: CurrentUser, path: DatabasePath):
    board = empty_board()
    with connection(path) as db:
        begin_write(db, path)
        row = db.execute("""INSERT INTO boards (user_id, name, board_json) VALUES (?, ?, ?)
                            RETURNING id, name, revision""", (user.id, data.name, board_value(board, path))).fetchone()
        write_initial_board(db, row['id'], user.id, board)
        append_event(db, row['id'], user.id, 'create_board', None, {'id': row['id'], 'name': row['name']}, uuid.uuid4().hex)
        db.commit()
    return dict(row)


@router.get("/boards/{board_id}", response_model=BoardState)
def read_selected_board(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    return read_board(user, path, board_id)


@router.patch("/boards/{board_id}", response_model=BoardSummary)
def rename_board(board_id: BoardId, data: BoardRename, user: CurrentUser, path: DatabasePath):
    revision = data.revision if data.revision <= 2**63 - 1 else -1
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        before = dict(db.execute('SELECT id,name,revision FROM boards WHERE id = ?', (board_id,)).fetchone())
        row = db.execute("""UPDATE boards SET name = ?, revision = revision + 1
                            WHERE id = ? AND user_id = ? AND revision = ? RETURNING id, name, revision""",
                         (data.name, board_id, user.id, revision)).fetchone()
        if row is None:
            raise HTTPException(status_code=409, detail="Board changed; reload before saving")
        append_event(db, board_id, user.id, 'rename_board', before, dict(row), uuid.uuid4().hex)
        db.commit()
    return dict(row)
