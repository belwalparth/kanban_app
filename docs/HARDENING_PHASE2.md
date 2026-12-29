# Phase 2: normalized storage and typed operations

Branch: `hardening-phase-2`, based on approved Phase 1. The user requested a fresh start in **both local and production app data**, preserving sign-in accounts. Hosted deletion was explicitly deferred until review of the reset command/release plan; remote migrations and deployments still need explicit approval. Phase 3 has not started.

## Confirmed findings and changes

- Whole boards were stored in board_json with one revision, so unrelated saves conflicted. Manual saves now post typed operations to `/api/boards/{id}/operations`, with expected card/column versions.
- Schema 6 expands columns/cards/assignment storage; schema 7 verifies/backfills, activates normalized storage, raises the compatibility floor to 7 and freezes JSON writes. JSON is retained for a later approved contract release.
- The five fixed column IDs and card IDs/order are preserved by the repeatable backfill. Backfill verifies every board's count and exact text/ID/order, rejects partial/mismatched imports, and never overwrites mismatches. Dry runs do not write. Mutating PostgreSQL backfills lock their source rows; SQLite uses a write transaction. Activation rechecks the backfill before committing.
- Cards have `(board_id,id)` primary keys, same-board column foreign keys, per-card versions, creator/timestamps and soft deletion. Live-card positions have a partial `(board_id,column_id,position)` index. Column titles have independent versions. SQL/Pydantic/UI field limits remain.
- Supported operations: create_card, update_card, move_card, delete_card, restore_card, rename_column, assign and unassign. Every batch commits atomically, including permission/version checks and its board sequence increment. Conflict responses include authorized current values under `detail.current`.
- Expected versions refer to the start of a batch. Several operations on one card may use the same initial version; each explicit operation increments it. Automatic position compaction does not invalidate unrelated content edits. Exact positions and within-column moves work through the operation API.
- Creation drafts retain their card ID across retries. A regression test first proved that a lost response could otherwise generate a new ID; the real browser test now commits a card, drops the response, retries and verifies exactly one saved card.
- Removed public whole-board PUT and duplicate `/api/board` and `/api/chat` routes after moving the frontend. The board-specific chat endpoint remains. Until Phase 5 the complete-board assistant response is adapted into the same operation engine, retaining its whole-board stale-response check. No second JSON write path remains.
- First sign-in previously seeded samples while additional boards were empty. All production provisioning now starts empty. Historical tests explicitly seed their fixtures.
- Member/invitation list and inspection data transactions are read-only without row write locks. Rate counters still use their own short writes. Requests reuse one client connection, end helper transactions before provider waits, and close the connection at response completion. Neon runtime URLs must use the pooled hostname; operator URLs remain direct.

Assignment storage and permission checks are included to support the Phase 2 operation contract. Assignment UI, member departure/removal cleanup and ownership management remain Phase 3. History, undo, assistant operation responses/previews and the UI redesign remain later phases.

## Fresh-start plan and current status

Read-only dry-run results on 2026-12-29:

| Environment | Accounts retained | Boards removed | Cards removed | Memberships removed | Invitations removed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Local Docker | 2 | 2 | 20 | 0 | 0 |
| Production | 4 | 9 | 55 | 2 | 5 |

The reset removes boards and their dependent columns/cards/assignments, memberships and invitations. It clears server sessions where present and pending OAuth attempts, so accounts sign in again. Users and Google identity records are retained. After restart/sign-in, the app creates an empty initial board. No shared access is carried forward.

**Production remains unchanged.** No production reset, schema migration or deployment has been executed. Counts must be refreshed immediately before the approved cutover. Preview was not touched.

The local reset and migration to schema 7 have completed. Verification found 2 accounts, 0 boards and 0 cards before restarting the app. Account and Google identity records match the pre-reset backup; the backup passes SQLite quick_check and retains the original 20 cards. Private files are `/data/phase2-before-reset-20261229.db` and `/data/phase2-before-schema7-20261229.db` in `kanban-app_kanban-data`. The old runtime was retained as `kanban-phase2-before-reset:20261229`. The verified Phase 2 image is now running in the existing Compose service at http://localhost:8000; health and security headers pass. The existing Compose container was stopped before this work; routine tests use separate disposable databases.

