# Phase 4: history, undo and redo

Branch: `hardening-phase-4`. Phase 3 was approved with "approved". Stop after verification and commit/push for approval before Phase 5. No optional feature, dependency or service was added.

## Baseline and confirmed gaps

Before edits, the [successful Phase 3 CI run](https://github.com/belwalparth/kanban_app/actions/runs/52539226884) at `01d7db5` verified backend 422 passed/4 skipped, frontend 102 passed, regular Playwright 65 passed/13 skipped, six real multi-user browser cases, audit, lint, typecheck and production build. Together 71 unique browser cases passed, with seven remaining skips.

Code inspection and six initially failing SQLite regression cases confirmed missing history/undo routes, missing operation snapshots and mutable audit records. Existing Phase 3 departure/ownership audit was retained. No prior card history is fabricated.

## Changes

- Card/column operations append full before/after snapshots under the board lock in the same transaction. Each batch or assistant request is one group. Server-controlled actor and source distinguish user and assistant changes. Board creation/rename and access-management actions are audited without undoable permission changes. Invitation audit contains IDs, never tokens or emails.
- Migration 9 adds action, related group and entity lookup metadata/indexes, then protects events against updates/deletes. Explicit whole-board deletion can cascade history. Existing account-reference anonymization can only null an actor after that account is deleted, with every other event field unchanged. There is no event edit API.
- Per-user undo/redo stacks are derived from immutable group metadata. Undo/redo append new events through the same typed operation engine; versions remain monotonic. A specific incarnation group is required, so duplicate/concurrent requests cannot accidentally undo a different step. A new apply clears that user's redo stack.
- Guards compare current values and complete version chains. Own later undone actions can be traversed; another actor's changes are refused, including change-and-undo back to identical values. Stable neighbor anchors preserve unrelated cards and refuse ambiguous destination order. All inverse operations are atomic.
- Current board access and assignment membership are rechecked. Restoring never reassigns former members. Access/ownership changes remain audited rather than granting permissions through undo.
- Board/card history is newest first, paginated and accessible only to current collaborators. Actor names use safe fallbacks without email exposure. The panel shows full before/after values and deleted cards with current-version restoration. Ordinary deleted-card restoration appends in the saved column; undo uses saved neighbor anchors.
- Undo/Redo buttons, Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z respect native text-field undo and open drafts. Delete notices target the exact saved group; an assistant deletion offers undo for that entire assistant change. Revoked access clears open history. History errors retain explicit recovery controls.
- Board responses expose the latest canonical `change_group_id`, consistently on GET and mutations. Chat completion saves reply/error/draft memory before releasing queued navigation, fixing an async completion race exposed by the existing workspace regression test.

The assistant still uses the transitional complete-board adapter; typed model output, destructive previews and prompt-injection tests remain Phase 5. The larger design, drag ordering, polling and optimistic saves remain Phase 6.

## Schema and release

Source requires schema/floor **9**. Migration 9 retains accounts, boards, cards, assignments, shares, sessions, frozen JSON and all prior event payloads. It annotates legacy unassignment entity IDs. Stop schema-8 writers before activation; they do not record the required complete history. Rollback requires a matching private database backup and application image, or a schema-9-compatible forward fix. Save subsequent writes before any stopped-service restore.

Local schema-8 auto-upgrades create `.pre-history.db`. For a deliberate local upgrade, stop the app and use a new private destination:

```sh
python -m app.manage_db migrate --sqlite /data/kanban.db --backup /data/phase4-before-schema9-20261229.db
```

The local upgrade is complete and healthy at http://localhost:8000. The backup is `/data/phase4-before-schema9-20261229.db` in the existing private Docker volume; the old image is `kanban-phase4-before-upgrade:01d7db5`. Exact private comparisons preserved all 3 accounts, 2 Google identities, 2 boards, 10 columns, 12 card records, 6 assignments, 1 membership, 1 invitation, 2 sessions and 2 normalized markers. There were no pre-existing event rows in this local database. Both files pass quick_check, foreign_key_check is clear, and schema/floor is 9. Health and security/request-ID headers pass. The Phase 2 reset was not repeated.

For another upgrade, compare every existing account/identity, board, column, card, assignment, sharing, session and normalized marker row against the backup before restarting. Compare all original event columns, allowing only added metadata. Verify both files with SQLite quick_check, the schema/floor, health, security/request-ID headers and Google configuration.

Production remains the last recorded schema-4 release. The selected account-preserving hosted fresh start still awaits explicit reset/migration/deployment approval. On an approved release: pause/drain writers, take and restore-rehearse a private backup, refresh reset counts, run the approved reset and migrations 1-9, grant restricted table/sequence privileges, verify the approved preview, then promote. Runtime uses Neon's pooler; operator migration uses the direct URL privately. Never print credentials. Runtime event grants are SELECT/INSERT plus sequence usage, without direct UPDATE/DELETE. Hosted restricted-grant validation is a release check.

OneDrive's normal Docker build-context limitation remains. For a committed release use:

```powershell
cmd /d /c "git archive --format=tar HEAD | docker build --target runtime -t kanban-app-app -"
docker compose up --no-build --detach --wait
```

Uncommitted verification used a materialized source-byte tar context with secrets and generated assets excluded.

## Verification

| Check | Phase 4 baseline | Phase 4 result |
| --- | --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 422 passed, 4 skipped | 452 passed, 4 skipped |
| Frontend Vitest | 102 passed | 112 passed, 11 files |
| Playwright regular desktop/mobile | 65 passed, 13 skipped | 67 passed, 15 skipped |
| Real multi-user desktop/mobile | 6 passed | 8 passed |
| Lint / typecheck / production export | Passed | Passed |
| Docker runtime / test fixture | Prior phase verified | Built |

Together **75 unique browser cases pass; seven remain skipped**. The two extra regular skips are the new real-history scenario, executed separately with the existing real sharing/allocation tests. Remaining skips cover opt-in live AI, extra board persistence, duplicate mobile persistence and native mobile drag. CI runs browser suites sequentially, including the real history scenario.

New backend coverage includes grouped undo/redo, other-user conflicts, change-and-undo conflicts, stale/concurrent target requests, atomic rollback, ordering anchors, current permissions, removed assignees, safe pagination, actor anonymization and repeatable schema-8-to-9 migration retaining old payloads. UI/browser checks cover history, exact delete recovery, restore versions, native text undo, desktop/mobile shortcuts, grouped bulk undo and access revocation.

No tests were deleted or weakened. Intentional history/response changes required updating old assertions: setup now creates audit events; response metadata includes the canonical group; rollback compares existing history rather than expecting none. Legacy fixtures reconstruct their actual old schema; the missing-ledger test restores the ledger entry after asserting startup rejection rather than replaying ALTER against an already-current physical schema.

Regression checks exposed and fixed stale snapshots for no-op inverse groups, the narrow FK actor-anonymization exception, and queued assistant-navigation memory loss. A new test initially used an unsupported Testing Library option; its locator was corrected. Running two browser suites concurrently caused a shared trace-output collision; rerunning the full regular suite alone passed all 67 cases. Production rate limits were unchanged.

Real Google sign-in was user-confirmed in Phase 2. Phase 4 multi-user browser sessions are synthetic; no live AI call or remote database write was performed. Real multi-account Google consent, hosted preview and production promotion remain separately approved release checks.
