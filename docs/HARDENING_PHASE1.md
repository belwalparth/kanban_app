# Phase 1: safety foundations

Implemented on branch `hardening-phase-1`, 2026-12-29. Phase 2 has not started. No preview/production migration or deployment was run. Production input auditing used an explicitly read-only transaction.

## Confirmed findings

All Phase 1 review findings were confirmed; none was rejected or skipped.

| Finding | Evidence before changes | Result |
| --- | --- | --- |
| Schema rollback failure | `database.check_schema` compared the exact migration list. Newer additive-schema regression failed. | Require the application's migration subset and table/column contract; enforce an explicit compatibility floor. |
| SQL splitting | `database.migrate` split on semicolons. Quoted-string/trigger regression failed. | SQLite complete_statement; PostgreSQL native script parsing, preserving migration transaction rollback. |
| Missing field caps | Card ID/title/details and column title had no individual maximum. Four boundary regressions failed. | Pydantic, SQL triggers and browser inputs enforce limits; generated IDs remain bounded. |
| No rate limits | No limiter/counter existed in auth, chat or sharing routes. | Atomic database counters, per-user AI/invitation limits, per-peer login limits; 429 and Retry-After. |
| Unbounded body buffering | Middleware awaited request.body. Raw ASGI tests consumed a third chunk after exceeding the cap. | Count bytes before appending; stop receiving immediately on overflow, including missing/false Content-Length. |
| Missing headers | Static/API responses and Vercel config omitted the requested headers. Four response regressions failed. | CSP, nosniff, referrer and frame protection on FastAPI and CDN configuration. |
| Cookie-only logout | No session table; copied-cookie replay after logout succeeded. | Hashed random server sessions, current-session revocation, sign out everywhere, eight-hour expiry. |
| Floating dependencies | All frontend direct dependencies used latest. | Exact package and lockfile-root versions match the existing resolved lockfile. No package upgrade was needed. |
| Missing CI | No .github workflow existed. | Checks workflow runs frontend/backend, both databases, build and desktop/mobile Playwright. No deployment step. |
| Weak operations | Health returned a literal ok without storage access; no request IDs or request metadata logs. | Health queries storage, 503 on failure; generated request IDs and structured logs containing safe metadata only. |

The first regression run against the original implementation produced 14 failures and one PostgreSQL skip. Those regressions now pass. Later tests cover SQL constraints on both engines, Unicode boundaries, compatibility rejection, migration rollback, read-only audit/abort, shared atomic rate counters and expiry, revocation/legacy sessions, log privacy, strict CSP hydration and native browser input caps.

## Limits and behavior

| Field/action | Limit |
| --- | --- |
| Card title | 200 Unicode code points |
| Card details | 20,000 Unicode code points |
| Column title | 100 Unicode code points |
| Card ID | 128 Unicode code points |
| Board JSON | Existing 1 MB serialized cap retained |
| Unsafe API request body | 2,000,000 bytes, enforced during receipt |
| AI requests | 20 per user per fixed 60-second window, shared across boards and legacy/new routes |
| Invitation create/list/revoke/inspect/accept | 30 per user per fixed 60-second window, shared across these endpoints |
| Demo login and Google start/callback | 120 requests per ASGI peer per fixed 900-second window |

Rate subjects are hashed before persistence. Counters are atomic on both engines and expired rows are removed on use. Retry-After is the number of seconds to the window boundary. Fixed windows allow bursts near a boundary. Login uses the ASGI peer, ignoring caller-supplied forwarding headers; verify platform peer behavior during the approved preview check, since a shared proxy address aggregates those clients. UI errors show the retry delay and keep rejected AI drafts without blocking manual edits or retrying automatically.

Browser maxLength counts UTF-16 units; it is stricter than code-point limits for supplementary characters. There is no editable ID field; generated UUID-based IDs fit the cap. Existing oversized records are reported by board ID, column/card array index, field and length only. Migration aborts without modifying/truncating them. See `python -m app.manage_db audit-limits` in [database operations](DATABASE_OPERATIONS.md).

Production read-only audit: **9 boards, 0 oversized fields**. Preview's local configuration contained no usable database URL, so its audit remains pending. No non-disposable local backend database was found. Synthetic oversized SQLite data was verified to survive a refused migration unchanged; direct SQL cap tests ran on SQLite and PostgreSQL.

Schema 5 adds compatibility metadata, session records and abuse counters. Old cookie-only sessions require a new sign-in. Pre-Phase-1 binaries still reject newer schemas and cannot honor revocation; use a schema-5-compatible rollback target or forward fix. Future expand releases retain the compatibility floor; contract releases raise it deliberately. Board JSON remains intact. See [expand/contract and rollback](DATABASE_OPERATIONS.md).

