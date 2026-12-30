"""Phase 2 contract on disposable storage, independent of the historical JSON routes."""
import pytest
import json
import sqlite3
import psycopg
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from fastapi import HTTPException
from app.database import connection, provision_google_user, GOOGLE_ISSUER
from app.database import migrate, begin_write, decode_board, is_postgres
from app.normalization import backfill_boards, contents, reset_content
from app.boards import apply_operations, read_board, resolve_board_id
from app.operations import OperationBatch
from test_multiple_boards import version_two, clients


def batch(*operations):
    return OperationBatch(operations=list(operations))


def create(id, column='backlog', position=None):
    return dict(type='create_card', id=id, column_id=column, title=id, details='', position=position)


def test_first_signin_has_empty_columns(store):
    from app.boards import read_board
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='empty-first')
    state = read_board(user, store)
    assert len(state.board.columns) == 5
    assert all(not column.cards for column in state.board.columns)


def test_normalized_tables_exist_and_keep_fixed_columns(store):
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='normalized')
    with connection(store) as db:
        board_id = db.execute('SELECT id FROM boards WHERE user_id = ?', (user.id,)).fetchone()['id']
        rows = db.execute('SELECT id FROM board_columns WHERE board_id = ? ORDER BY position', (board_id,)).fetchall()
        assert [r['id'] for r in rows] == ['backlog', 'todo', 'in-progress', 'review', 'done']
        assert db.execute('SELECT count(*) AS n FROM cards').fetchone()['n'] == 0


def test_operation_endpoint_exists(client):
    client.post('/api/auth/login', json={'username': 'user', 'password': 'password'})
    board_id = client.get('/api/boards').json()[0]['id']
    response = client.post(f'/api/boards/{board_id}/operations', json={'operations': [
        {'type': 'create_card', 'id': 'new-card', 'column_id': 'todo', 'title': 'New task', 'details': ''}
    ]})
    assert response.status_code == 200
    assert response.json()['board']['columns'][1]['cards'][-1]['id'] == 'new-card'


def test_backfill_dry_run_repeatability_contents_order_and_activation(store, version_two):
    migrate(store, expand_only=True)
    with connection(store) as db:
        before = dict(db.execute('SELECT id,board_json,revision FROM boards').fetchone())
        assert backfill_boards(db, store, dry_run=True)[0]['status'] == 'would_backfill'
        assert db.execute('SELECT count(*) AS n FROM cards').fetchone()['n'] == 0
        assert db.execute('SELECT minimum_app_schema FROM schema_compatibility').fetchone()['minimum_app_schema'] == 5
    with connection(store) as db:
        begin_write(db, store)
        first = backfill_boards(db, store)
        second = backfill_boards(db, store)
        assert first[0]['cards'] == second[0]['cards'] == 6
        assert second[0]['status'] == 'verified'
        db.commit()
    migrate(store)
    with connection(store) as db:
        after = dict(db.execute('SELECT id,board_json,revision FROM boards').fetchone())
        assert before == after
        assert db.execute('SELECT active FROM normalized_boards').fetchone()['active'] == 1
        assert db.execute('SELECT minimum_app_schema FROM schema_compatibility').fetchone()['minimum_app_schema'] == 10
        from app.normalization import read_normalized
        assert contents(read_normalized(db, before['id']).board) == contents(decode_board(before['board_json']))
    with pytest.raises((sqlite3.IntegrityError, psycopg.IntegrityError)), connection(store) as db:
        db.execute('UPDATE boards SET board_json = board_json')


def test_backfill_mismatch_aborts_cutover_without_overwriting_data(store, version_two):
    migrate(store, expand_only=True)
    with connection(store) as db:
        begin_write(db, store)
        backfill_boards(db, store)
        db.execute("UPDATE cards SET title = 'Mismatch' WHERE id = 'card-1'")
        db.commit()
    with pytest.raises(ValueError, match='mismatch'):
        migrate(store)
    with connection(store) as db:
        assert db.execute('SELECT max(version) AS v FROM schema_migrations').fetchone()['v'] == 6
        assert db.execute('SELECT active FROM normalized_boards').fetchone()['active'] == 0
        assert db.execute("SELECT title FROM cards WHERE id = 'card-1'").fetchone()['title'] == 'Mismatch'


