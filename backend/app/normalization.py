"""Expand/backfill/verify helpers. board_json is retained as a frozen release snapshot."""
import time
import json
from pydantic import ValidationError
from app.models import Board, BoardState, COLUMN_IDS
from app.database import decode_board, is_postgres


def empty_board() -> Board:
    return Board(columns=[dict(id=id, title=title, cards=[]) for id, title in
                          zip(COLUMN_IDS, ('Backlog', 'To do', 'In progress', 'Review', 'Done'))])


def write_initial_board(db, board_id, owner_id, board: Board, revision=0, *, active=1):
    now = int(time.time())
    for position, column in enumerate(board.columns):
        db.execute('INSERT INTO board_columns (board_id,id,title,position,version) VALUES (?,?,?,?,?)',
                   (board_id, column.id, column.title, position, column.version))
        for index, card in enumerate(column.cards):
            db.execute('''INSERT INTO cards
                (board_id,id,column_id,title,details,position,version,created_by,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?)''',
                       (board_id, card.id, column.id, card.title, card.details, index, card.version, owner_id, now, now))
    db.execute('INSERT INTO normalized_boards (board_id,source_revision,active) VALUES (?,?,?)',
               (board_id, revision, active))


def read_normalized(db, board_id, *, include_history=False, actor_id=None) -> BoardState:
    from app.authorization import board_context, card_actions, authorize
    modern = db.execute('SELECT 1 FROM schema_migrations WHERE version = 10').fetchone() is not None
    context = board_context(db, board_id, actor_id) if modern and actor_id is not None else None
    row = db.execute('SELECT revision FROM boards WHERE id = ?', (board_id,)).fetchone()
    columns = [dict(r, cards=[]) for r in db.execute(
        'SELECT id,title,version FROM board_columns WHERE board_id = ? ORDER BY position', (board_id,))]
    by_id = {column['id']: column for column in columns}
    assignees = {}
    for assignment in db.execute('SELECT card_id,user_id FROM card_assignees WHERE board_id = ? ORDER BY user_id', (board_id,)):
        assignees.setdefault(assignment['card_id'], []).append(assignment['user_id'])
    for card in db.execute('''SELECT id,column_id,title,details,version,created_by FROM cards
        WHERE board_id = ? AND deleted_at IS NULL ORDER BY column_id,position,id''', (board_id,)):
        value = dict(card)
        value['assignee_ids'] = assignees.get(value['id'], [])
        if context:
            value['allowed_actions'] = card_actions(actor_id, context, {**value, 'deleted_by': None})
            value['allowed_actions']['assign'] = {str(p['user_id']): {'allowed': (reason := authorize(actor_id, 'assign', context, value, target_user=p['user_id'])) is None, 'reason': reason}
                for p in db.execute('SELECT user_id FROM boards WHERE id = ? UNION SELECT user_id FROM board_memberships WHERE board_id = ? AND role = ?', (board_id, board_id, 'member'))}
            value['allowed_actions']['unassign'] = {str(uid): {'allowed': (reason := authorize(actor_id, 'unassign', context, value, target_user=uid)) is None, 'reason': reason} for uid in value['assignee_ids']}
        by_id[value.pop('column_id')]['cards'].append(value)
    people = []
    role_sql = "(SELECT role FROM board_memberships WHERE board_id = b.id AND user_id = u.id)" if modern else "'member'"
    for person in db.execute(f'''SELECT u.id, g.display_name, CASE WHEN u.id = b.user_id THEN 'owner' ELSE {role_sql} END AS role
        FROM boards b JOIN users u ON (u.id = b.user_id OR EXISTS
        (SELECT 1 FROM board_memberships m WHERE m.board_id = b.id AND m.user_id = u.id))
        LEFT JOIN google_identities g ON g.user_id = u.id WHERE b.id = ? ORDER BY u.id''', (board_id,)):
        name = (person['display_name'] or '').strip()
        people.append(dict(user_id=person['id'], name=name if name and '@' not in name else f"Member {person['id']}", role=person['role']))
    latest = db.execute('SELECT group_id FROM board_events WHERE board_id = ? ORDER BY seq DESC LIMIT 1', (board_id,)).fetchone() if include_history else None
    permissions = {}
    if context:
        permissions = {action: {'allowed': (reason := authorize(actor_id, action, context)) is None, 'reason': reason}
                       for action in ('manage_board', 'rename_column', 'restore_history', 'leave', 'accept_transfer')}
        permissions['create_in'] = {column: {'allowed': (reason := authorize(actor_id, 'create_card', context, target_column=column)) is None, 'reason': reason} for column in COLUMN_IDS}
    return BoardState(revision=row['revision'], board=Board(columns=columns), people=people,
                      role=context['role'] if context else None, allowed_actions=permissions,
                      pending_owner_id=context.get('pending_owner_id') if context else None,
                      change_group_id=latest['group_id'] if latest else None)


