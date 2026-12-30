# Permission hardening

The user's permission specification supersedes the broad Phase 2–5 member rules. Work is isolated on `hardening-phase-permissions`; hosted migrations and deployments remain unapproved. Preserve `docs/Plan.md` and existing data.

Confirmed distinctions: deleting a board deletes its history; no separate history deletion is allowed. A Member may assign themselves only when the card is unassigned, including on their own cards.

Implementation: a deny-by-default policy shared by operations, lifecycle, history and assistant; schema 10 adds membership/invitation roles, deletion provenance and pending ownership acceptance. Existing card creators become the current board owner; existing memberships become Members. Authorize under the board lock using current database state, then apply and audit in the same transaction. Initial entity versions remain the batch concurrency contract; authorization observes earlier operations in that batch.

The UI consumes server capabilities and explains unavailable actions while preserving the approved layout. Member and Viewer names remain available through the safe board `people` list; email-bearing `/members` and invitation management remain Owner-only. No permanent individual-card deletion endpoint exists. The Owner can restore historical card values, retaining only currently eligible assignees. Undo checks the reverse operation's current permissions and preserves the existing conflict guards.

Schema 10 raises the minimum application schema to 10: old broad-permission writers must not run against the upgraded database. The additive columns precede the compatibility cutover in one migration transaction, under a write pause. Frozen JSON and existing events remain unchanged. More than five existing assignees on any card aborts migration; the Owner must review those cards before retrying. No assignments are silently dropped to meet the limit. Missing historical deletion actors remain null and permit Owner-only restoration. Back up before migration; rollback requires restoring that backup and loses subsequent writes. No remote migration or deployment is part of this work.

Validation (2026-12-30):

- Full backend suite: **506 passed, 4 skipped**, using SQLite and a disposable PostgreSQL 18 container. Each engine checks 8,000 policy combinations and 2,560 actual locked mutation transactions. The four remaining skips are existing opt-in checks.
- Direct APIs cover client actor/creator spoofing, cross-board cards/assignees, Viewer reads and denied writes, mixed forbidden batches and rollback, creator/deleter restoration, and history value restoration without reinstating Viewers/former collaborators.
- Revocation tests cover a waiting manual request, waiting undo, generation during removal, and confirmation after demotion. Concurrent assignment requests at four assignees produce one success and one stale conflict; retrying a sixth assignment returns 422. Duplicate assignment creates no event/version/revision.
- Frontend: **132 passed**; lint, TypeScript and static export pass; dependency audit reports zero vulnerabilities. Tests cover Viewer controls, self-assignment without edit rights, required board-name confirmation and nominated ownership acceptance.
- Regular desktop/mobile browsers: **95 passing cases** (93 in the full run plus both corrected board-name cleanup cases rerun successfully). The full run skipped 21 opt-in cases. Real disposable multi-user/synthetic-assistant browsers: **14 passed**; the two permission cases were also extended and rerun for Owner history restoration. Seven unrelated opt-in cases remain unrun. Existing accessibility scans, movement, drafts, optimistic saves and overflow checks remain in the browser suite.
- A disposable copy of the wanted local schema-9 database was upgraded twice. Every existing table row was compared, allowing only specified metadata/backfill changes; SQLite quick-check and foreign-key checks pass. No accounts, card values, frozen JSON or existing history were reset.

Historical tests deliberately updated: unrestricted member column edits now use Owner renames; cross-user conflict fixtures grant assignments or use the Member's own card; ownership fixtures require target acceptance; deletion fixtures supply the exact name; API equality checks distinguish actor-specific capabilities from saved values. Schema reconstruction fixtures remove actual schema-10 columns before replaying old migrations. No tests were deleted or weakened to conceal a failure.

An invalid model card ID returns 422 rather than a board-access 404, so it cannot clear an otherwise accessible board in the UI. Forbidden batches retain the indexed 403 reason; expiry/staleness and real access loss retain their guarded behavior. The affected assistant suites are rerun after this final error-classification correction.

The final affected assistant suites pass **69/69** on SQLite/PostgreSQL. All **132** frontend tests, lint, TypeScript and export pass again after the last correction.

Local runtime is upgraded and healthy at `http://localhost:8000`. The private volume backup `/data/permissions-before-schema10-20261230.db` and prior image `kanban-permissions-before-schema10:ce21d4c` are retained. Writes were paused, the backup was verified, migration 10 was applied, and every live table row was compared with the backup before restarting. Only the specified metadata/backfill changed; quick-check and foreign-key checks pass. The container uses the matching schema-10 frontend/backend. No accounts or content were reset.

Hosted databases and deployments remain unchanged. No live external model or real Google account flow was repeated for this extension; disposable signed sessions and a synthetic provider cover the integration paths. Phase 7 and every hosted migration/deployment still require separate approval.