def test_unrelated_concurrent_operations_succeed_and_true_conflicts_return_current_values(store):
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='concurrent')
    id = resolve_board_id(user, store)
    apply_operations(id, batch(create('a'), create('b')), user, store)
    def concurrent(ids, expected):
        barrier = Barrier(2)
        def write(item):
            barrier.wait(timeout=10)
            try:
                return apply_operations(id, batch(dict(type='update_card', id=item, title='Changed', expected_version=expected)), user, store)
            except HTTPException as error:
                return error
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(write, ids))
    assert all(not isinstance(result, HTTPException) for result in concurrent(['a', 'b'], 0))
    results = concurrent(['a', 'a'], 1)
    errors = [result for result in results if isinstance(result, HTTPException)]
    assert len(errors) == 1 and errors[0].status_code == 409
    assert errors[0].detail['current']['version'] == 2
    assert errors[0].detail['current']['title'] == 'Changed'


def test_exact_positions_soft_delete_restore_and_atomic_failure(store):
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='position')
    id = resolve_board_id(user, store)
    apply_operations(id, batch(create('a'), create('b'), create('c', position=1)), user, store)
    state = read_board(user, store)
    assert [card.id for card in state.board.columns[0].cards] == ['a', 'c', 'b']
    apply_operations(id, batch(dict(type='move_card', id='b', column_id='backlog', position=0, expected_version=0)), user, store)
    assert [card.id for card in read_board(user, store).board.columns[0].cards] == ['b', 'a', 'c']
    apply_operations(id, batch(dict(type='delete_card', id='b', expected_version=1)), user, store)
    with connection(store) as db:
        row = db.execute("SELECT * FROM cards WHERE board_id = ? AND id = 'b'", (id,)).fetchone()
        assert row['deleted_at'] is not None and row['version'] == 2
    apply_operations(id, batch(dict(type='restore_card', id='b', column_id='todo', position=0, expected_version=2)), user, store)
    assert read_board(user, store).board.columns[1].cards[0].id == 'b'
    before = read_board(user, store)
    with pytest.raises(HTTPException) as error:
        apply_operations(id, batch(dict(type='update_card', id='a', title='Must roll back', expected_version=0),
                                   dict(type='assign', id='a', user_id=99999, expected_version=0)), user, store)
    assert error.value.status_code == 422
    assert read_board(user, store) == before


def test_reset_preserves_accounts_and_clears_data_then_signin_is_empty(store):
    first = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='reset-first')
    second = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='reset-second')
    id = resolve_board_id(first, store)
    apply_operations(id, batch(create('reset-card')), first, store)
    with connection(store) as db:
        db.execute('INSERT INTO board_memberships (board_id,user_id,joined_at) VALUES (?,?,0)', (id, second.id))
        db.execute("INSERT INTO board_invitations (board_id,email,token_hash,expires_at) VALUES (?,'test@example.test','test-hash',9999999999)", (id,))
        db.commit()
        assert reset_content(db, dry_run=True)['before']['cards'] == 1
    with connection(store) as db:
        begin_write(db, store)
        report = reset_content(db)
        db.commit()
        assert report['accounts_preserved'] == 2
        for table in ('boards', 'cards', 'board_columns', 'card_assignees', 'board_memberships', 'board_invitations', 'user_sessions'):
            assert db.execute(f'SELECT count(*) AS n FROM {table}').fetchone()['n'] == 0
        assert db.execute('SELECT count(*) AS n FROM google_identities').fetchone()['n'] == 2
    same = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='reset-first')
    assert same.id == first.id
    assert all(not c.cards for c in read_board(same, store).board.columns)


