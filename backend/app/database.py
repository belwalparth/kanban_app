import hashlib
import json
import sqlite3
import time
from contextlib import contextmanager, ExitStack
from contextvars import ContextVar
from pathlib import Path

import psycopg
from fastapi import Request
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.models import Board, User, MAX_CARD_TITLE, MAX_CARD_DETAILS, MAX_CARD_ID, MAX_COLUMN_TITLE

SEED_PATH = Path(__file__).with_name("seed.json")
Database = Path | str
GOOGLE_ISSUER = "https://accounts.google.com"
SCHEMA_VERSIONS = (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
REQUEST_DATABASES = ContextVar('request_databases', default=None)


def is_postgres(target: Database) -> bool:
    return isinstance(target, str) and target.startswith(("postgresql://", "postgres://"))


class PostgresConnection:
    """Share parameter syntax across the small storage layer."""

    def __init__(self, db):
        self.db = db

    def execute(self, sql, params=()):
        return self.db.execute(sql.replace("?", "%s"), params)

    def commit(self):
        self.db.commit()

    def rollback(self):
        self.db.rollback()


@contextmanager
def _connection(path: Database, *, timeout: float = 5.0):
    if is_postgres(path):
        with psycopg.connect(path, connect_timeout=max(1, int(timeout)), row_factory=dict_row) as db:
            db.execute("SET LOCAL statement_timeout = '5s'")
            yield PostgresConnection(db)
        return
    db = sqlite3.connect(path, timeout=timeout, isolation_level=None, check_same_thread=False)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys = ON")
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


@contextmanager
def connection(path: Database, *, timeout: float = 5.0):
    scope = REQUEST_DATABASES.get()
    if scope is None:
        with _connection(path, timeout=timeout) as db:
            yield db
        return
    key = str(path)
    if key not in scope['connections']:
        scope['connections'][key] = scope['stack'].enter_context(_connection(path, timeout=timeout))
    db = scope['connections'][key]
    depth = scope['depth'].get(key, 0)
    scope['depth'][key] = depth + 1
    try:
        if depth == 0 and is_postgres(path):
            db.execute("SET LOCAL statement_timeout = '5s'")
        yield db
        if depth == 0:
            db.commit()  # End read transactions before provider calls, retaining only the pooled client connection.
    except Exception:
        if depth == 0:
            db.rollback()
        raise
    finally:
        scope['depth'][key] = depth


def request_database_scope():
    return {'connections': {}, 'depth': {}, 'stack': ExitStack()}


def begin_read(db, target: Database):
    if is_postgres(target):
        db.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    else:
        db.execute('BEGIN')


def begin_write(db, target: Database):
    if not is_postgres(target):
        db.execute("BEGIN IMMEDIATE")


def board_value(board: Board, target: Database):
    exclude = {'columns': {'__all__': {'cards': {'__all__': {'allowed_actions', 'created_by'}}}}}
    return Jsonb(board.model_dump(exclude=exclude)) if is_postgres(target) else board.model_dump_json(exclude=exclude)


def decode_board(value) -> Board:
    return Board.model_validate(value) if isinstance(value, dict) else Board.model_validate_json(value)


def execute_migration(db, target: Database, sql: str) -> None:
    if is_postgres(target):
        # No binding/preparation: PostgreSQL parses the entire script, including dollar-quoted functions.
        db.db.execute(sql, prepare=False)
        return
    # executescript() commits pending transactions. Use SQLite's parser to keep DDL atomic.
    statement = ''
    for char in sql:
        statement += char
        if char == ';' and sqlite3.complete_statement(statement):
            db.execute(statement)
            statement = ''
    if statement.strip():
        db.execute(statement)


def audit_input_limits(db) -> list[dict]:
    """Return coordinates and lengths only; never board text or user identifiers."""
    violations = []
    for row in db.execute('SELECT id, board_json FROM boards ORDER BY id'):
        board = row['board_json']
        board = board if isinstance(board, dict) else json.loads(board)
        for ci, column in enumerate(board.get('columns', [])):
            fields = [(None, 'column_title', column.get('title', ''), MAX_COLUMN_TITLE)]
            for index, card in enumerate(column.get('cards', [])):
                fields.extend((index, field, card.get(field, ''), limit) for field, limit in
                              [('id', MAX_CARD_ID), ('title', MAX_CARD_TITLE), ('details', MAX_CARD_DETAILS)])
            for index, field, value, limit in fields:
                if isinstance(value, str) and len(value) > limit:
                    violations.append(dict(board_id=row['id'], column_index=ci, card_index=index,
                                           field=field, length=len(value), maximum=limit))
    return violations


def verify_schema_contract(db, *, events=True) -> None:
    for sql in (
        'SELECT id, username FROM users LIMIT 0',
        'SELECT id, user_id, name, board_json, revision FROM boards LIMIT 0',
        'SELECT issuer, subject, user_id, email, display_name, email_verified FROM google_identities LIMIT 0',
        'SELECT state_hash, browser_binding_hash, nonce, code_verifier, expires_at FROM oauth_login_states LIMIT 0',
        'SELECT board_id, user_id, joined_at FROM board_memberships LIMIT 0',
        'SELECT id, board_id, email, token_hash, expires_at, revoked_at, accepted_by, accepted_at FROM board_invitations LIMIT 0',
        'SELECT token_hash, user_id, expires_at FROM user_sessions LIMIT 0',
        'SELECT bucket, subject, window_end, hits FROM rate_limits LIMIT 0',
    ):
        db.execute(sql)
    db.execute('SELECT board_id,id,title,position,version FROM board_columns LIMIT 0')
    db.execute('SELECT board_id,id,column_id,title,details,position,version,created_by,created_at,updated_at,deleted_at FROM cards LIMIT 0')
    db.execute('SELECT board_id,card_id,user_id,assigned_by,assigned_at FROM card_assignees LIMIT 0')
    db.execute('SELECT board_id,source_revision,active FROM normalized_boards LIMIT 0')
    if events:
        db.execute('SELECT role FROM board_memberships LIMIT 0')
        db.execute('SELECT role FROM board_invitations LIMIT 0')
        db.execute('SELECT pending_owner_id FROM boards LIMIT 0')
        db.execute('SELECT deleted_by FROM cards LIMIT 0')
        db.execute('SELECT id,board_id,seq,actor_id,source,group_id,operation,before_json,after_json,created_at,action,related_group_id,entity_type,entity_id FROM board_events LIMIT 0')


def migrate(target: Database, *, expand_only=False) -> None:
    """Explicit transactional setup; never called by PostgreSQL app startup."""
    if not is_postgres(target):
        Path(target).parent.mkdir(parents=True, exist_ok=True)
    with connection(target) as db:
        begin_write(db, target)
        if is_postgres(target):
            db.execute("SELECT pg_advisory_xact_lock(72412001)")
        db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)")
        versions = [row["version"] for row in db.execute("SELECT version FROM schema_migrations").fetchall()]
        if any(version not in SCHEMA_VERSIONS for version in versions):
            raise RuntimeError("Use the matching newer migration runner; startup may still be compatible")
        for version in SCHEMA_VERSIONS:
            if expand_only and version > 6:
                break
            if version in versions:
                continue
            if version == 5:
                violations = audit_input_limits(db)
                if violations:
                    raise ValueError('Input limits exceeded; migration aborted: ' + json.dumps(violations))
            if version == 7:
                from app.normalization import backfill_boards
                backfill_boards(db, target)
            if version == 10 and db.execute('''SELECT 1 FROM card_assignees GROUP BY board_id,card_id
                HAVING COUNT(*) > 5 LIMIT 1''').fetchone():
                raise ValueError('Some cards have more than 5 assignees; the Owner must reduce them before upgrading')
            engine = "postgres" if is_postgres(target) else "sqlite"
            sql = Path(__file__).with_name("migrations").joinpath(f"{version:03}_{engine}.sql").read_text()
            execute_migration(db, target, sql)
            if version == 8:
                from app.events import clean_legacy_allocations
                clean_legacy_allocations(db)
            db.execute("INSERT INTO schema_migrations (version) VALUES (?)", (version,))
        verify_schema_contract(db, events=not expand_only)
        db.commit()


