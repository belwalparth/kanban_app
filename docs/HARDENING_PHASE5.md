# Phase 5: assistant proposals and explicit confirmation

The user approved starting Phase 5 after the Phase 6 UI and favicon revisions (`de7fe3b`). Work on `hardening-phase-5`; preserve existing `docs/Plan.md` changes. Stop after verification, commit and push for approval. Remote migrations, resets and deployments remain separately gated.

Implementation and local verification completed on 2026-12-30. Phase 7 and hosted release await separate approval. Schema and compatibility floor remain 9.

## Execution plan

- Replace complete-board model output with the existing typed operation contract. Validate through the same atomic engine as manual writes, including entity versions, member assignment rules, board size and current permissions.
- Treat saved text and conversation history as untrusted context. Keep the current request separate in the provider payload, disclose only the selected board and safe member names, and bound input/output. Do not fetch links, run tools or expose credentials to the model. These prompt measures are defense in depth; explicit review and server validation are the enforcement boundary.
- Never save model changes during chat generation. Validate proposals in a transaction that rolls back, then return a server-derived before/after preview and a short-lived signed confirmation. Bind the confirmation to the account, board and canonical revision. Any intervening board change requires a new proposal. Apply only the signed batch after a separate explicit request; never call the provider again to confirm.
- Show plain-text previews with Apply changes and Discard. Require confirmation for every proposal, including deletes and bulk changes. Keep manual work available. Retain proposals only in per-board in-memory chat state, guard unfinished proposals during board navigation, and clear private state on access loss/logout. Applying must use the shared canonical board state, undo/history and exact-group delete notices.
- Handle duplicate/expired/uncertain confirmation safely, without automatic provider or mutation retries. Preserve error/draft memory before releasing pending navigation.

Schema stays 9; use the existing session secret to sign bounded stateless proposal envelopes, with a separate purpose salt. Confirmation replay cannot commit twice because the first atomic batch advances the board revision. No session/secret/token enters URLs, logs or static assets. PostgreSQL sequence gaps from rolled-back preview history are acceptable; no preview events persist.

## Verification plan

First confirm the immediate-write and complete-board gaps with regressions. Cover answers without changes, rejected legacy output, invalid operations, rollback/no preview history, tampered/expired/replayed/cross-account/cross-board confirmation, manual edits and access removal during provider waits or review, assignment permissions, destructive and bulk previews, provider failures and bounded hostile content. Exercise SQLite and disposable PostgreSQL, component/API tests and desktop/mobile browser confirmation flows. Retain current movement, polling, optimistic saves, native text undo and no-overflow behavior.

Run the complete existing checks, document intentional assertion updates for review-before-save behavior, retain private local backup/rollback assets for the runtime replacement, and record results here. No live provider call or remote change is implied by this phase authorization.

## API and enforcement

`POST /api/boards/{id}/chat` keeps the bounded revision/message/history request. Model output now requires `reply` and `operations` (empty for an answer); complete replacement boards are rejected. The selected board, safe member names and history are serialized as untrusted context alongside the current request. No provider tools, link fetching or external actions are enabled. Context/model-content/preview limits are 250,000 UTF-8 bytes, operation batches have at most 100 items, the streamed provider envelope stops at 1,000,000 bytes, and confirmation tokens are capped at 500,000 characters.

Generation returns `updated: false`, canonical state, an optional proposal (revision, typed operations, server-derived field changes and lifetime) and optional confirmation token. The operation engine validates each candidate batch and produces its event snapshots inside a transaction that always rolls back. This checks IDs, initial entity versions, current assignments and board size without persisting cards, board sequence or history.

`POST /api/boards/{id}/chat/confirm` accepts only `{token}`. The existing session secret signs the envelope through itsdangerous with a separate purpose salt. The token binds the exact batch to board ID, user ID, current session hash and reviewed revision, with a ten-minute maximum age. Confirmation authenticates the live session, verifies the envelope and current board access, locks the board, checks its revision and applies one atomic assistant history group. It does not contact the provider. Concurrent edits, membership changes and replay after a successful commit are rejected. Invalid/expired/foreign-session tokens cannot alter a proposal or append client-supplied operations.