def test_request_reuses_one_connection_and_ends_transactions(client, monkeypatch):
    import app.database as database
    original = database.sqlite3.connect
    opened = []
    def connect(*args, **kwargs):
        db = original(*args, **kwargs)
        opened.append(db)
        return db
    monkeypatch.setattr(database.sqlite3, 'connect', connect)
    assert client.post('/api/auth/login', json={'username': 'user', 'password': 'password'}).status_code == 200
    assert len(opened) == 1
    opened.clear()
    assert client.get('/api/auth/session').status_code == 200
    assert len(opened) == 1


def test_member_and_invitation_reads_do_not_enter_write_transactions(store, clients, monkeypatch):
    import app.sharing as sharing
    def forbidden(*args):
        pytest.fail('A read-only sharing endpoint entered a write transaction')
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='read-owner', email='owner@example.test', email_verified=True)
    guest = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='read-guest', email='guest@example.test', email_verified=True)
    owner, member = clients(user), clients(guest)
    id = resolve_board_id(user, store)
    link = owner.post(f'/api/boards/{id}/invitations', json={'email': 'guest@example.test'}).json()['link']
    monkeypatch.setattr(sharing, 'begin_write', forbidden)
    assert owner.get(f'/api/boards/{id}/members').status_code == 200
    assert owner.get(f'/api/boards/{id}/invitations').status_code == 200
    assert member.post('/api/invitations/inspect', json={'token': link.split('#invite=')[1]}).status_code == 200


def test_legacy_aliases_and_whole_board_put_are_removed(client):
    assert client.get('/api/board').status_code == 404
    assert client.post('/api/chat', json={}).status_code == 404
    client.post('/api/auth/login', json={'username': 'user', 'password': 'password'})
    id = client.get('/api/boards').json()[0]['id']
    assert client.put(f'/api/boards/{id}', json={}).status_code == 405


def test_no_request_transaction_is_held_during_provider_call(store, clients):
    from app.chat import get_ai_client
    from app.database import REQUEST_DATABASES
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='provider-transaction')
    client = clients(user)
    id = resolve_board_id(user, store)
    api = next(route.app for route in client.app.routes if route.path == '/api')
    class Provider:
        async def complete(self, *args, **kwargs):
            connections = REQUEST_DATABASES.get()['connections']
            assert len(connections) == 1
            db = connections[str(store)]
            if is_postgres(store):
                assert db.db.info.transaction_status == psycopg.pq.TransactionStatus.IDLE
            else:
                assert not db.in_transaction
            return json.dumps({'reply': 'No change', 'operations': []})
    api.dependency_overrides[get_ai_client] = Provider
    try:
        assert client.post(f'/api/boards/{id}/chat', json={'revision': 0, 'message': 'Question'}).status_code == 200
    finally:
        api.dependency_overrides.clear()


def test_neon_runtime_requires_pooled_endpoint(tmp_path):
    from app.main import create_app
    with pytest.raises(RuntimeError, match='pooled endpoint'):
        create_app(tmp_path, database_url='postgresql://example@ep-example.neon.tech/test')
    create_app(tmp_path, database_url='postgresql://example@ep-example-pooler.neon.tech/test')


def test_operator_reset_requires_explicit_confirmation_and_backup(tmp_path, monkeypatch, capsys):
    from app.database import initialize
    from app.manage_db import main
    path = tmp_path / 'reset.db'
    backup = tmp_path / 'before-reset.db'
    initialize(path)
    for extra in ([], ['--confirm-reset']):
        monkeypatch.setattr('sys.argv', ['manage_db', 'reset-content', '--sqlite', str(path), *extra])
        with pytest.raises(SystemExit) as error:
            main()
        assert error.value.code == 1
        with connection(path) as db:
            assert db.execute('SELECT count(*) AS n FROM boards').fetchone()['n'] == 1
    monkeypatch.setattr('sys.argv', ['manage_db', 'reset-content', '--sqlite', str(path), '--dry-run'])
    main()
    report = capsys.readouterr()
    assert '"dry_run": true' in report.out
    monkeypatch.setattr('sys.argv', ['manage_db', 'reset-content', '--sqlite', str(path), '--confirm-reset', '--backup', str(backup)])
    main()
    with connection(backup) as db:
        assert db.execute('SELECT count(*) AS n FROM boards').fetchone()['n'] == 1
    with connection(path) as db:
        assert db.execute('SELECT count(*) AS n FROM boards').fetchone()['n'] == 0
        assert db.execute('SELECT count(*) AS n FROM users').fetchone()['n'] == 1
    initialize(path)
    with connection(path) as db:
        assert db.execute('SELECT count(*) AS n FROM cards').fetchone()['n'] == 0


