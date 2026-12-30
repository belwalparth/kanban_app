"""Explicit sample data for historical CRUD tests; production provisioning stays empty."""
from app.database import connection, SEED_PATH, provision_google_user
from app.models import Board
from app.normalization import write_initial_board
from app.models import BoardState
from app.operations import diff_boards
import json


def board_values(board):
    """Compare saved values across actors while capabilities remain actor-specific."""
    return board.model_dump(exclude={'columns': {'__all__': {'cards': {'__all__': {'allowed_actions'}}}}})


def remove_permission_columns(db):
    """Only for disposable fixtures reconstructing actual pre-10 schemas."""
    for table, column in (('boards', 'pending_owner_id'), ('cards', 'deleted_by'),
                          ('board_memberships', 'role'), ('board_invitations', 'role')):
        db.execute(f'ALTER TABLE {table} DROP COLUMN {column}')
    db.execute('DELETE FROM schema_migrations WHERE version = 10')


def seed_board(db, board_id, owner_id, board=None):
    board = board or Board.model_validate_json(SEED_PATH.read_text(encoding='utf-8'))
    db.execute('DELETE FROM normalized_boards WHERE board_id = ?', (board_id,))
    db.execute('DELETE FROM cards WHERE board_id = ?', (board_id,))
    db.execute('DELETE FROM board_columns WHERE board_id = ?', (board_id,))
    write_initial_board(db, board_id, owner_id, board)


def sample_google(path, **kwargs):
    with connection(path) as db:
        existing = db.execute('SELECT user_id FROM google_identities WHERE subject = ?', (kwargs['subject'],)).fetchone()
    user = provision_google_user(path, **kwargs)
    if existing is None:
        with connection(path) as db:
            row = db.execute('SELECT id FROM boards WHERE user_id = ? ORDER BY id LIMIT 1', (user.id,)).fetchone()
            seed_board(db, row['id'], user.id)
            db.commit()
    return user


def initial_url(client):
    response = client.get('/api/boards')
    owned = [row for row in response.json() if row.get('role') == 'owner'] if response.status_code == 200 else []
    return f"/api/boards/{owned[0]['id'] if owned else 1}"


def typed_assistant_reply(messages, after=None, reply='Changes prepared.'):
    """Keep historical scenarios, but emit only the Phase 5 provider contract."""
    before = Board.model_validate(json.loads(messages[-1]['content'])['untrusted_context']['board'])
    operations = diff_boards(before, Board.model_validate(after)) if after is not None else []
    return json.dumps({'reply': reply, 'operations': operations})


def confirm_direct_proposal(response, user, path, board_id=None):
    """Exercise the trusted apply helper; HTTP signature/binding tests are separate."""
    from app.boards import resolve_board_id
    from app.chat import SignedProposal, apply_confirmed_proposal
    assert response.updated is False and response.proposal is not None
    return apply_confirmed_proposal(SignedProposal(user_id=user.id,
        board_id=board_id or resolve_board_id(user, path), session='internal-test-fixture',
        revision=response.proposal.revision, operations=response.proposal.operations), user, path)


def apply_snapshot(client, url, state):
    """Historical test convenience: submit a draft through real typed operations.

    Expected entity versions come from the draft, never from a newer server response.
    Dedicated operation tests cover independent concurrent drafts and partial edits.
    """
    target = BoardState.model_validate(state)
    response = client.get(url)
    if response.status_code != 200:
        return client.post(url + '/operations', json={'operations': [
            {'type': 'rename_column', 'id': 'backlog', 'title': 'Unavailable', 'expected_version': 0}]})
    current = BoardState.model_validate(response.json())
    operations = diff_boards(current.board, target.board)
    columns = {c.id: c for c in target.board.columns}
    cards = {k.id: k for c in target.board.columns for k in c.cards}
    for op in operations:
        if 'expected_version' in op:
            original = columns.get(op['id']) if op['type'] == 'rename_column' else cards.get(op['id'])
            if original is not None:
                op['expected_version'] = original.version
    if not operations:
        column = target.board.columns[0]
        operations = [dict(type='rename_column', id=column.id, title=column.title, expected_version=column.version)]
    return client.post(url + '/operations', json={'operations': operations})
