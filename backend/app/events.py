"""Append-only events and entity snapshots, written inside the mutation transaction."""
import json
import time
import uuid


def append_event(db, board_id, actor_id, operation, before, after, group_id, *, source='user', action='apply', related_group_id=None, modern=True):
    # Caller holds the board row lock (or SQLite write transaction).
    seq = db.execute('SELECT COALESCE(MAX(seq),0) + 1 AS n FROM board_events WHERE board_id = ?', (board_id,)).fetchone()['n']
    columns = 'board_id,seq,actor_id,source,group_id,operation,before_json,after_json,created_at'
    values = [board_id, seq, actor_id, source, group_id, operation, json.dumps(before), json.dumps(after), int(time.time())]
    if modern:
        entity = after or before or {}
        kind = entity.get('kind') or ('card' if operation == 'unassign' and 'id' in entity else None)
        columns += ',action,related_group_id,entity_type,entity_id'
        values += [action, related_group_id, kind, str(entity['id']) if kind else None]
    db.execute(f"INSERT INTO board_events ({columns}) VALUES ({','.join('?' for _ in values)})", values)


def card_snapshot(db, board_id, card_id):
    row = db.execute('SELECT * FROM cards WHERE board_id = ? AND id = ?', (board_id, card_id)).fetchone()
    if row is None:
        return None
    card = dict(row, kind='card', previous_id=None, next_id=None)
    card['assignee_ids'] = [r['user_id'] for r in db.execute('SELECT user_id FROM card_assignees WHERE board_id = ? AND card_id = ? ORDER BY user_id', (board_id, card_id))]
    if card['deleted_at'] is None:
        order = [r['id'] for r in db.execute('SELECT id FROM cards WHERE board_id = ? AND column_id = ? AND deleted_at IS NULL ORDER BY position,id', (board_id, card['column_id']))]
        index = order.index(card_id)
        card['previous_id'] = order[index - 1] if index else None
        card['next_id'] = order[index + 1] if index + 1 < len(order) else None
    return card


def column_snapshot(db, board_id, column_id):
    row = db.execute('SELECT id,title,version FROM board_columns WHERE board_id = ? AND id = ?', (board_id, column_id)).fetchone()
    return dict(row, kind='column') if row else None


def remove_allocations(db, board_id, user_id, actor_id, group_id, *, modern=True):
    cards = db.execute('SELECT card_id FROM card_assignees WHERE board_id = ? AND user_id = ? ORDER BY card_id', (board_id, user_id)).fetchall()
    for row in cards:
        card_id = row['card_id']
        before = card_snapshot(db, board_id, card_id) if modern else dict(db.execute('SELECT id,version FROM cards WHERE board_id = ? AND id = ?', (board_id, card_id)).fetchone())
        if not modern:
            before['assignee_ids'] = [r['user_id'] for r in db.execute('SELECT user_id FROM card_assignees WHERE board_id = ? AND card_id = ? ORDER BY user_id', (board_id, card_id))]
        db.execute('DELETE FROM card_assignees WHERE board_id = ? AND card_id = ? AND user_id = ?', (board_id, card_id, user_id))
        db.execute('UPDATE cards SET version = version + 1, updated_at = ? WHERE board_id = ? AND id = ?', (int(time.time()), board_id, card_id))
        after = card_snapshot(db, board_id, card_id) if modern else {**before, 'version': before['version'] + 1, 'assignee_ids': [id for id in before['assignee_ids'] if id != user_id]}
        append_event(db, board_id, actor_id, 'unassign', before, after, group_id, modern=modern)


def clean_legacy_allocations(db):
    rows = db.execute('''SELECT DISTINCT a.board_id,a.user_id FROM card_assignees a JOIN boards b ON b.id = a.board_id
        WHERE a.user_id <> b.user_id AND NOT EXISTS
        (SELECT 1 FROM board_memberships m WHERE m.board_id = a.board_id AND m.user_id = a.user_id)
        ORDER BY a.board_id,a.user_id''').fetchall()
    for row in rows:
        # Migration 8 runs before migration 9 adds event metadata/immutability.
        remove_allocations(db, row['board_id'], row['user_id'], None, uuid.uuid4().hex, modern=False)
    for board_id in {row['board_id'] for row in rows}:
        db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