CSP uses script-src 'self', with no unsafe-inline/unsafe-eval for scripts. The export finalizer moves inline Next hydration scripts into deterministic same-origin files. Inline styles remain allowed for React/Next compatibility. Browser tests verify hydration without CSP violations and block a synthetic inline script. Vercel CDN headers are configured but await an approved hosted check. CDN-only responses bypass Python request IDs/logs; use platform tracing there.

## Verification

Baseline ran before implementation, after resolving local environment setup failures. External provider settings were removed from test processes; no live provider call was made.

| Check | Baseline | Phase 1 final |
| --- | --- | --- |
| Backend, SQLite only | 266 passed, 58 skipped | 296 passed, 70 skipped |
| Backend, SQLite and disposable PostgreSQL 18 | Not configured initially | 362 passed, 4 skipped |
| Frontend Vitest | 88 passed, 7 files | 90 passed, 7 files |
| Playwright desktop/mobile Chrome | 58 passed, 10 skipped | 62 passed, 10 skipped |
| ESLint | Passed | Passed |
| TypeScript | Passed | Passed |
| Next.js production export | Passed | Passed, including CSP finalizer |
| Whitespace check | Not recorded | Passed |

There are 42 additional backend cases. The comparable SQLite run gains 30 passing cases and 12 PostgreSQL cases skipped without a URL; final runs also include the previously skipped real-export integration test. The both-engine run has four deliberate engine-specific skips: cloud-only behavior on SQLite, two SQLite-backup cases on PostgreSQL, and the PostgreSQL-script case on SQLite. Browser skips remain the existing live-provider, optional disposable sharing/multi-board scenarios, mobile native drag, and duplicate mobile real persistence check.

The Windows environment initially blocked npm.ps1 and uv's cache, contained a Linux virtualenv and an inaccessible pytest temp directory, and inherited external Google settings incompatible with short test secrets. Used npm.cmd, an isolated ignored .venv-win, a workspace temp path and clean child-process settings. The first browser attempt had no running server; the successful baseline used only a disposable local database. Localhost's IPv6 Docker path stalled PostgreSQL setup; direct IPv4 loopback connected immediately and the complete PostgreSQL suite passed. No application fix was inferred from these setup failures.

Existing tests were preserved. Synthetic session fixtures now create server records. The aggregate-board test uses many individually valid fields so it still tests the 1 MB cap. OAuth payload assertions include the session ID and verify the hashed record; account-isolation testing uses independent browser sessions because same-browser account switching now revokes the previous session. A sharing test now waits for its inspection API call before resolving the mock, fixing an observed effect-timing race. TypeScript's new browser-test window properties are declared explicitly.

CI uses immutable commit references for verified current [checkout](https://github.com/actions/checkout/releases/tag/v7.0.1), [setup-node](https://github.com/actions/setup-node/releases/tag/v7.2.0), and [setup-uv](https://github.com/astral-sh/setup-uv/releases/tag/v10.4.2) releases. `.github/workflows/checks.yml` provisions disposable PostgreSQL, installs locked dependencies and uses a credential-free disposable browser server. Root/backend Vercel configs exclude `hardening-phase-*` from automatic Git deployments using [deploymentEnabled](https://vercel.com/docs/project-configuration/git-configuration).

The pre-existing docs/Plan.md edit is preserved in the working tree; only this phase's appended upgrade plan is included in the commit.

## Release gates and remaining work

1. Obtain explicit approval before any hosted migration or deployment; phase completion is not release approval.
2. Identify the environment, current release/schema, direct migration role and pooled runtime role. Back up and restore-rehearse privately. Audit limits again immediately before cutover, including preview when configured.
3. Rehearse migration 5 on the restored copy; verify counts, contents, revisions, identities, memberships and invitations. Stop traffic for the authorized migration and grant session/counter/compatibility access to the runtime role.
4. Deploy only an explicitly approved preview. Check CDN/API headers, request IDs/logging, health/503, real Google login, replay rejection after logout, sign out everywhere, rate limits/Retry-After, and manual use with AI unavailable. Verify trusted peer addressing and proxy behavior.
5. Obtain explicit promotion approval. Keep a tested schema-5 rollback target, the backup and a separate approved restore plan. Older cookie-only releases are unsuitable rollback targets.

Not performed: hosted migration/deployment, real Google multi-account acceptance, live AI calls, Docker image rebuild, physical mobile/Safari/Firefox checks or the Phase 7 accessibility audit. Existing optional sharing browser fixtures were updated for server sessions but their opt-in runs remain pending. PostgreSQL tests used only a disposable local container. Later phases retain the user's requirements; no optional features or persistent services were added.
