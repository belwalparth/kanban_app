# Database operations

Production and preview were upgraded to schema/floor **10** on 2027-01-01 after explicit approval, preserving all accounts and content. The [release record](SCHEMA10_RELEASE.md) identifies verified backups, restricted runtime roles and the matching production artifact. No hosted reset was run. Future database changes and restores require separate approval. Earlier phase status below is historical.

Current permission hardening requires schema/floor **10**. See [the permission upgrade report](PERMISSIONS.md). Pause old writers, back up privately, rehearse on a disposable copy, then migrate and start matching frontend/backend. Migration 10 adds Member/Viewer roles, deletion provenance and pending transfer acceptance; existing creators become the board owner and existing memberships become Members. Boards, card values, frozen JSON, accounts and existing events are preserved. More than five existing assignees on a card aborts migration for Owner review; none are silently removed. A local schema-9 upgrade takes `.pre-permissions.db`. Old broad-permission applications are rejected after floor 10; rollback requires restoring the pre-upgrade database and matching image, losing subsequent writes. No hosted migration/deployment is authorized by this implementation.

The phase notes below describe their historical schema levels.

Phase 5 also retains schema/floor 9 with no migration or reset. Assistant previews run the existing operation engine in rolled-back transactions; no preview history persists, though PostgreSQL event-ID sequences can have gaps. Confirmation applies the signed batch against the reviewed revision. Deploy matching frontend/backend together; older frontends cannot confirm proposals. The prior release has immediate-save assistant behavior, so disable AI if reverting to it. See [assistant release verification](HARDENING_PHASE5.md). Remote release remains separately authorized.

Phase 6 retains schema/floor 9 and all current data. Its lightweight sequence endpoint only reads boards through existing permissions. This phase requires no migration or reset. See [UI release verification](HARDENING_PHASE6.md); hosted release requirements below remain pending explicit authorization.

Phase 4 source requires migrations 1-9. See [history upgrade](HARDENING_PHASE4.md), [allocation upgrade](HARDENING_PHASE3.md) and [normalization, backfill and fresh-start cutover](HARDENING_PHASE2.md) before release. The last recorded hosted release uses schema 4; no preview/production migration or deployment was performed for these phases. Historical release evidence remains in PART12 through PART21 validation documents.

## Connections and permissions

Schema 9 alters/indexes existing board_events and protects its contents with triggers. Keep runtime SELECT/INSERT and sequence usage; do not grant direct event UPDATE/DELETE. Actor-reference anonymization and explicit board cascades are narrow referential exceptions. Pause old writers before activation and retain a matching backup/image: schema-8 code is incompatible after floor 9. Local schema-8 auto-upgrades take `.pre-history.db`; explicit SQLite migration requires a new private backup destination.

Schema 8 adds `board_events`: runtime requires SELECT/INSERT and sequence usage; event deletion occurs through the approved whole-board cascade. Do not grant direct event UPDATE/DELETE privileges. Table-ownership migrations remain operator-only. The floor is 8 because prior membership writers do not maintain assignments/audit. A local schema-7 auto-upgrade takes a `.pre-allocation.db` backup; the operator command still requires a new explicit `--backup` for existing SQLite databases.

Runtime uses Neon's pooled TLS `DATABASE_URL`. Operator commands use the schema-owner direct `DATABASE_MIGRATION_URL`, supplied privately in the environment. Never load either into frontend code or log its value. Runtime needs DML on users, boards, google_identities, oauth_login_states, board_memberships, board_invitations, user_sessions, rate_limits, board_columns, cards, card_assignees and normalized_boards; SELECT on schema_migrations/schema_compatibility; and sequence usage where applicable. The input-limit trigger executes the PostgreSQL validation function. Do not grant runtime schema ownership. Health now queries users; verify runtime SELECT permission.

SQLite remains local. Commands below run from `backend/` with Python 3.14 and uv. Remote migrations and deployments require explicit user approval; never run destructive test fixtures on wanted data.

## Input audit and migration

Schema 5 adds sessions, rate counters, compatibility metadata and database triggers for JSON field limits. Limits count Unicode code points: card title 200, details 20,000, column title 100, card ID 128. Board JSON remains unchanged. Pydantic and UI enforce matching caps (browser maxLength counts UTF-16 units, so can be stricter). Existing values are never truncated.