### Commands to review

Run operator commands from `backend/`, with the direct target URL supplied privately as DATABASE_MIGRATION_URL. Never paste it into commands, logs or source.

```sh
uv run --frozen python -m app.manage_db reset-content --dry-run
```

For the **approved** fresh-start release, first stop traffic and drain every old writer/instance. Take a fresh private PostgreSQL backup and verify restoration into an isolated database. Then, only with explicit production reset/migration authorization:

```sh
uv run --frozen python -m app.manage_db reset-content --confirm-reset --backup-verified
uv run --frozen python -m app.manage_db migrate
```

`--backup-verified` is the operator's attestation of an actual private backup/restore rehearsal, not a command that creates one. The application must remain stopped between reset and activation. Grant the restricted runtime role DML on board_columns, cards, card_assignees and normalized_boards, in addition to the Phase 1 tables; keep sequence privileges and compatibility-table SELECT. Confirm the serving URL uses Neon's pooler.

The matching local SQLite procedure, with a stopped app, is:

```sh
python -m app.manage_db reset-content --sqlite /data/kanban.db --dry-run
python -m app.manage_db reset-content --sqlite /data/kanban.db --confirm-reset --backup /data/phase2-before-reset-20261229.db
python -m app.manage_db migrate --sqlite /data/kanban.db --backup /data/phase2-before-schema7-20261229.db
```

SQLite refuses a missing/reused backup destination and backs up through SQLite's consistent backup API. Preserve both backups privately. Confirm accounts/identities remain, old cards/memberships/invitations are absent, schema 7 passes, and fresh sign-in produces empty columns. Starting an old image after a reset would recreate old sample data; restart only the matching release.

Deploy a preview or production release only after its own explicit approval. Check health/database permissions, security headers, Google sign-in, empty first board, manual CRUD/reload, multiple-board isolation, shared permissions and concurrent operations. Promote only with approval.

## Preservation/backfill procedure

The user chose reset for the current data, but preservation tooling remains available and tested:

```sh
uv run --frozen python -m app.manage_db migrate --expand-only
uv run --frozen python -m app.manage_db backfill --dry-run
uv run --frozen python -m app.manage_db backfill
uv run --frozen python -m app.manage_db backfill --dry-run
uv run --frozen python -m app.manage_db migrate
```

Schema 6 remains compatible with Phase 1 and changes no existing JSON. During the write pause, backfill/verify all records before schema 7 activation. If an old writer changes JSON between backfill and activation, the source revision/content check refuses cutover. A mismatch requires investigation, not an overwrite/retry loop. Old instances must remain stopped after activation, including board creation; this is a maintenance-window cutover, not dual write.

Backfill returns board IDs, counts and statuses only. Validation failures omit source text. Initial timestamps/creator for legacy cards are assigned at backfill because legacy JSON did not contain them. After activation, edited normalized data can differ from its frozen JSON; backfill refuses to overwrite it. Do not rerun backfill as a synchronization job.

## Backup and rollback

Take and restore-rehearse a fresh environment backup before clearing any wanted data. Retain the current release/image and database snapshot. A code rollback to Phase 1 after schema 7 activation is incompatible: it cannot use normalized data or honor the new storage contract. Use a tested schema-7-compatible forward fix.

Restoring the pre-reset backup is a separate approved recovery operation: stop traffic, preserve the latest state, restore into an isolated database and verify first, then select a matching application/schema release. A pre-reset backup contains the intentionally removed boards/shares and loses subsequent writes. JSON snapshots alone are not a rollback copy of current normalized edits. Do not drop board_json, backup volumes or private archives in this phase.

## Verification

