from board_fixtures import initial_url, apply_snapshot
"""Safety regressions; all storage is disposable, providers are never called."""
import asyncio
import json
import sqlite3
import logging
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import pytest
from pydantic import ValidationError

from app.database import (SCHEMA_VERSIONS, check_schema, connection, migrate, board_value,
                          execute_migration, is_postgres, provision_google_user, GOOGLE_ISSUER, initialize)
from app.models import Board
from app.auth import SESSION_COOKIE, create_session
from app.main import MAX_REQUEST_BYTES


def login(client):
    assert client.post('/api/auth/login', json={'username': 'user', 'password': 'password'}).status_code == 200


def api(client):
    return next(route.app for route in client.app.routes if route.path == '/api')


def test_newer_additive_schema_is_accepted(store):
    with connection(store) as db:
        db.execute('INSERT INTO schema_migrations (version) VALUES (?)', (max(SCHEMA_VERSIONS) + 1,))
        db.commit()
    check_schema(store)
    if not is_postgres(store):
        initialize(store, demo=False)


def test_migration_preserves_semicolons_and_trigger_bodies(tmp_path, monkeypatch):
    original = Path.read_text
    def script(path, *args, **kwargs):
        sql = original(path, *args, **kwargs)
        if path.name == '004_sqlite.sql':
            sql += "\nCREATE TABLE migration_probe (value TEXT); INSERT INTO migration_probe VALUES ('a;b');"
            sql += "\nCREATE TRIGGER migration_probe_trigger AFTER INSERT ON migration_probe BEGIN UPDATE migration_probe SET value = 'c;d' WHERE value = 'trigger'; END;"
            sql += "\nINSERT INTO migration_probe VALUES ('trigger');"
        return sql
    monkeypatch.setattr(Path, 'read_text', script)
    target = tmp_path / 'migration.db'
    migrate(target)
    with connection(target) as db:
        assert [r['value'] for r in db.execute('SELECT value FROM migration_probe')] == ['a;b', 'c;d']


@pytest.mark.parametrize('field,limit', [('title', 200), ('details', 20_000), ('id', 128), ('column', 100)])
def test_individual_input_limits(client, field, limit):
    login(client)
    state = client.get(initial_url(client)).json()
    if field == 'column':
        state['board']['columns'][0]['title'] = 'x' * (limit + 1)
    else:
        state['board']['columns'][0]['cards'][0][field] = 'x' * (limit + 1)
    with pytest.raises(ValidationError):
        Board.model_validate(state['board'])
    value = 'x' * (limit + 1)
    op = {'type': 'rename_column', 'id': 'backlog', 'title': value, 'expected_version': 0} if field == 'column' else {'type': 'create_card', 'id': value if field == 'id' else 'cap-probe', 'column_id': 'backlog', 'title': value if field == 'title' else 'Valid', 'details': value if field == 'details' else ''}
    assert client.post(initial_url(client) + '/operations', json={'operations': [op]}).status_code == 422


def test_logout_revokes_a_copied_cookie(client):
    login(client)
    copied = client.cookies.get(SESSION_COOKIE)
    assert client.post('/api/auth/logout').status_code == 204
    client.cookies.set(SESSION_COOKIE, copied)
    assert client.get('/api/auth/session').status_code == 401


def test_health_checks_database(client, tmp_path):
    api(client).state.database_path = tmp_path / 'missing' / 'unavailable.db'
    response = client.get('/api/health')
    assert response.status_code == 503
    assert response.json() == {'status': 'unavailable'}


@pytest.mark.parametrize('path', ['/', '/_next/test.js', '/api/health', '/api/missing'])
def test_security_headers_and_request_ids(client, path):
    response = client.get(path)
    assert "frame-ancestors 'none'" in response.headers['content-security-policy']
    assert response.headers['x-content-type-options'] == 'nosniff'
    assert response.headers['referrer-policy'] == 'strict-origin-when-cross-origin'
    assert response.headers['x-frame-options'] == 'DENY'
    assert response.headers['x-request-id']


@pytest.mark.parametrize('length', [None, '1'])
def test_stream_cap_stops_receiving_on_overflow(client, length):
    received = []
    sent = []
    async def run():
        chunks = [b'x' * MAX_REQUEST_BYTES, b'x', b'must-not-be-read']
        async def receive():
            received.append(1)
            body = chunks.pop(0)
            return {'type': 'http.request', 'body': body, 'more_body': bool(chunks)}
        async def send(message):
            sent.append(message)
        headers = [(b'origin', b'http://testserver')]
        if length:
            headers.append((b'content-length', length.encode()))
        await client.app({'type': 'http', 'asgi': {'version': '3.0'}, 'http_version': '1.1',
                          'method': 'POST', 'scheme': 'http', 'path': '/api/auth/login',
                          'raw_path': b'/api/auth/login', 'query_string': b'', 'root_path': '',
                          'headers': headers, 'client': ('127.0.0.1', 1), 'server': ('testserver', 80)}, receive, send)
    asyncio.run(run())
    assert next(m['status'] for m in sent if m['type'] == 'http.response.start') == 413
    assert len(received) == 2