Run the read-only audit before a migration, with the direct operator URL securely configured:

```sh
uv run --frozen python -m app.manage_db audit-limits
```

For SQLite add `--sqlite /data/kanban.db`. The report contains board ID, column/card array indexes, field name, observed length and maximum; no board text, email or token. Exit 1 means oversized rows need an explicit user-approved edit/export/recovery plan. Migration 5 runs the same audit under the migration transaction and aborts on any violation, preserving all data and version records. The Phase 1 read-only production audit found no violations across 9 boards; preview auditing remains pending because its local database URL was not configured. Re-audit at release time.

With approval, stop traffic, back up and rehearse a restore into a separate empty database, then migrate:

```sh
uv run --frozen python -m app.manage_db migrate
uv run --frozen python -m app.manage_db migrate --sqlite /data/kanban.db --backup /data/kanban-before-safety.db
```

For a new SQLite file omit --backup. Existing-file operator migrations require a new backup filename; the SQLite backup API includes committed WAL. Local startup creates a one-time `.pre-safety.db` before upgrading schema 4; historical versions have their own named backups. Preserve backups privately outside source/assets. A failed audit can leave its backup present; resolve data deliberately and use the explicit migration command with a fresh backup path.

All missing migrations and ledger entries run in one transaction. SQLite complete_statement handles quoted semicolons and trigger bodies without executescript's implicit commit. Psycopg sends complete SQL scripts without binding/preparation so PostgreSQL parses function bodies. Migration runners reject unknown future versions; use their matching runner. Serving PostgreSQL startup only checks the schema and never migrates it.

## Expand/contract and rollback

`check_schema` requires all versions used by the application, accepts additional versions, and verifies required table/column contracts. `schema_compatibility(id=1, minimum_app_schema)` declares the oldest compatible application schema. Missing required migrations or a higher minimum fail startup. Migration 5 sets the floor to 5. Future expand migrations preserve that floor while older compatible code is supported. Contract releases that remove/rename required objects or change semantics must raise the floor in the same migration.

Expand first: add objects while preserving existing reads/writes, rehearse backfill/verification, then deploy compatible code. Only contract after every writer/reader is switched and rollback retention has elapsed, with separate approval. Do not drop board_json in Phase 2. The user chose a fresh start, with accounts preserved, for both local and production. Cutover uses a brief write pause with old writers drained; no dual-write service is added. Production reset and schema/deployment changes await the reviewed release approval.

This compatibility check cannot make pre-Phase-1 binaries forward compatible: their exact-list check rejects schema 5. Schema 5 also changes session semantics; rolling back to cookie-only auth would discard revocation guarantees. Keep a tested schema-5-compatible rollback target or use a forward fix. A database restore is a separate approved recovery operation with traffic stopped, preserving a snapshot of the latest data; restoring an old backup loses later writes.

First deployment requires fresh sign-in because legacy cookie-only sessions have no server record. Existing board IDs, JSON, revisions, identities, memberships and invitations stay intact. Keep SESSION_SECRET stable; session rotation remains a deliberate sign-out action.

## Deliberate demo import

Import never merges identities by email. Identify the source demo board and an existing destination board owned by the verified Google subject. Stop writes and discard browser sessions before replacement, because revisions are imported too. Back up the destination separately. The command backs up the source and requires explicit replacement:

```sh
uv run --frozen python -m app.manage_db import-demo --source /data/kanban.db --backup /data/demo-import.db --source-board-id SOURCE_BOARD_ID --subject VERIFIED_GOOGLE_SUB --board-id DESTINATION_BOARD_ID --replace
```

Add --sqlite /path/to/disposable-target.db to rehearse locally. Source, backup and destination must differ. Other boards remain unchanged. Restore only with an approved recovery plan.

## Disposable tests

`uv run --frozen pytest -q` runs SQLite tests and skips PostgreSQL unless TEST_DATABASE_URL is set. Set that variable only to an empty disposable PostgreSQL database: the fixture drops public CASCADE for every PostgreSQL case. It never selects DATABASE_URL. CI supplies PostgreSQL 18 independently of any hosted credentials and tests repeatable/failed migrations, constraints, sessions, abuse limits and concurrent writes. See [Phase 1 evidence](HARDENING_PHASE1.md).