def contents(board):
    return [(c.id, c.title, [(k.id, k.title, k.details) for k in c.cards]) for c in board.columns]


def backfill_boards(db, target, *, dry_run=False):
    results = []
    suffix = ' FOR UPDATE' if is_postgres(target) and not dry_run else ''
    for row in db.execute('SELECT id,user_id,board_json,revision FROM boards ORDER BY id' + suffix).fetchall():
        try:
            board = decode_board(row['board_json'])
        except ValidationError:
            raise ValueError(f"Invalid source board {row['id']}; validate it before backfill") from None
        raw = row['board_json'] if isinstance(row['board_json'], dict) else json.loads(row['board_json'])
        raw_contents = [(c['id'], c['title'], [(k['id'], k['title'], k['details']) for k in c['cards']]) for c in raw['columns']]
        if raw_contents != contents(board):
            raise ValueError(f"Source content changes during validation on board {row['id']}; backfill refused")
        marker = db.execute('SELECT * FROM normalized_boards WHERE board_id = ?', (row['id'],)).fetchone()
        if marker:
            actual = read_normalized(db, row['id']).board
            total = db.execute('SELECT count(*) AS n FROM cards WHERE board_id = ?', (row['id'],)).fetchone()['n']
            if marker['source_revision'] != row['revision'] or contents(actual) != contents(board) or total != sum(len(c.cards) for c in board.columns):
                raise ValueError(f"Backfill mismatch on board {row['id']}; no records were overwritten")
            status = 'verified'
        else:
            # A partial, unmarked import must never be overwritten or accepted silently.
            if db.execute('SELECT 1 FROM board_columns WHERE board_id = ?', (row['id'],)).fetchone():
                raise ValueError(f"Partial backfill on board {row['id']}; investigate before retrying")
            status = 'would_backfill' if dry_run else 'backfilled'
            if not dry_run:
                write_initial_board(db, row['id'], row['user_id'], board, row['revision'], active=0)
                if contents(read_normalized(db, row['id']).board) != contents(board):
                    raise ValueError(f"Backfill verification failed on board {row['id']}")
        results.append(dict(board_id=row['id'], cards=sum(len(c.cards) for c in board.columns), status=status))
    return results


def reset_content(db, *, dry_run=False):
    versions = {r['version'] for r in db.execute('SELECT version FROM schema_migrations')}
    counts = {table: db.execute(f'SELECT count(*) AS n FROM {table}').fetchone()['n']
              for table in ('users', 'boards')}
    for table in ('board_memberships', 'board_invitations'):
        counts[table] = db.execute(f'SELECT count(*) AS n FROM {table}').fetchone()['n'] if 4 in versions else 0
    if 7 in versions:
        counts['cards'] = db.execute('SELECT count(*) AS n FROM cards').fetchone()['n']
    else:
        counts['cards'] = 0
        for row in db.execute('SELECT board_json FROM boards'):
            raw = row['board_json'] if isinstance(row['board_json'], dict) else json.loads(row['board_json'])
            counts['cards'] += sum(len(c.get('cards', [])) for c in raw.get('columns', []))
    if not dry_run:
        db.execute('DELETE FROM boards')
        if 5 in versions:
            db.execute('DELETE FROM user_sessions')
        if 2 in versions:
            db.execute('DELETE FROM oauth_login_states')
    return {'dry_run': dry_run, 'before': counts, 'accounts_preserved': counts['users']}