def test_older_and_contract_incompatible_schema_are_rejected(store):
    with connection(store) as db:
        db.execute('DELETE FROM schema_migrations WHERE version = ?', (max(SCHEMA_VERSIONS),))
        db.commit()
    with pytest.raises(RuntimeError, match='migration'):
        check_schema(store)
    # Restore the deliberately removed ledger entry; the physical schema was never downgraded.
    with connection(store) as db:
        db.execute('INSERT INTO schema_migrations (version) VALUES (?)', (max(SCHEMA_VERSIONS),))
        db.commit()
    with connection(store) as db:
        db.execute('UPDATE schema_compatibility SET minimum_app_schema = ?', (max(SCHEMA_VERSIONS) + 1,))
        db.commit()
    with pytest.raises(RuntimeError, match='newer application'):
        check_schema(store)


@pytest.mark.parametrize('field,limit', [('title', 200), ('details', 20_000), ('id', 128), ('column', 100)])
@pytest.mark.parametrize('write', ['insert', 'update'])
def test_database_enforces_each_input_limit_without_pydantic(store, field, limit, write):
    user = provision_google_user(store, issuer=GOOGLE_ISSUER, subject='limits')
    with connection(store) as db:
        board_id = db.execute('SELECT id FROM boards WHERE user_id = ?', (user.id,)).fetchone()['id']
        if field == 'column':
            table, name, record_id = 'board_columns', 'title', 'backlog'
            db.execute('UPDATE board_columns SET title = ? WHERE board_id = ? AND id = ?', ('\U0001f600' * limit, board_id, record_id))
        else:
            table, name = 'cards', field
            values = dict(id='limit-card', title='Valid', details='')
            values[field] = '\U0001f600' * limit
            record_id = values['id']
            db.execute('INSERT INTO cards (board_id,id,column_id,title,details,position,created_by,created_at,updated_at) VALUES (?,?,?,?,?,0,?,0,0)',
                       (board_id, record_id, 'backlog', values['title'], values['details'], user.id))
        if write == 'insert':
            db.execute(f'DELETE FROM {table} WHERE board_id = ? AND id = ?', (board_id, record_id))
        db.commit()
    oversized = '\U0001f600' * (limit + 1)
    with pytest.raises((sqlite3.IntegrityError, psycopg.IntegrityError)), connection(store) as db:
        if write == 'update':
            db.execute(f'UPDATE {table} SET {name} = ? WHERE board_id = ? AND id = ?', (oversized, board_id, record_id))
        elif field == 'column':
            db.execute('INSERT INTO board_columns (board_id,id,title,position) VALUES (?,?,?,0)', (board_id, record_id, oversized))
        else:
            values[field] = oversized
            db.execute('INSERT INTO cards (board_id,id,column_id,title,details,position,created_at,updated_at) VALUES (?,?,?,?,?,0,0,0)',
                       (board_id, values['id'], 'backlog', values['title'], values['details']))


def test_oversized_existing_rows_are_reported_and_migration_aborts(tmp_path, monkeypatch, capsys):
    from app.manage_db import main
    path = tmp_path / 'old.db'
    scripts = Path(__file__).parents[1] / 'app' / 'migrations'
    with connection(path) as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY)')
        for version in range(1, 5):
            execute_migration(db, path, (scripts / f'{version:03}_sqlite.sql').read_text())
            db.execute('INSERT INTO schema_migrations VALUES (?)', (version,))
        db.execute("INSERT INTO users (id, username) VALUES (1, 'old')")
        original = json.loads((scripts.parent / 'seed.json').read_text())
        original['columns'][0]['cards'][0]['title'] = 'private-' + 'x' * 201
        db.execute('INSERT INTO boards (user_id, board_json) VALUES (1, ?)', (json.dumps(original),))
        db.commit()
    monkeypatch.setattr('sys.argv', ['manage_db', 'audit-limits', '--sqlite', str(path)])
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 1
    report = capsys.readouterr()
    assert 'private-' not in report.out + report.err
    assert json.loads(report.out)['violations'][0]['field'] == 'title'
    with pytest.raises(ValueError, match='migration aborted'):
        migrate(path)
    with connection(path) as db:
        assert json.loads(db.execute('SELECT board_json FROM boards').fetchone()['board_json']) == original
        assert max(r['version'] for r in db.execute('SELECT version FROM schema_migrations')) == 4