| Check | Phase 2 baseline | Phase 2 result |
| --- | --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 362 passed, 4 skipped | 393 passed, 4 skipped |
| Frontend Vitest | 90 passed, 7 files | 95 passed, 8 files |
| Playwright desktop/mobile | 62 passed, 10 skipped | 63 passed, 11 skipped |
| Lint / typecheck / production export | Passed | Passed |
| Docker runtime | Not run for baseline | Built; final source refresh verified before local release |

The first Phase 2 regression run failed on seeded first sign-in, missing normalized tables and the missing operation endpoint. New tests cover repeatable read-only dry runs, exact content/order verification, cutover refusal, native SQL field/FK limits, unrelated concurrent success, true conflicts/current values, exact positions, soft deletion/restoration, atomic rollback, assignments, reset confirmation/backups/account preservation, operator error privacy, removed routes, read-only sharing queries, one connection per request, provider waits without transactions and Neon pooler configuration.

Existing tests were not deleted. Tests for the old complete-board validation now explicitly validate that internal assistant schema and verify the public operation API rejects document payloads. Historical CRUD/isolation fixtures submit their drafts through the real typed-operation endpoint, using draft entity versions; dedicated tests exercise stale deletes and concurrent operations directly. Assertions account for server-owned versions rather than treating AI-provided metadata as canonical. Browser mocks now apply typed operations; real persistence uses the API. Optional sharing scenarios were changed to create a real same-card conflict because an unrelated card creation must now succeed.

Docker initially failed while archiving OneDrive reparse points, first in stale generated static output and then a required source script. File attributes confirmed the reparse points. A tar context materialized from tracked/non-ignored application bytes built successfully. `.dockerignore` now excludes generated static files, Windows virtualenvs and temporary artifacts. On this OneDrive workspace, direct filesystem-context builds can still encounter reparse-point limitations; the materialized-context build was used for verification. Ordinary source trees use the normal Dockerfile. To build the **committed release** from this OneDrive directory, use a binary-safe archive pipeline from the repository root:

```powershell
cmd /d /c "git archive --format=tar HEAD | docker build --target runtime -t kanban-app-app -"
docker compose up --no-build --detach --wait
```

That command builds committed files; materialize a working-copy context when testing uncommitted changes.

The Docker dependency install reported 8 advisory findings (one critical, seven moderate). Registry metadata and the [cross-spawn advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f) and [minimatch advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4) confirmed affected transitive build-tool versions. A compatible lockfile-only refresh updates cross-spawn 7.0.6 to 7.1.2, the TypeScript ESLint group 8.72.2 to 8.79.0, and its minimatch 10.2.6 to 11.0.30. Direct dependency pins and package.json remain unchanged. The prepared lockfile reports **0 vulnerabilities**; CI now checks high/critical advisories. The refreshed lockfile passed all 95 frontend tests, lint/typecheck and the production build in Docker. Desktop/mobile Playwright was repeated against that runtime and passed 63 tests with 11 skips. The extra skip is the mobile instance of the new real-API lost-response test, which runs once on desktop; the existing skips are unchanged.

No live provider calls or real Google consent were performed. The existing opt-in browser skips and engine-specific backend skips remain documented. Production/preview release checks remain pending authorization. No Redis, queue, websocket service or optional product feature was added.

## Local Google sign-in follow-up

The initial phase verification above did not complete real Google consent. The user's smoke check exposed a Google callback-registration mismatch, followed by an issued-at (`iat`) validation failure. Safe diagnostics confirmed the claim failure, and a fresh Google response measured the local container clock about three seconds behind. A signed-token test reproduced the failure before changing the zero-leeway setting to an explicit 30-second bound. Three new tests cover small future clock skew, excessive future skew and expired tokens; all 55 Google-auth tests pass. Existing signature/issuer/audience/nonce checks remain intact. Structured failure logs expose only stage/type/request ID and an allowlisted claim name, with privacy assertions. See [sign-in troubleshooting](GOOGLE_SIGN_IN.md#local-sign-in-troubleshooting-phase-2-follow-up). The fix is running locally with the existing database preserved; production is unchanged. The user confirmed reaching the board through real Google sign-in after this fix. The follow-up full CI run is separate from the initial counts above.
