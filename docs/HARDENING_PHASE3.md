# Phase 3: card allocation and board lifecycle

Branch: `hardening-phase-3`, based on `84413b3`. The user verified the Phase 2 local sign-in fix, checked the app and approved proceeding. Phase 4 has not started. Production reset, migration and deployment remain separately gated; none were performed.

## Baseline and confirmed findings

Before Phase 3 edits, [the full Phase 2 follow-up CI run](https://github.com/belwalparth/kanban_app/actions/runs/52529362123) passed: backend 396 passed/4 skipped on SQLite and disposable PostgreSQL, frontend 95 passed, Playwright 63 passed/11 skipped, audit, lint, typecheck and production build.

Assignment storage and permission-checked assign/unassign operations already existed from Phase 2. They were reused, not reimplemented. Regression tests confirmed that board reads omitted assignments and a safe collaborator list; the picker, initials and filters were missing; removal left assignments behind; and leave/delete/transfer routes were absent. The first valid regression run failed all six SQLite cases (PostgreSQL was not enabled for that first targeted run). Tests then passed against both engines after implementation.

## Changes

- Board reads and operation responses include `people: [{user_id,name,role}]` for the owner/current members, and cards include `assignee_ids`. Email-bearing management lists remain owner-only. Missing/email-like display names use a generic member label. Conflict responses and individual-card reads also include current assignees.
- Any member may assign or unassign several people in the same atomic operation batch as creation, text editing or movement. Server membership/version checks remain authoritative. New-card retries retain the draft ID; failed saves retain assignment selections.
- The editor has labeled assignee checkboxes; cards show initials with accessible full names. Filters support Assigned to me, a person and unassigned. They change rendering only: writes always derive from the complete canonical board. Closing sharing reloads current assignments.
- Removing a member or leaving clears every assignment on that board, including deleted cards, increments affected card versions and the board sequence, and appends grouped unassignment/membership events in the same transaction. Failed audit writes roll everything back. Assignment/removal races cannot leave a former member assigned. Restoring a deleted card does not reinstate that person.
- Members can leave after confirmation. Owners must transfer before leaving. Owners can delete after confirmation with a fresh revision; deletion cascades the board's content/shares/history while preserving accounts and other boards.
- Ownership transfer targets a current member, requires a fresh revision, makes the former owner a member, preserves valid assignments and revokes pending invitation links. The role change is audited and the UI refreshes its controls.
- Board settings is a native dialog with pending/error handling, focus restoration and explicit confirmation. A stale delete/transfer requires reloading settings and confirming again. Member additions/departures/transfer advance the board sequence for future polling.
- The operator demo import previously discarded new assignment metadata. A failing test proved it. It now refuses assigned sources until member mapping is handled deliberately, preserving the destination and keeping its private source backup.

Schema 8 adds the minimum `board_events` foundation needed for departure/transfer audit now. Full operation history, history UI, undo/redo and restore UI remain Phase 4. The current assistant remains the Phase 2 complete-board adapter and does not apply model-provided assignee metadata; typed assistant operations/previews are Phase 5. Drag/drop redesign and polling are Phase 6. No optional feature, dependency or service was added.

## Schema and compatibility

The assignment relation remains `card_assignees(board_id,card_id,user_id,assigned_by,assigned_at)`. Migration 8 adds `board_events` with per-board unique sequence, actor/source/group/operation, JSON before/after text and timestamp. Helpers append events under the board lock. There is no event mutation API. Whole-board deletion deliberately cascades its events. Runtime grants should allow event SELECT/INSERT plus sequence usage, without direct UPDATE/DELETE privileges.

Migration 8 cleans and audits legacy assignments whose user is no longer an owner/member, updates affected versions/board sequences and is repeatable. Card text, IDs, order, remaining assignments and frozen JSON are retained. The compatibility floor becomes **8**: older membership writers do not perform the required cleanup/audit. Do not roll back to schema-7 code after activation. SQLite schema-7 auto-upgrades take a new `.pre-allocation.db` backup; explicit migration requires a new `--backup` destination.

## Local and hosted release

The local upgrade to schema 8 is complete, and the verified runtime is healthy at http://localhost:8000. It preserved all 2 accounts, 1 board and 10 card records (including any soft-deleted rows). A private SQLite backup is `/data/phase3-before-schema8-20261229.db` in the existing Docker volume; the previous image is retained as `kanban-phase3-before-upgrade:84413b3`. Both database and backup pass quick_check. Exact comparisons found every existing account/identity, board, column, card, assignment, sharing and session row unchanged. Schema/floor 8, database health, security/request-ID headers and Google-only local auth configuration pass. This phase did not repeat the Phase 2 reset.

With the local service stopped, use the verified runtime and the existing volume:

```sh
python -m app.manage_db migrate --sqlite /data/kanban.db --backup /data/phase3-before-schema8-20261229.db
```

Compare account/identity, board, column, card, assignment and sharing rows against that backup before restarting. Verify SQLite integrity, schema/floor 8, database health, headers and auth configuration. Preserve backup volumes and images. Restore only during a stopped-service recovery with a matching database/image; save subsequent writes privately first.

OneDrive filesystem-context Docker builds retain the limitation documented in Phase 2. Build a committed release with the binary-safe archive pipeline from the repository root:

```powershell
cmd /d /c "git archive --format=tar HEAD | docker build --target runtime -t kanban-app-app -"
docker compose up --no-build --detach --wait
```

Uncommitted verification used a materialized source-byte tar context. Ordinary source trees can use the normal Dockerfile directly.

Production is still the last recorded schema-4 release. The selected account-preserving fresh start remains pending the explicit reset/migration/deployment authorization described in [Phase 2](HARDENING_PHASE2.md). Before an approved hosted release: pause/drain old writers, take and restore-rehearse a private backup, refresh reset counts, run the approved reset and migrations 1-8, grant restricted table/sequence privileges, then verify the approved preview before promotion. Runtime uses Neon's pooler; operator commands use the direct URL privately. Never print URLs/secrets. A pre-reset restore reintroduces the intentionally removed data and loses subsequent writes; prefer a schema-8-compatible forward fix.

## Verification

| Check | Phase 3 baseline | Phase 3 result |
| --- | --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 396 passed, 4 skipped | 422 passed, 4 skipped |
| Frontend Vitest | 95 passed | 102 passed, 9 files |
| Playwright regular desktop/mobile suite | 63 passed, 11 skipped | 65 passed, 13 skipped |
| Real three-user browser scenarios | Not run at baseline | 6 passed, desktop/mobile |
| Lint / typecheck / production export | Passed | Passed |
| Docker runtime and test fixture | Prior phase verified | Built |

The two extra regular-suite skips are the desktop/mobile instances of the new real-allocation scenario, run separately on its required disposable fixture. That second run also executes the four previously optional real-sharing instances: combined, **71 unique browser cases pass and 7 remain skipped**. Remaining skips cover opt-in live AI, extra board persistence, duplicate mobile persistence and native mobile drag. Real sharing/allocation now runs in CI with synthetic sessions and separate allocation accounts per project, without changing production rate limits.

The first local fixture copy happened before startup finished and reused stale synthetic cookies; waiting for health and copying the fresh session file fixed the setup. The new removal locator initially depended on a button that disappears during confirmation; it now matches both states. Repeated shared-user runs hit the existing invitation rate limit (confirmed 429 counts); allocation accounts were isolated first. The first full CI run then exposed timing-dependent reuse in the older sharing scenarios: running within one rate window reproduced the final mobile timeout at 31 requests against the unchanged 30-request limit. Sharing accounts are now also isolated by project, so no minute-boundary timing is needed. CI emits GitHub browser failure annotations. Fixture credentials stay in ignored files and are never committed/logged. Browser debug logs are excluded from Git and Docker contexts.

No existing test was deleted. Historical tests now account for intentional response metadata and membership sequence changes, while preserving exact board content/permission assertions. Legacy-schema fixtures drop the new audit table when rebuilding old SQL. Tests for AI/removal races capture the actual post-join revision so they still reach the provider/race rather than failing early on an obsolete hardcoded revision.

Real Google sign-in was confirmed by the user in Phase 2 after its clock-skew fix; Phase 3 browser users are synthetic. Real multi-account Google consent and hosted verification remain release checks. No live AI call or remote database write was performed for Phase 3. Stop after commit/push and verification for user approval before Phase 4.