def test_database_rate_limits_are_atomic_expire_and_isolate_users(store, monkeypatch):
    from app.safety import RATE_RULES, consume_rate
    from fastapi import HTTPException
    monkeypatch.setitem(RATE_RULES, 'ai', (5, 60))
    def attempt(_):
        try:
            consume_rate(store, 'ai', 'first', now=120)
            return 200
        except HTTPException as error:
            assert error.headers == {'Retry-After': '60'}
            return error.status_code
    with ThreadPoolExecutor(max_workers=6) as workers:
        results = list(workers.map(attempt, range(12)))
    assert results.count(200) == 5
    assert results.count(429) == 7
    consume_rate(store, 'ai', 'second', now=120)
    consume_rate(store, 'ai', 'first', now=180)
    with connection(store) as db:
        assert db.execute('SELECT count(*) AS n FROM rate_limits').fetchone()['n'] == 1


def test_login_invitation_and_ai_endpoints_return_retry_after(client, monkeypatch):
    from app.safety import RATE_RULES
    monkeypatch.setitem(RATE_RULES, 'login', (1, 60))
    login(client)
    denied = client.post('/api/auth/login', json={'username': 'user', 'password': 'password'})
    assert denied.status_code == 429
    assert 1 <= int(denied.headers['retry-after']) <= 60
    assert denied.headers['cache-control'] == 'no-store'
    # A rejected login attempt does not replace the valid session.
    board_id = client.get('/api/boards').json()[0]['id']
    monkeypatch.setitem(RATE_RULES, 'invitations', (1, 60))
    assert client.get(f'/api/boards/{board_id}/invitations').status_code == 200
    denied = client.post('/api/invitations/inspect', json={'token': 'x' * 43})
    assert denied.status_code == 429 and int(denied.headers['retry-after']) > 0
    monkeypatch.setitem(RATE_RULES, 'ai', (0, 60))
    extra = client.post('/api/boards', json={'name': 'Other quota board'}).json()['id']
    for endpoint in (f'/api/boards/{board_id}/chat', f'/api/boards/{extra}/chat'):
        denied = client.post(endpoint, json={'revision': 0, 'message': 'private request'})
        assert denied.status_code == 429 and int(denied.headers['retry-after']) > 0


def test_sign_out_everywhere_revokes_all_sessions_for_only_current_user(client):
    from base64 import b64encode
    from itsdangerous import TimestampSigner
    login(client)
    path = api(client).state.database_path
    first_cookie = client.cookies.get(SESSION_COOKIE)
    other = provision_google_user(path, issuer=GOOGLE_ISSUER, subject='other-session-user')
    other_session = create_session(path, other.id)
    login(client)
    second_cookie = client.cookies.get(SESSION_COOKIE)
    assert client.post('/api/auth/logout-everywhere').status_code == 204
    for cookie in (first_cookie, second_cookie):
        client.cookies.clear()
        client.cookies.set(SESSION_COOKIE, cookie)
        assert client.get('/api/auth/session').status_code == 401
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE, TimestampSigner('test-session-secret').sign(b64encode(json.dumps(other_session).encode())).decode())
    assert client.get('/api/auth/session').status_code == 200


def test_legacy_cookies_and_server_expiry_are_rejected(client):
    from base64 import b64encode
    from itsdangerous import TimestampSigner
    login(client)
    path = api(client).state.database_path
    with connection(path) as db:
        db.execute('UPDATE user_sessions SET expires_at = 0')
    assert client.get('/api/auth/session').status_code == 401
    payload = {'user_id': 1, 'expires_at': 2**40}
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE, TimestampSigner('test-session-secret').sign(b64encode(json.dumps(payload).encode())).decode())
    assert client.get('/api/auth/session').status_code == 401


def test_request_logs_only_safe_metadata_and_match_response_id(client, caplog):
    with caplog.at_level(logging.INFO, logger='kanban.requests'):
        response = client.post('/api/auth/login?token=private-token',
                               json={'username': 'private@example.test', 'password': 'private-password'},
                               headers={'X-Request-ID': 'untrusted-id'})
    records = [json.loads(r.message) for r in caplog.records if r.name == 'kanban.requests']
    assert len(records) == 1
    assert records[0]['request_id'] == response.headers['x-request-id']
    assert records[0]['request_id'] != 'untrusted-id'
    assert set(records[0]) == {'event', 'request_id', 'method', 'route', 'status', 'duration_ms'}
    assert 'private' not in json.dumps(records)


def test_postgres_script_supports_function_bodies_and_rollback(store):
    if not is_postgres(store):
        pytest.skip('PostgreSQL parser contract')
    with connection(store) as db:
        execute_migration(db, store, """CREATE FUNCTION migration_probe() RETURNS text LANGUAGE plpgsql AS $$
        BEGIN RETURN 'a;b'; END; $$; SELECT migration_probe();""")
        assert db.execute('SELECT migration_probe() AS value').fetchone()['value'] == 'a;b'
        db.commit()
    with pytest.raises(psycopg.Error), connection(store) as db:
        execute_migration(db, store, 'CREATE TABLE should_rollback (id integer); SELECT * FROM missing_probe;')
    with connection(store) as db:
        assert db.execute("SELECT to_regclass('should_rollback') AS name").fetchone()['name'] is None
