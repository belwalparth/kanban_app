# Schema 10 release handover

Release update: the user subsequently approved deployment and the data-preserving preview/production migrations. Both hosted databases now use schema/floor 10; the verified production release and recovery artifacts are recorded in [the release record](SCHEMA10_RELEASE.md). Local Docker remains unchanged. Future hosted changes require new explicit approval.

The following is the historical Phase 7 handover, prepared when the last recorded hosted database was schema 4. Its unresolved model/tooling and interactive Google acceptance limitations remain documented rather than represented as passing checks.

## Release gates

- Review `HARDENING_PHASE7.md` and the final commit/check results.
- Live model acceptance is blocked: the configured free model answers the synthetic count question, but its multi-operation proposals do not match requested card IDs/changes. Invalid proposals are rejected without writes. Do not treat successful synthetic-provider tests as proof of real-model reliability.
- The existing ESLint 9 tooling is end-of-life. The current React, accessibility and import plugins declare no ESLint 10 support; an attempted 10.17.0 upgrade was rejected rather than forcing incompatible peers or disabling rules. The compatible original direct pin remains, with the vulnerable transitive YAML parser patched to 4.3.3 and a clean advisory audit. Review this tooling limitation before release. See [ESLint support](https://eslint.org/version-support/) and [the YAML advisory](https://github.com/advisories/GHSA-2xrw-5p2q-h55j).
- Real external Google consent/two-account hosted acceptance has not been repeated in Phase 7. Disposable signed-session and mocked OAuth checks do not replace it.
- Obtain explicit approval for the intended preview migration/deployment, then separate production migration/promotion approval. Automatic Git deployment stays disabled for `hardening-phase-*` in both Vercel configuration files.

## Preview preparation

1. Confirm the Vercel project uses `backend/` as Root Directory, FastAPI, Python 3.14, Node 24 and Fluid compute. Include source files outside the root for the static frontend build. Keep default build hooks, CSP finalization and static routing intact.
2. Choose a stable HTTPS preview origin, an isolated preview database and a matching Google callback. Keep preview and production secrets/databases separate. Never upload the direct migration URL as a serving-function variable.
3. Securely configure `APP_ENV=preview`, its stable `APP_BASE_URL`, Google client settings, pooled runtime `DATABASE_URL`, a session secret, `ALLOW_DEMO_LOGIN=false`, the free-model settings and `UV_NO_DEV=1`.
4. The source function cap is now 240 seconds. The assistant has a 150-second read/inactivity limit and 180-second overall provider deadline, with a separate ten-second connect bound. Frontend fetch does not impose an earlier deadline. Confirm the deployed entrypoint's `timeout` with `vercel inspect <approved-preview-host> --json`; source configuration alone does not update a running deployment. See [Vercel duration configuration](https://vercel.com/docs/functions/configuring-functions/duration).

## Database change, after approval

Pause/drain old writers before migration. Take a private PostgreSQL custom-format backup with the schema-owner direct connection and restore it into a separate empty database. Verify row counts, identities, board/card contents, memberships, invitations, sessions, history and sequence values. Phase 7 rehearsed this with synthetic data: all 15 tables, sequence values and schema-10 checks matched. SQLite backup/restore was also verified.

The default plan preserves accounts and content. The earlier proposed hosted reset remains a separate decision requiring review and explicit approval; do not run `reset-content` as part of migration.

With the direct operator URL configured privately, run from `backend/`:

```sh
uv run --frozen python -m app.manage_db audit-limits
uv run --frozen python -m app.manage_db migrate
```

Keep database connection URLs and credentials in the private operator environment, outside shell arguments/logs. Run the audit and migration first on the restored rehearsal database. Migration 10 backfills existing creators to the current board owner and memberships to Member. Cards with more than five assignees abort migration for Owner review. Existing events and frozen JSON stay unchanged. The compatibility floor becomes 10; older broad-permission writers must remain stopped.

Grant the restricted runtime role schema usage, sequence usage, SELECT on schema metadata, normal DML on application tables, and SELECT/INSERT on `board_events`. Direct event UPDATE/DELETE must remain unavailable; whole-board deletion uses the existing audited referential cascade. Phase 7 verified schema checks, reads, card/assignment writes and event insertion with a restricted role, and verified that direct history UPDATE/DELETE privileges were absent. Use schema-owner credentials only for migrations/grants.

## Acceptance before promotion

- Verify health, home, icon/font/assets, strict CSP, no-store private APIs and 401/403/404/409/422/429 behavior over HTTPS; inspect logs for sanitized route/status data only.
- Use two Google accounts in separate profiles. Verify owner-created and member-created cards, self-assignment, Done restrictions, Viewer demotion with an open editor, assignment cleanup, removed access, re-invitation, per-user undo conflicts and Owner history restoration.
- Verify invitation acceptance with the exact invited email, pending ownership transfer/acceptance, leave and typed-name deletion on a disposable board. Invitation links are copied and shared manually; the app does not send email. Localhost links work only on the same computer.
- Verify persistence through sign-out/in, connection reuse and deployment replacement. Check desktop/mobile layout, keyboard, touch/fallback movement, drafts and focus recovery.
- Resolve the real-model gate, then verify answer-only responses and explicit preview/confirmation for larger tasks. Confirm that stale/forbidden batches apply nothing and that provider waits leave manual editing available. Do not silently switch models or automatically replay failed requests.

Promote only after these checks and explicit production approval. Keep a tested database backup and matching application artifact available.

## Rollback

For a schema-4-to-10 hosted upgrade, old application code cannot use the new database. Restoring the private pre-upgrade database and matching old artifact is the rollback pair. Restoring discards subsequent writes; if traffic has resumed, review/export those writes before deciding to restore. Do not lower the compatibility floor to bypass the safeguard.

The local Phase 7 change retains schema 10. Its retained pre-Phase-7 image can use the current database, but restores the shorter assistant timeout. Keep wanted volume data and private backups. A database restore is a separate recovery action, not part of an ordinary local image rollback.