def check_schema(target: Database) -> None:
    with connection(target) as db:
        versions = [row["version"] for row in db.execute("SELECT version FROM schema_migrations").fetchall()]
        if not set(SCHEMA_VERSIONS).issubset(versions):
            raise RuntimeError("Run the database migration command before starting the app")
        floor = db.execute('SELECT minimum_app_schema FROM schema_compatibility WHERE id = 1').fetchone()
        if floor is None or floor['minimum_app_schema'] > max(SCHEMA_VERSIONS):
            raise RuntimeError('Database requires a newer application release')
        # Confirm the contract this release actually uses, even on a newer database.
        verify_schema_contract(db)


def initialize(path: Database, *, demo: bool = True) -> None:
    if not is_postgres(path) and Path(path).exists():
        with connection(path) as db:
            legacy = db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").fetchone()
            versioned = db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").fetchone()
            if legacy and not versioned:
                backup = Path(str(path) + ".pre-google.db")
                if backup.exists():
                    raise RuntimeError("Legacy backup already exists; migrate explicitly with a new backup path")
                with sqlite3.connect(backup) as destination:
                    db.backup(destination)
            elif versioned:
                versions = [row["version"] for row in db.execute("SELECT version FROM schema_migrations").fetchall()]
                if versions and sorted(versions) == list(range(1, max(versions) + 1)) and max(versions) < max(SCHEMA_VERSIONS):
                    suffix = {1: ".pre-oauth.db", 2: ".pre-multiple-boards.db", 3: ".pre-sharing.db", 4: '.pre-safety.db', 7: '.pre-allocation.db', 8: '.pre-history.db', 9: '.pre-permissions.db'}.get(max(versions), '.pre-normalization.db')
                    backup = Path(str(path) + suffix)
                    if backup.exists():
                        raise RuntimeError("Upgrade backup already exists; migrate explicitly with a new backup path")
                    with sqlite3.connect(backup) as destination:
                        db.backup(destination)
    if not is_postgres(path) and Path(path).exists():
        with connection(path) as db:
            versioned = db.execute("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").fetchone()
            versions = [r['version'] for r in db.execute('SELECT version FROM schema_migrations')] if versioned else []
        if set(SCHEMA_VERSIONS).issubset(versions):
            check_schema(path)
        else:
            migrate(path)
    else:
        migrate(path)
    if not demo:
        return
    from app.normalization import empty_board
    seed = empty_board()
    with connection(path) as db:
        begin_write(db, path)
        db.execute("INSERT INTO users (username) VALUES (?) ON CONFLICT(username) DO NOTHING", ("user",))
        user_id = db.execute("SELECT id FROM users WHERE username = ?", ("user",)).fetchone()["id"]
        ensure_initial_board(db, path, user_id, seed)
        db.commit()


