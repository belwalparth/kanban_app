"""Operator-only schema setup and deliberate demo-board import."""
import argparse
import os
import sqlite3
import json
from pathlib import Path

import psycopg
from pydantic import ValidationError

from app.database import (GOOGLE_ISSUER, begin_write, board_value, connection,
                          decode_board, is_postgres, migrate, audit_input_limits)
from app.normalization import backfill_boards, reset_content, read_normalized, write_initial_board


def backup_sqlite(source: Path, backup: Path) -> None:
    if backup.resolve() == source.resolve() or backup.exists():
        raise ValueError("Backup must be a new file distinct from the source")
    # SQLite backup API includes committed WAL data and produces a consistent snapshot.
    with sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True) as original:
        with sqlite3.connect(backup) as destination:
            original.backup(destination)


def import_demo(source: Path, backup: Path, target, subject: str, *, source_board_id: int,
                board_id: int, replace: bool = False) -> None:
    if not is_postgres(target) and Path(target).resolve() in (source.resolve(), backup.resolve()):
        raise ValueError("Destination must differ from the source and backup")
    backup_sqlite(source, backup)
    with sqlite3.connect(backup) as db:
        db.row_factory = sqlite3.Row
        row = db.execute("""SELECT board_json, revision FROM boards JOIN users ON users.id = boards.user_id
                            WHERE username = 'user' AND boards.id = ?""", (source_board_id,)).fetchone()
        if row is None:
            raise ValueError("Source demo board does not exist or is not owned by the demo user")
        normalized = db.execute("SELECT name FROM sqlite_master WHERE name = 'normalized_boards'").fetchone()
        marker = db.execute('SELECT active FROM normalized_boards WHERE board_id = ?', (source_board_id,)).fetchone() if normalized else None
        board = read_normalized(db, source_board_id).board if marker and marker['active'] else decode_board(row[0])
    if any(card.assignee_ids for column in board.columns for card in column.cards):
        raise ValueError('Source assignments require deliberate member mapping before import; no destination data was changed')
    revision = row[1]
    if type(revision) is not int or not 0 <= revision <= 2**63 - 1:
        raise ValueError("Source revision is invalid")
    with connection(target) as db:
        begin_write(db, target)
        identity = db.execute("SELECT user_id FROM google_identities WHERE issuer = ? AND subject = ?",
                              (GOOGLE_ISSUER, subject)).fetchone()
        if identity is None:
            raise ValueError("Destination must be an already verified Google identity")
        user_id = identity["user_id"]
        existing = db.execute("SELECT id FROM boards WHERE id = ? AND user_id = ?", (board_id, user_id)).fetchone()
        if existing is None:
            raise ValueError("Destination board must belong to the selected Google identity")
        if not replace:
            raise ValueError("Destination already has a board; use --replace with the app stopped")
        db.execute('DELETE FROM normalized_boards WHERE board_id = ?', (board_id,))
        db.execute('DELETE FROM cards WHERE board_id = ?', (board_id,))
        db.execute('DELETE FROM board_columns WHERE board_id = ?', (board_id,))
        db.execute("UPDATE boards SET revision = ? WHERE id = ? AND user_id = ?", (revision, board_id, user_id))
        write_initial_board(db, board_id, user_id, board, revision)
        db.commit()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    setup = commands.add_parser("migrate")
    setup.add_argument("--sqlite", type=Path, help="Local path; otherwise use DATABASE_MIGRATION_URL")
    setup.add_argument("--backup", type=Path, help="Required before migrating an existing SQLite database")
    setup.add_argument('--expand-only', action='store_true', help='Stop at additive schema 6; do not activate normalized storage')
    audit = commands.add_parser('audit-limits', help='Read-only: report oversized fields without their contents')
    audit.add_argument('--sqlite', type=Path)
    fill = commands.add_parser('backfill', help='Verify/backfill JSON into expanded tables; does not activate writes')
    fill.add_argument('--sqlite', type=Path)
    fill.add_argument('--dry-run', action='store_true')
    reset = commands.add_parser('reset-content', help='Clear app data while preserving accounts; use only during a write pause')
    reset.add_argument('--sqlite', type=Path)
    reset.add_argument('--dry-run', action='store_true')
    reset.add_argument('--confirm-reset', action='store_true')
    reset.add_argument('--backup', type=Path)
    reset.add_argument('--backup-verified', action='store_true', help='Operator attests a private PostgreSQL backup and restore rehearsal')
    transfer = commands.add_parser("import-demo")
    transfer.add_argument("--source", required=True, type=Path)
    transfer.add_argument("--backup", required=True, type=Path)
    transfer.add_argument("--subject", required=True, help="Exact verified Google sub; never email")
    transfer.add_argument("--source-board-id", type=int, required=True, help="Exact source board owned by the demo user")
    transfer.add_argument("--board-id", type=int, required=True, help="Exact destination board owned by the verified identity")
    transfer.add_argument("--sqlite", type=Path, help="Optional local rehearsal destination")
    transfer.add_argument("--replace", action="store_true")
    args = parser.parse_args()
    target = args.sqlite or os.environ.get("DATABASE_MIGRATION_URL")
    if not target:
        parser.error("Set DATABASE_MIGRATION_URL or supply --sqlite")
    if not args.sqlite and not is_postgres(target):
        parser.error("DATABASE_MIGRATION_URL must be a PostgreSQL URL")
    try:
        if args.command in ('backfill', 'reset-content'):
            if args.command == 'reset-content' and not args.dry_run:
                if not args.confirm_reset:
                    raise ValueError('Review --dry-run, then supply --confirm-reset to clear app data')
                if args.sqlite:
                    if not args.backup:
                        raise ValueError('A new --backup path is required before clearing SQLite app data')
                    backup_sqlite(args.sqlite, args.backup)
                elif not args.backup_verified:
                    raise ValueError('Verify the private PostgreSQL backup/restore rehearsal, then supply --backup-verified')
            with connection(target) as db:
                if args.dry_run:
                    if is_postgres(target):
                        db.execute('SET TRANSACTION READ ONLY')
                else:
                    begin_write(db, target)
                report = backfill_boards(db, target, dry_run=args.dry_run) if args.command == 'backfill' else reset_content(db, dry_run=args.dry_run)
                if not args.dry_run:
                    db.commit()
            print(json.dumps(report))
            return
        elif args.command == 'audit-limits':
            with connection(target) as db:
                violations = audit_input_limits(db)
            print(json.dumps({'violations': violations, 'count': len(violations)}))
            if violations:
                parser.exit(1, 'Resolve oversized fields before migration; no data was changed.\n')
            return
        elif args.command == "migrate":
            if args.sqlite and args.sqlite.exists():
                if not args.backup:
                    raise ValueError("Existing SQLite requires --backup before migration")
                backup_sqlite(args.sqlite, args.backup)
            migrate(target, expand_only=args.expand_only)
        else:
            import_demo(args.source, args.backup, target, args.subject, source_board_id=args.source_board_id,
                        board_id=args.board_id, replace=args.replace)
    except (sqlite3.Error, psycopg.Error):
        parser.exit(1, "Database operation failed; verify connectivity, permissions, and schema (credentials omitted).\n")
    except ValidationError:
        parser.exit(1, 'Board validation failed; inspect the source privately. No changes were saved.\n')
    except (ValueError, RuntimeError) as error:
        parser.exit(1, f"{error}\n")
    print("Database operation completed")


if __name__ == "__main__":
    main()
