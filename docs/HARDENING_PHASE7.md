# Phase 7: verification and release handover

The user approved Phase 7 with "phase 7" on 2027-01-01 and confirmed that the reported sharing issue is resolved. Work on `hardening-phase-7`, starting from `310cca0`. Preserve the existing unstaged `docs/Plan.md` changes. Schema/floor remains 10. No wanted database reset, hosted migration or deployment is authorized.

## Execution

1. Run the current frontend, backend SQLite/PostgreSQL, static export, dependency audit and Docker/Vercel-build checks.
2. Run desktop/mobile browser, accessibility, permission, collaboration, history and signed assistant-confirmation checks with disposable storage. Exercise the remaining opt-in multi-board persistence case.
3. Review desktop/mobile behavior and security/recovery boundaries. Rehearse backup/restore and migration compatibility on disposable copies only.
4. Attempt the configured free-model smoke check with synthetic data; record provider availability without exposing credentials or sending wanted board contents. Interactive real Google consent and hosted acceptance remain separately recorded if unavailable.
5. Produce a concrete release/rollback checklist, report unresolved gates, commit/push with automatic deployment disabled, and stop before any hosted change.

## Results

Initial current-source verification passed 506 backend tests (four platform-specific skips), 132 frontend tests, 95 regular desktop/mobile browsers and 14 real multi-user/synthetic-assistant browsers. The extra opt-in multi-board persistence browser passed. SQLite backup/restore and a PostgreSQL custom dump/restore matched every row, all 15 tables and sequence values. Restricted runtime schema reads, card/assignment writes and append-only event insertion passed; direct history UPDATE/DELETE grants were absent. The actual Vercel build hook completed with Python 3.14 and Node 24.

The user additionally requested a larger API window. Regressions confirmed the old 30-second read/40-second total provider limit and 60-second host cap. The source now uses 150-second read, 180-second total, ten-second connect and 240-second function limits. Delayed-response and host-headroom checks pass; existing hard cancellation/no-retry guards remain. The opt-in live browser's waits now follow the deliberately longer request contract, and its expected new-card metadata follows schema 10. The complete rerun against the Vercel-hook artifact passed **508 tests, four platform-specific skips**. The extra database configuration file is included in the Docker test target for its host-budget regression.

The current npm audit found [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j) in ESLint's transitive `js-yaml` 4.3.2. Only that lockfile entry was updated to patched 4.3.3; fresh `npm ci` and audit pass. Backend runtime dependency audit reports no known vulnerabilities. ESLint 9's end-of-life warning was investigated: the current React, JSX accessibility and import plugins reject ESLint 10 in their peer ranges. The attempted 10.17.0 upgrade was reverted without forcing peers or disabling rules; the original compatible direct pins remain. This tooling support limitation is a documented release gate.

The configured free model passed the live synthetic count question but failed the requested multi-operation contract. A separate diagnostic produced incorrect synthetic card IDs; the server rejected it with 422 and no writes. No wanted board data or credentials were included in model context or diagnostic output; normal provider authentication remained in its server-side header. No model was silently substituted and no failed request was automatically replayed. Live model acceptance is **blocked**, not marked passed.

Agent-browser review used an isolated disposable session. Desktop/mobile sharing scans reported zero violations, with contrast items requiring manual review. Measured visible foreground/background pairs give 10.31:1 for sharing paragraphs and 7.24:1 for hints; keyboard focus starts at the email field, Escape restores Share board focus and mobile layout has no horizontal overflow. Existing automated axe scans cover sign-in, board, assistant/editor and previews; they do not certify every screen reader/platform.

The user also requested a code cleanup after verification. A new performance regression reproduced 88 queries for 80 cards versus eight for an empty board. The cleanup loads eligible assignees once per board, centralizes permission response formatting, reuses mutation snapshots and consolidates frontend API-error parsing. Transaction/access checks and the approved layout remain. The focused SQLite permission/provider run passed 48 tests (13 PostgreSQL cases skipped in that SQLite-only run); the full cleaned SQLite/PostgreSQL/frontend/browser checks are still running. Existing `docs/Plan.md` remains untouched.

## Cleanup completion and final checks

The cleanup keeps the existing modules and shared authorization boundary. Eligible assignees are fetched once per board; card snapshots are reused inside the same locked mutation transaction; duplicate route-level access lookup was removed while the engine retains its own mandatory lock/access check. History shares the eligible-member lookup. Frontend board, sharing, history and assistant clients use one API-error parser that preserves permission reasons, Retry-After and conflict values, including a safe non-JSON fallback. Related imports were consolidated. Frozen snapshots and operator/migration adapters remain part of the compatibility contract.

Measured board-reader queries are **nine for an empty board and nine for 80 cards**, versus eight and 88 before cleanup. The scaling regression passes on SQLite and PostgreSQL. Seven API-client regressions verify permission errors across five clients, conflict values and an upstream non-JSON failure.

| Final cleaned-source check | Result |
| --- | --- |
| Complete SQLite + disposable PostgreSQL 18 suite | **510 passed, 4 platform-specific skips** |
| Frontend Vitest | **139 passed, 15 files** |
| Lint / TypeScript / static export | Passed |
| Regular desktop/mobile browsers | **95 passed, 21 opt-in skips** |
| Real collaboration/permissions/history/synthetic assistant browsers | **14 passed** |
| Extra opt-in multi-board persistence | **1 passed** |
| Backend runtime dependency audit | No known vulnerabilities |
| Frontend dependency audit after YAML patch | Zero vulnerabilities |
| Docker test/runtime and Vercel build hook | Built successfully |

This is **110 unique passing browser cases**, with six remaining deliberately opt-in/platform-duplicate cases. The live-model gate is recorded separately as failed, not counted as a pass. The longer live-browser wait contract is intentional for the approved deadline extension; assertions, operation limits, server cancellation, no-retry behavior and data safety checks were retained.

Local Docker now runs the cleaned build with the 150-second read / 180-second total provider window at `http://localhost:8000`. Schema/floor remains 10; no migration or reset ran. The private backup is `/data/phase7-before-timeout-cleanup-20270101.db`, and the previous image is retained as `kanban-phase7-before-upgrade:310cca0`. Every database row matches the backup after restart; integrity and foreign keys pass. Health, home, icon and both self-hosted fonts return 200, CSP is present, Google sign-in remains enabled and demo login disabled.

Verification and the requested cleanup were completed locally before release. The user later approved the data-preserving hosted migrations and deployment: see [the schema-10 release record](SCHEMA10_RELEASE.md) for 51 passing hosted preview checks and 33 public production checks. External Google consent, live-model reliability and lint ecosystem limitations remain documented in `RELEASE_HANDOVER.md`. Existing `docs/Plan.md` edits remain excluded from the release commits.
