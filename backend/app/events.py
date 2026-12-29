"""Transactional membership audit foundation; history/undo UI follows in Phase 4."""
import json
import time
import uuid


def append_event(db, board_id, actor_id, operation, before, after, group_id):
    # Caller holds the board row lock (or SQLite write transaction).
    seq = db.execute('SELECT COALESCE(MAX(seq),0) + 1 AS n FROM board_events WHERE board_id = ?', (board_id,)).fetchone()['n']
    db.execute('''INSERT INTO board_events
        (board_id,seq,actor_id,source,group_id,operation,before_json,after_json,created_at)
        VALUES (?,?,?,'user',?,?,?,?,?)''',
               (board_id, seq, actor_id, group_id, operation, json.dumps(before), json.dumps(after), int(time.time())))


def remove_allocations(db, board_id, user_id, actor_id, group_id):
    cards = db.execute('SELECT card_id FROM card_assignees WHERE board_id = ? AND user_id = ? ORDER BY card_id', (board_id, user_id)).fetchall()
    for row in cards:
        card_id = row['card_id']
        before = dict(db.execute('SELECT id,version FROM cards WHERE board_id = ? AND id = ?', (board_id, card_id)).fetchone())
        before['assignee_ids'] = [r['user_id'] for r in db.execute('SELECT user_id FROM card_assignees WHERE board_id = ? AND card_id = ? ORDER BY user_id', (board_id, card_id))]
        db.execute('DELETE FROM card_assignees WHERE board_id = ? AND card_id = ? AND user_id = ?', (board_id, card_id, user_id))
        db.execute('UPDATE cards SET version = version + 1, updated_at = ? WHERE board_id = ? AND id = ?', (int(time.time()), board_id, card_id))
        after = {**before, 'version': before['version'] + 1, 'assignee_ids': [id for id in before['assignee_ids'] if id != user_id]}
        append_event(db, board_id, actor_id, 'unassign', before, after, group_id)


def clean_legacy_allocations(db):
    rows = db.execute('''SELECT DISTINCT a.board_id,a.user_id FROM card_assignees a JOIN boards b ON b.id = a.board_id
        WHERE a.user_id <> b.user_id AND NOT EXISTS
        (SELECT 1 FROM board_memberships m WHERE m.board_id = a.board_id AND m.user_id = a.user_id)
        ORDER BY a.board_id,a.user_id''').fetchall()
    for row in rows:
        remove_allocations(db, row['board_id'], row['user_id'], None, uuid.uuid4().hex)
    for board_id in {row['board_id'] for row in rows}:
        db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
