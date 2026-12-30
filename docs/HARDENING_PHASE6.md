# Phase 6: daily-work board redesign

The first light implementation (`25a3808`) passed verification but was rejected visually by the user. The selected dark workbench revision is documented in [the current revision report](PHASE6_VISUAL_REVISION.md) and [updated design](PHASE6_DESIGN.md). Counts and light palette below describe the original implementation baseline.

Branch: `hardening-phase-6`. Design commit: `15acaea`. The user explicitly moved Phase 6 before Phase 5, approved the desktop/mobile wireframes, and requested a design skill. Stop after implementation verification and commit/push for approval; Phase 5 is still pending.

## Baseline and confirmed gaps

The [complete design-commit CI](https://github.com/belwalparth/kanban_app/actions/runs/52573945580) passed before application edits: backend 452 passed/4 skipped on SQLite and disposable PostgreSQL, frontend 112 passed, regular Playwright 67 passed/15 skipped plus 8 real multi-user cases (75 unique passes/7 remaining skips), audit, lint, typecheck and export.

Inspection confirmed tall decorative headers, slogans/TASK badges/column numbers, 8-13px UI text, a blocking assistant, native column-only drag/drop, no search, globally locked saves and no unsaved-draft confirmation or periodic refresh. Six new UI regressions failed before fixes. A corrected backend regression confirmed that a lightweight private sequence read was missing (405); its first invocation lacked an imported test fixture, corrected before the valid regression run.

## Design and interactions

Applied Anthropic's [frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), discovered through find-skills. Follow the approved [wireframes and token plan](PHASE6_DESIGN.md). The working board supplies the visual identity; avoid promotional decoration. Local screenshot review is part of verification.

- Source Sans 3 regular/semibold WOFF2 is served locally with its OFL license. Body/card details/controls are 14px, card titles 16px, headings 20px and metadata at least 12px. Navy text, purple primary actions, blue links/focus, yellow highlights and darker supporting text replace low-contrast tiny labels. Gradients, decorative shadows, slogans, TASK labels, column numbers and heading dots are removed. Sign-in is a plain form.
- A compact board switcher and toolbar provide search, assignee filtering, safe member names, history and undo/redo. Five desktop lanes retain useful widths; scrolling is contained to the board. Mobile shows one lane at a time with a column selector and horizontally scrollable lanes. Touch targets are at least 44px. Search/filtering never changes the complete data used for mutations.
- Pinned dnd-kit pointer/keyboard sensors support precise positions within/across columns, visible insertion lines, cancel and announcements. Touch scroll outside drag handles remains native. Move to provides top/bottom/before-card placement over the full column, preserving hidden cards' relative order. Card titles open Edit; Move to, History and Delete remain directly discoverable instead of being hidden in an extra card menu.
- Pending mutations overlay the newest confirmed snapshot. Only affected cards/columns are locked; independent writes proceed, canonical revisions never go backward, and failed layers roll back without discarding other pending/successful work. Save closes the editor optimistically. Failure restores the draft or queues Reopen unsaved draft without replacing another editor. Pending/recoverable drafts still guard navigation/unload. Expected versions remain server-owned. Card and column editors preserve captured versions through polling; conflict retries use explicitly reviewed current versions. Creation retries retain the same ID.
- The assistant docks beside the board and becomes a lower panel on mobile. There is no modal backdrop or focus trap. Draft/conversation memory remains per board and is saved before releasing queued navigation. Manual edits can continue while the assistant thinks; the transitional server revision guard safely rejects stale assistant results. Typed assistant output, destructive previews and prompt-injection protection remain Phase 5.
- Closing a dirty card draft requires Keep editing or Discard changes; browser unload also warns. Text-field undo remains native. Permissions/401/404 recovery clear inaccessible board and assistant/history state.
- GET `/api/boards/{id}/sequence` checks current access in a read transaction and returns only revision, with no-store. Poll about every five seconds while visible, one request at a time, backing off to 60 seconds after errors. Fetch content only when changed; focus can refresh immediately. Preserve open card/column drafts, search/filter choices and pending overlays. Pause during a drag and stop on unmount/logout.

Schema remains **9**. No service, optional feature, remote database write or deployment is added. SQLite and PostgreSQL retain the same operation/permission/history engine. Permission and revision are read together for sequence checks.

## Local release and rollback

The verified Phase 6 runtime is healthy at http://localhost:8000. This upgrade performed no migration or reset. A private backup is `/data/phase6-before-ui-20261230.db` in the existing Docker volume; the previous image is retained as `kanban-phase6-before-upgrade:6bd8465`.

Exact private comparisons before and after startup preserved every row in every application/schema table: 4 accounts, 3 Google identities, 3 boards, 15 columns, 13 card records, 6 assignments, 1 membership, 1 invitation, 3 sessions, 5 history events and all normalization/rate/compatibility metadata. Both databases pass SQLite quick_check, foreign_key_check is clear, and schema/floor remains 9. Health is 200; security/request-ID headers, self-hosted font delivery and Google-only configuration (demo off) pass.

For an ordinary UI rollback, stop the app, tag the retained schema-9 Phase 4 image as `kanban-app-app`, then `docker compose up --no-build --detach --wait`. It can read the current schema-9 data/history; do not restore an older database just to roll back the UI. A deliberate data restore needs a stopped-service recovery and preservation of subsequent writes. Keep private backups outside source/static assets.

OneDrive's earlier Docker context limitation remains: a committed release can use `cmd /d /c "git archive --format=tar HEAD | docker build --target runtime -t kanban-app-app -"`, followed by Compose with `--no-build`. Uncommitted verification used a materialized source-byte context excluding secrets/generated assets. Runtime/test images built successfully.

## Verification

| Check | Before Phase 6 | Phase 6 result |
| --- | --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 452 passed, 4 skipped | 454 passed, 4 skipped |
| Frontend Vitest | 112 passed | 122 passed, 13 files |
| Regular desktop/mobile Playwright | 67 passed, 15 skipped | 81 passed, 15 skipped |
| Real multi-user desktop/mobile | 8 passed | 8 passed |
| Lint / typecheck / production export / audit | Passed | Passed, no audit vulnerabilities |
| Docker runtime/test images | Prior phase built | Built |

Together **89 unique browser cases pass; seven remain skipped**. Eight regular-suite skips are executed in the real multi-user run. The remaining skips cover opt-in live AI, extra board persistence and duplicate mobile persistence/older pointer checks; actual mobile touch dragging now has its own passing case. No live provider call was made.

New checks cover independent optimistic saves/rollback, submitted editor recovery without clobbering another draft, captured column versions through polling/conflicts, exact mouse/touch/keyboard placement across/within columns, Move to with hidden cards/reserved-looking IDs, native text undo, visible/hidden sequence checks, dirty draft confirmation, private sequence reads on both databases and axe A/AA scans of board/assistant/editor. Accessibility scans supplement keyboard, contrast and screenshot review rather than certifying every assistive-technology combination.

Existing tests are retained. Intentional behavior updates change heading punctuation/plain sign-in copy, assistant role from dialog to complementary, explicit confirmation before draft discard, independent-save/editor-close expectations, and mobile contained lane scrolling. Old jsdom native drag events now exercise Move to while real browser tests cover actual sensors. The test server applies only derived operations so unrelated pending changes are not accidentally persisted by a mock whole-board replacement. Persistence/collaboration checks wait for confirmed Saved status; signed-out reload scenarios keep their sign-in assertions. The initial reload smoke check waits for initial ancillary requests before reloading. Editor error checks are scoped to the dialog instead of matching Next's separate announcement region.

Browser checks exposed missing recalculation while moving within one drop target, keyboard scrolling/measurement timing and target preservation during sorting. Horizontal keyboard coordinates now select adjacent lanes independently of lane heights; keyboard scrolling is immediate. Regression tests assert insertion lines before dropping, save completion before another drag and cancellation without writes. Full Windows frontend runs intermittently timed out during initial rendering while isolated suites passed; limiting Vitest to two workers preserves isolation/assertions and the complete 122-case run passes. No timeout or assertion was relaxed. The final browser pass corrected overly broad readiness checks in two signed-out tests. Mobile signed-in names remain visible.

No test is deleted or weakened. Live provider calls, real multi-account Google consent and remote release checks remain separate; earlier user-confirmed local Google sign-in is retained. Production stays on the last recorded schema-4 release, pending separate explicit reset/migration/deployment authorization.
