# Phase 6 visual revision: dark workbench

Branch: `hardening-phase-6`. The user rejected the light UI at `25a3808` as too basic, then selected **Dark workbench: charcoal, clear type and coloured accents**. Phase 6 remains active; Phase 5 is pending. Stop after verification and commit/push for approval.

## Baseline

Before this revision, [the complete implementation CI](https://github.com/belwalparth/kanban_app/actions/runs/52592572485) passed: backend 454 passed/4 skipped on SQLite and disposable PostgreSQL 18, frontend 122 passed, regular browsers 81 passed/15 skipped and real multi-user browsers 8 passed. Lint, typecheck, audit and export passed. This revision changes frontend presentation/navigation and documentation, with no backend or schema changes.

## Changes

Applied Anthropic's [frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), following the user's selected direction. The updated [token plan and desktop/mobile wireframes](PHASE6_DESIGN.md) supersede the first light proposal. Screenshot review uses synthetic release-planning cards in a disposable database, separate from the user's data.

- Charcoal canvas and darker navigation establish a workbench; open lanes and slate cards separate content without large lane boxes, gradients or decorative shadows. Card actions have a darker tray. Headings, details and controls use distinct readable values.
- A real board navigator shows the selected board and shared-board labels. Mobile collapses it into a Boards disclosure. It reuses the existing guarded selection path and current accessible board list, preserving pending-write and unsaved-draft locks. The existing selector/management controls remain available.
- Self-hosted Source Sans 3 remains the sole family. Board titles are 24-28px, card titles 16px, body/controls 14px and metadata at least 12px. Pale foreground replaces navy text on charcoal; purple actions, blue links/focus and yellow actual completion retain defined colour roles.
- Search has a small identifying icon; completion reflects real Done cards. No new product feature, model, service or remote dependency was introduced. Manual editing, assignment, history, undo, precise movement, optimistic recovery, polling and assistant contracts remain.
- Responsive disclosure initializes after hydration so server and initial client markup agree. New browser checks verify real board selection, selected state, mobile disclosure, draft locks and absence of hydration errors.

## Verification and local release

| Check | Before revision | Revised result |
| --- | --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 454 passed, 4 skipped | 454 passed, 4 skipped |
| Frontend Vitest | 122 passed | 122 passed, 13 files |
| Regular desktop/mobile Playwright | 81 passed, 15 skipped | 83 passed, 15 skipped |
| Real multi-user desktop/mobile | 8 passed | 8 passed |
| Lint / typecheck / production export / audit | Passed | Passed, 0 audit vulnerabilities |
| Docker runtime and test images | Built | Built |

Together **91 unique browser cases pass, with seven remaining skips**; eight regular-suite skips run in the real multi-user suite. The same opt-in live AI/extra persistence/older mobile checks remain skipped. No test is deleted, weakened or given a longer timeout. The focused 14 redesign cases also passed, including axe A/AA scans of board, assistant and editor, mouse/touch/keyboard movement, independent save recovery and polling with drafts. Final screenshots were reviewed at 1440px desktop and 393px mobile widths, with the assistant open on desktop. The new navigator regression runs on both browser projects.

The dependency audit first failed because the sandbox blocked its registry request; the retry with registry access passed. The first local backup invocation failed on Windows argument quoting before touching data, and the old app restarted. Passing the backup program through standard input resolved that command issue.

The revised runtime is healthy at http://localhost:8000. A private backup lives at `/data/workbench-before-theme-20261230.db` in the existing volume; the previous image is retained as `kanban-workbench-before-upgrade:25a3808`. Before and after the replacement, every existing row matched the backup: 4 users, 3 Google identities, 3 boards, 15 columns, 13 cards, 6 assignments, 1 membership, 1 invitation, 5 events and 2 sessions. SQLite integrity/foreign-key checks passed. Home, database health and self-hosted font responses returned 200; strict CSP remained present. Google sign-in stays enabled and demo login disabled. No interactive external Google sign-in was repeated for this visual change.

For a UI rollback, stop the local app, tag `kanban-workbench-before-upgrade:25a3808` as `kanban-app-app`, then run `docker compose up --no-build --detach --wait`. Both images use schema 9. Preserve the current database; restoring a backup is a separate recovery action that can discard later writes.

Schema and compatibility floor remain 9. A local UI upgrade preserves all rows and uses a stopped-service private SQLite backup plus a retained prior image; it does not run a migration or reset. Production stays on its last recorded schema-4 release. Remote reset, migration and deployment still require separate explicit authorization. Real external Google consent, live model calls and remote release checks are not claimed as automated coverage.