Prompt wording is defense in depth, not a claim that model instructions cannot be manipulated. Even a hostile model returning valid deletions can only produce an unsaved, labeled preview. Every batch requires a separate human action. Preview text is rendered as plain text. Keyboard focus goes to the review heading rather than Apply, so pressing Enter on receipt does not confirm a proposal. Manual writes and polling continue; revision changes disable Apply, and the server checks independently. Closing/reopening retains the review and navigation guard. Revise/discard resolves that guard; logout/access loss clears private memory. Unknown confirmation outcomes clear the token and require explicit reload instead of replaying a potentially committed batch.

## Regression evidence and intentional updates

The initial two new checks failed against Phase 6: typed output returned 502, while a complete-board response could save immediately. Both now pass. A separate oversized-stream regression confirmed that the old provider client read the entire body; the bounded streaming client now stops early and closes the transport while retaining its total deadline and sanitized errors.

Historical CRUD, sharing, multi-board, Google-isolation and history cases remain. Their mock providers now emit typed operations; write assertions follow explicit confirmation and also assert that generation leaves the board unchanged. Invalid board-shape cases now exercise equivalent prohibited column operations/IDs in the typed contract. Provider schema assertions check the fixed column enum, discriminator and operation cap. Frontend tests similarly replace automatic-save mocks with preview plus confirmation, and generation-network failures now correctly leave manual editing available. Confirmation-network failures still require explicit reload. No assertion or timeout was weakened.

New coverage includes rollback/no preview events, actual before/after content, delete labeling, invalid operations/members/versions, bounded hostile data, token tampering/expiry/replay/session/account/board binding, CSRF/live sessions, intervening edits and removal, atomic confirmation failure, grouped assistant undo/redo, safe focus, pending-review navigation and recovery. The disposable browser fixture has an explicit synthetic-provider flag; real signed-confirmation browser cases never contact OpenRouter. The optional live synthetic CLI and browser checks follow the new review contract; the CLI itself is exercised offline.

## Verification results

| Check | Result |
| --- | --- |
| Backend, SQLite + disposable PostgreSQL 18 | 482 passed, 4 expected skips |
| Frontend Vitest | 129 passed, 13 files |
| Lint / TypeScript / static export | Passed |
| npm dependency audit | 0 vulnerabilities |
| Regular desktop/mobile Playwright | 95 passed, 19 expected skips |
| Separate real collaboration/history/assistant browser cases | 12 passed |
| Final focused assistant/navigation browsers after focus refinement | 32 passed |
| Docker runtime/test images | Built |

The browser runs represent **107 unique passes with seven remaining opt-in skips**: twelve regular-suite skips execute in the real fixture. Remaining skips cover live provider, extra persistence and older duplicate pointer/mobile checks; actual mobile touch/keyboard movement is covered. Sign-in, board, assistant, editor and destructive preview axe A/AA checks passed. Screenshots were reviewed on desktop and mobile; keyboard review also verifies that Enter on the preview heading cannot confirm. Automated scans complement review rather than certifying every screen reader/platform.

The audit's first attempt could not reach the registry from the sandbox; the authorized registry-access retry passed. Early migration-of-test-fixture failures were diagnosed before updating the old immediate-save assertions. A broad heading selector matching both the board title and a preview item was made exact. React's ref-render lint error was fixed by updating the availability ref in a layout effect, without disabling the rule. No test was deleted or given a longer timeout.

## Local release and rollback

The Phase 5 runtime is healthy at http://localhost:8000. A stopped-service private backup is `/data/phase5-before-assistant-20261230.db`; the prior image is retained as `kanban-phase5-before-upgrade:de7fe3b`. Every database row matched the backup after replacement. SQLite integrity/foreign-key checks passed. Home, health and the self-hosted font return 200; strict CSP remains present. Existing Google-only sign-in configuration and data are preserved. No reset or migration ran.

Both images read schema 9. Prefer correcting forward; a rollback to the prior image restores its immediate-save assistant, so disable AI in runtime settings before using that image. Stop the app, tag the retained image as `kanban-app-app:latest`, then run `docker compose up --no-build --detach --wait`. Keep the current database; restoring a backup is a separate recovery action that can discard later writes.

No live OpenRouter request, interactive external Google consent, remote migration or hosted deployment was performed. Model/service availability and real hosted acceptance remain Phase 7/release checks. Existing `docs/Plan.md` edits are preserved and excluded from the Phase 5 commit. The `hardening-phase-*` automatic Vercel deployment exclusion remains in place.