def test_invalid_backfill_source_is_sanitized_without_partial_changes(store, version_two, monkeypatch, capsys):
    from app.manage_db import main
    migrate(store, expand_only=True)
    with connection(store) as db:
        raw = db.execute('SELECT board_json FROM boards').fetchone()['board_json']
        raw = raw if isinstance(raw, dict) else json.loads(raw)
        raw['columns'][0]['cards'][0]['details'] = 'private-source-text'
        raw['columns'].pop()
        from psycopg.types.json import Jsonb
        db.execute('UPDATE boards SET board_json = ?', (Jsonb(raw) if is_postgres(store) else json.dumps(raw),))
        db.commit()
    args = ['manage_db', 'backfill', '--dry-run']
    if is_postgres(store):
        monkeypatch.setenv('DATABASE_MIGRATION_URL', store)
    else:
        args.extend(['--sqlite', str(store)])
    monkeypatch.setattr('sys.argv', args)
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 1
    output = capsys.readouterr()
    assert 'private-source-text' not in output.out + output.err
    assert 'Invalid source board' in output.err
    with connection(store) as db:
        assert db.execute('SELECT count(*) AS n FROM board_columns').fetchone()['n'] == 0


def test_stale_delete_and_duplicate_create_never_overwrite_current_data(store):
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='stale-delete')
    id = resolve_board_id(user, store)
    apply_operations(id, batch(create('protected')), user, store)
    apply_operations(id, batch(dict(type='update_card', id='protected', title='Current title', expected_version=0)), user, store)
    for operations in (batch(dict(type='delete_card', id='protected', expected_version=0)), batch(create('duplicate'), create('duplicate'))):
        with pytest.raises(HTTPException) as error:
            apply_operations(id, operations, user, store)
        assert error.value.status_code == 409
    state = read_board(user, store)
    assert [k.title for k in state.board.columns[0].cards] == ['Current title']


def test_assignment_operations_require_current_board_members_and_are_atomic(store):
    owner = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='assign-owner')
    member = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='assign-member')
    outsider = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='assign-outsider')
    id = resolve_board_id(owner, store)
    with connection(store) as db:
        db.execute('INSERT INTO board_memberships (board_id,user_id,joined_at) VALUES (?,?,0)', (id, member.id))
        db.commit()
    apply_operations(id, batch(create('allocated')), owner, store)
    apply_operations(id, batch(dict(type='assign', id='allocated', user_id=owner.id, expected_version=0),
                               dict(type='assign', id='allocated', user_id=member.id, expected_version=0)), owner, store)
    with pytest.raises(HTTPException) as error:
        apply_operations(id, batch(dict(type='assign', id='allocated', user_id=outsider.id, expected_version=2)), owner, store)
    assert error.value.status_code == 422
    apply_operations(id, batch(dict(type='unassign', id='allocated', user_id=member.id, expected_version=2)), member, store)
    with connection(store) as db:
        assert [r['user_id'] for r in db.execute('SELECT user_id FROM card_assignees WHERE board_id = ?', (id,))] == [owner.id]


def test_card_column_foreign_key_cannot_borrow_another_boards_column(store):
    from app.database import board_value
    from app.normalization import empty_board
    owner = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='foreign-column')
    with connection(store) as db:
        other = db.execute('INSERT INTO boards (user_id,board_json) VALUES (?,?) RETURNING id',
                           (owner.id, board_value(empty_board(), store))).fetchone()['id']
        db.commit()
    with pytest.raises((sqlite3.IntegrityError, psycopg.IntegrityError)), connection(store) as db:
        db.execute("INSERT INTO cards (board_id,id,column_id,title,position,created_at,updated_at) VALUES (?,'bad-column','backlog','Invalid',0,0,0)", (other,))