def ensure_initial_board(db, path: Database, user_id: int, seed: Board) -> None:
    # Serialize returning sign-ins too, including an existing user without a board.
    if is_postgres(path):
        db.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", (user_id,))
    existing = db.execute("SELECT id FROM boards WHERE user_id = ? ORDER BY id LIMIT 1", (user_id,)).fetchone()
    if existing is None:
        row = db.execute("INSERT INTO boards (user_id, board_json) VALUES (?, ?) RETURNING id", (user_id, board_value(seed, path))).fetchone()
        from app.normalization import write_initial_board
        write_initial_board(db, row['id'], user_id, seed)
        from app.events import append_event
        import uuid
        append_event(db, row['id'], user_id, 'create_board', None, {'id': row['id']}, uuid.uuid4().hex)


def get_database_path(request: Request) -> Database:
    return request.app.state.database_path


def find_user(path: Database, username: str) -> User | None:
    with connection(path) as db:
        row = db.execute("SELECT id, username FROM users WHERE username = ?", (username,)).fetchone()
    return User(id=row["id"], username=row["username"]) if row else None


def find_user_by_id(path: Database, user_id: int) -> User | None:
    with connection(path) as db:
        row = db.execute("SELECT id, username FROM users WHERE id = ?", (user_id,)).fetchone()
    return User(id=row["id"], username=row["username"]) if row else None


def user_display_name(path: Database, user: User) -> str:
    with connection(path) as db:
        profile = db.execute("SELECT email, display_name FROM google_identities WHERE user_id = ?", (user.id,)).fetchone()
    return (profile["display_name"] or profile["email"] or "Google user") if profile else user.username


def hash_login_value(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def save_login_attempt(path: Database, state: str, binding: str, nonce: str, verifier: str) -> None:
    now = int(time.time())
    with connection(path) as db:
        begin_write(db, path)
        db.execute("DELETE FROM oauth_login_states WHERE expires_at <= ?", (now,))
        db.execute("""INSERT INTO oauth_login_states
            (state_hash, browser_binding_hash, nonce, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)""",
                   (hash_login_value(state), hash_login_value(binding), nonce, verifier, now + 600))
        db.commit()


def consume_login_attempt(path: Database, state: str, binding: str):
    with connection(path) as db:
        begin_write(db, path)
        attempt = db.execute("""DELETE FROM oauth_login_states
            WHERE state_hash = ? AND browser_binding_hash = ? AND expires_at > ?
            RETURNING nonce, code_verifier""",
                             (hash_login_value(state), hash_login_value(binding), int(time.time()))).fetchone()
        db.commit()
    return dict(attempt) if attempt else None


def provision_google_user(path: Database, *, issuer: str, subject: str,
                          email: str | None = None, display_name: str | None = None,
                          email_verified: bool = False) -> User:
    """Call only after cryptographic OIDC validation (Part 13), never with browser claims."""
    if issuer not in (GOOGLE_ISSUER, "accounts.google.com") or not isinstance(subject, str) or not 1 <= len(subject) <= 255:
        raise ValueError("Invalid Google identity")
    username = f"google:{subject}"
    from app.normalization import empty_board
    seed = empty_board()
    with connection(path) as db:
        begin_write(db, path)
        db.execute("INSERT INTO users (username) VALUES (?) ON CONFLICT(username) DO NOTHING", (username,))
        user_id = db.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()["id"]
        db.execute("""INSERT INTO google_identities (issuer, subject, user_id, email, display_name)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT(issuer, subject) DO NOTHING""",
                   (GOOGLE_ISSUER, subject, user_id, email, display_name))
        identity = db.execute("SELECT user_id FROM google_identities WHERE issuer = ? AND subject = ?",
                              (GOOGLE_ISSUER, subject)).fetchone()
        if identity["user_id"] != user_id:
            raise RuntimeError("Inconsistent Google identity ownership")
        db.execute("UPDATE google_identities SET email = ?, display_name = ?, email_verified = ? WHERE issuer = ? AND subject = ?",
                   (email, display_name, int(email_verified is True and bool(email)), GOOGLE_ISSUER, subject))
        ensure_initial_board(db, path, user_id, seed)
        db.commit()
    return User(id=user_id, username=username)
