# Project Management MVP plan

## Agreed decisions and scope

- Completed local MVP: one Docker container where FastAPI serves the statically exported Next.js UI and `/api/*`; SQLite lives in a persistent Docker volume. Use `uv` for Python dependencies. Retain this local development option.
- Google sign-in and Vercel release (requested 2026-11-18): Google authentication replaces the shared `user` / `password` login in production. Parts 11-15 implement and verify the original one-private-board-per-user release; password registration remains out of scope.
- Multiple boards (requested 2026-11-21): a signed-in user can create, name, rename, and switch between their own private boards. Parts 16-18 extend the original single-board design. Preserve each user's existing board and its contents. Each board retains five fixed, renameable columns, independent saved state and revisions, and AI assistance scoped to that board. New additional boards start with empty columns. Cross-board card moves and board deletion remain out of scope.
- Shared boards and invitations (requested 2026-11-21): Parts 19-21 let a board owner invite multiple Google users to collaborate on the same board. Boards stay private to their owner and accepted members. Use two roles: owner manages the board name, invitations, and membership; members edit cards, rename columns, and use AI on that board. Owners create email-bound invitation links and share them manually; automatic invitation email delivery, public boards, ownership transfer, and live cursor/presence features are outside the initial collaboration release.
- Deployment target: Vercel-hosted frontend and FastAPI API with same-origin `/api/*` routing, plus managed PostgreSQL for durable production storage. Vercel function storage cannot replace the local SQLite volume. Verify current Vercel Python/runtime, routing, and execution limits before choosing the exact project configuration in Part 11.
- Store each board as JSON inside SQLite, rather than in a JSON file.
- Preserve the existing five column IDs. Columns can be renamed, but not added, deleted, or reordered. Support card creation, title/details editing, deletion, and cross-column movement. Moves append to the destination; no card reordering feature is required.
- Use root `Agents.md` colors: yellow `#ecad0a`, blue `#209dd7`, purple `#753991`, navy `#032147`, and supporting gray `#888888`. This supersedes brown and cream.
- Any free OpenRouter model is permitted. Verify current chat and structured-output support before selecting one; the originally named Recraft model is not mandatory.
- Keep local secrets in the root `.env`, passed to the backend at runtime. Configure production secrets in Vercel environment settings. Never put `OPENROUTER_API_KEY`, Google client secrets, session secrets, or database credentials in browser code, generated assets, logs, or the image.
- Verify current supported library versions using official sources during implementation; update configuration and lockfiles together. No dependency versions or provider capabilities were verified during Part 1.
- Keep implementation simple. Diagnose failures with evidence before fixing them. Record actual validation results and any checks that could not be run.git

## Baseline at Part 1

The inspected frontend uses Next.js 14.2.15, React 18.3.1, TypeScript, and global CSS. `KanbanBoard.tsx` holds a demo board in React state, so reload resets it. `lib/board.ts` defines cards (`id`, `title`, `details`) and five seeded columns: Backlog, To do, In progress, Review, Done.

Existing interactions are card creation/deletion, column renaming, and native drag/drop between columns. Card editing, login, backend, Docker packaging, persistence, and chat are missing. Four Vitest helper tests exist; component and browser integration tests are absent. Next.js is not configured for static export. CSS currently loads Google Fonts externally.

## Part 1: Plan

- [x] Read root instructions and original plan; inspect frontend source, configuration, and tests.
- [x] Record the user's color, SQLite JSON, and free-model decisions.
- [x] Expand all parts into checklists with tests and success criteria.
- [x] Create `frontend/AGENTS.md` describing existing code and working conventions.
- [x] Obtain user approval of this plan before Part 2.

Validation: compare documentation against inspected code and agreed requirements; no application tests are required for documentation-only changes.

Success: both documents were reviewed and the user approved proceeding to Part 2 on 2026-11-16.

## Part 2: Scaffolding

- [x] Create `backend/` with a small FastAPI app, Python project metadata, and a `uv` lockfile.
- [x] Serve example HTML at `/` and JSON at `/api/health`; the example page calls the health endpoint.
- [x] Add Docker/Compose configuration for one app service and a persistent database volume.
- [x] Exclude `.env`, databases, caches, dependencies, and Git data from the image build context.
- [x] Add Windows PowerShell and macOS/Linux shell start/stop scripts in `scripts/`, following directory instructions. Use Compose and preserve data on stop.
- [x] Keep README setup/run/test instructions minimal; document environment settings without secrets.

Tests:

- [x] Backend tests verify HTML and health JSON responses.
- [x] Build/start the container and verify the page's same-origin API call succeeds.
- [x] Check script syntax and start/stop behavior on available platforms; record unavailable platform checks.
- [x] Confirm stop/start retains the mounted data directory.

Success: scripts start and stop the local container, HTML and API work, and stopping does not delete persistent data.

Completed 2026-11-16. See `docs/PART2_VALIDATION.md` for actual results and platform limitations. The original scaffold was subsequently replaced by the Part 3 board at http://localhost:8000.

## Part 3: Frontend integration and presentation

- [x] Review supported frontend/tooling versions and update dependencies/configuration for a reproducible static build.
- [x] Configure static export and a frontend Docker build stage. Serve exported assets through FastAPI while preserving API routing and correct missing-resource responses; no final Node runtime is needed.
- [x] Replace example HTML with the demo Kanban at `/`.
- [x] Refine layout, typography, narrow-screen behavior, and focus states using the root palette. Prefer local/system fonts if needed to avoid external font loading.
- [x] Add card title/details editing with explicit save/cancel. Preserve create/delete, column rename, counts, and cross-column drag/drop.

Tests:

- [x] Extend helper tests for editing, no-op/invalid moves, and preserving untouched data.
- [x] Add component tests for create/edit/cancel/delete, rename, counts, and movement.
- [x] Run frontend tests, TypeScript checking, configured lint, and production export; adjust lint tooling if required by the chosen Next.js version.
- [x] Test exported HTML/assets through FastAPI and Docker; browser-test core interactions and actual drag/drop.
- [x] Inspect wide/narrow layouts and keyboard access to forms.

Success: the container serves the interactive demo, including editing, with the agreed palette and passing checks. Persistence comes in Part 7.

Completed 2026-11-16. See `docs/PART3_VALIDATION.md` for results, test commands, and a manual checklist. User subsequently approved Part 4.

## Part 4: Dummy sign-in

- [x] Add backend login/logout/current-session endpoints; check fixed credentials on the server.
- [x] Use a simple server-validated session cookie with HttpOnly and SameSite settings suitable for local HTTP; configure signing through server environment settings.
- [x] Show login before the board; restore authenticated sessions on reload and clear private UI state on logout.
- [x] Provide a reusable authentication dependency for future board/chat APIs. Static UI assets remain public; apply the dependency to user data routes when introduced in Parts 6 and 9.

Tests:

- [x] Test valid/invalid credentials, missing/tampered session cookies, session lookup, and logout cookie clearing.
- [x] Component/browser tests cover errors, successful login, reload, and logout.
- [x] Verify session data requires authentication and the reusable dependency protects a test-only data route. Repeat data ownership checks when board/chat APIs are added.

Success: only the MVP credentials grant access, session restoration works, and logout returns the UI to login.

Completed 2026-11-16. See `docs/PART4_VALIDATION.md` for test results and manual checks. User subsequently approved Part 5.

## Part 5: Database modeling and approval

- [x] Write `docs/DATABASE.md` proposing users and boards tables, primary/foreign keys, ownership, and one-board-per-user uniqueness.
- [x] Define board JSON preserving stable column/card IDs, titles/details, column order, and card order. Keep ownership outside client-controlled JSON.
- [x] Define validation: fixed column IDs, unique card IDs, valid text fields, and valid move destinations.
- [x] Document first-run user/board seeding and SQLite path within the mounted volume.
- [x] Propose transactional updates and a simple board revision check to prevent stale manual/AI writes.
- [x] Include example JSON and explain initialization, persistence, and deletion behavior.
- [x] Obtain user approval before Part 6. These schema details remain proposals until approved.

Validation: walk through every card operation, column rename, a second hypothetical user, stale writes, and container restart against the design.

Success: the approved design stores board JSON in SQLite, supports future user ownership, and avoids unnecessary card/column tables.

Proposal prepared in `docs/DATABASE.md`, with the full seed example in `docs/board.example.json`. Reviewed against existing code and the documented scenarios. User approved proceeding to Part 6 on 2026-11-16. Part 5 changed documentation only.

## Part 6: Persistent backend API

- [x] Implement the approved schema and idempotent initialization/seeding when the database does not exist.
- [x] Resolve database user ownership from authenticated identity, never a client-supplied user ID.
- [x] Add authenticated board read/update endpoints using validated whole-board JSON updates to keep the API small.
- [x] Enforce column/card invariants, ownership, transactions, and revision conflict checks.
- [x] Return consistent validation/authentication/conflict errors without partial writes.

Tests:

- [x] Use temporary SQLite databases for fresh/repeated startup, seeding, round trips, and rejected-write rollback.
- [x] Persist every supported card operation and column rename through API tests.
- [x] Test invalid structures, changed fixed columns, duplicate IDs, missing authentication, and stale revisions.
- [x] Seed a second test user and verify read/write isolation.

Success: valid updates survive reopening SQLite; rejected requests preserve stored data and cannot affect another user's board.

Completed 2026-11-16. See `docs/PART6_VALIDATION.md`: 73 backend tests, 10 browser auth regression checks, and live API persistence through container stop/start passed. User subsequently approved Part 7.

## Part 7: Frontend and persistent backend

- [x] Replace demo initialization with authenticated API loading and canonical server board/revision state.
- [x] Persist create/edit/delete/move and column renames; commit renames rather than saving every keystroke.
- [x] Keep shared board state for later chat integration and serialize or disable overlapping saves.
- [x] Show loading/save errors, retain recoverable failed edits, and reload server state on revision conflicts.
- [x] Return to login and clear private board/chat state when authentication expires.

Tests:

- [x] Component/API tests cover load/save, failed saves, conflicts, and expired sessions.
- [x] Browser tests perform all board operations and reload to verify persistence.
- [x] Restart the container and log out/in; verify saved data remains.

Success: all board interactions persist through FastAPI/SQLite, and failed saves are not presented as successful.

Completed 2026-11-16. See `docs/PART7_VALIDATION.md`: 41 frontend tests, 73 backend tests, 30 browser checks (2 intentional skips), and browser-created card persistence through full container stop/start passed. User subsequently approved Part 8.

## Part 8: OpenRouter connectivity

- [x] Consult official documentation/model metadata for a currently available free chat model with Part 9 structured-output support.
- [x] Configure the backend model and runtime API key; document selected model and verification date.
- [x] Add a small backend OpenRouter client with timeouts and useful errors, without logging credentials.
- [x] Run an explicit live `2+2` check, separately from routine tests.

Tests:

- [x] Mock successful responses, missing credentials, timeouts, rate limits, and provider errors.
- [x] Verify a real call to the chosen free model answers `4`; record results without secrets.

Success: real backend connectivity works with a free model; ordinary tests need neither network nor API key. If no suitable free model is available, document the evidence and resolve the blocker before claiming completion.

Completed 2026-11-17 using `inclusionai/ling-3.2-flash:free`. Live arithmetic returned integer 4 in valid structured JSON. Final backend suite: 104 passed with mocked provider calls. See `docs/PART8_VALIDATION.md`. User subsequently approved Part 9; its fuller contract validation selected a different free model.

## Part 9: Structured AI board updates

- [x] Add an authenticated chat endpoint accepting a user message, conversation history, and board revision.
- [x] Load the canonical board from SQLite and send its JSON, message, and bounded history to OpenRouter.
- [x] Define structured output with assistant text and an optional complete updated board. Preserve fixed columns and unchanged IDs; support multiple create/edit/move actions per request.
- [x] Validate structured responses and proposed board state before writing. Commit valid changes atomically using the revision read before the AI call.
- [x] Reject stale/invalid updates without changing storage; return canonical saved board/revision for successful changes.
- [x] Accept bounded client-held history without storing it in database tables. Browser session history and logout clearing will be wired with the sidebar in Part 10.

Tests:

- [x] Mock answer-only replies and single/multiple create/edit/move actions, including combinations.
- [x] Test malformed output, duplicate IDs, changed columns, provider errors, unauthorized requests, and stale revisions after concurrent edits.
- [x] Verify rejected responses preserve the board and valid multi-card changes commit together.
- [x] Run a separate live structured-output smoke test for an answer and a board update.

Success: AI replies and validated multi-card changes work for the authenticated user's board without overwriting newer edits.

Completed 2026-11-17. Final backend suite: 147 passed with networking disabled. Live answer-only and combined create/edit/move checks passed using `nvidia/nemotron-3.5-super-vl:free` and a disposable synthetic database. See `docs/PART9_VALIDATION.md`. User subsequently approved Part 10.

## Part 10: Chat sidebar and final verification

- [x] Build a responsive sidebar with history, input, submit, pending, and error states using the agreed palette.
- [x] Connect authenticated chat and prevent duplicate pending submissions.
- [x] Apply returned canonical board/revision immediately to shared board state after AI changes.
- [x] Provide errors/conflict feedback and explicit retry, retaining drafts where useful; do not silently repeat writes.
- [x] Render assistant text safely, support labels/focus/keyboard access, and clear chat on logout.
- [x] Update minimal run/test documentation and record validation results and untested platforms in `docs/`.

Tests:

- [x] Component tests cover history/submission, pending state, errors/retry, answer-only replies, and board refresh.
- [x] Browser tests cover login, persistent manual edits, mocked AI multi-card changes, reload, and logout.
- [x] Run backend/frontend suites, type/lint checks, production build, and Docker smoke checks.
- [x] Perform a separate live end-to-end AI check and inspect desktop/narrow layouts and keyboard interactions.

Success: users manage a persistent board manually and through chat, see AI changes immediately, and retain board data across container restarts. Report actual check results and limitations.

Completed 2026-11-17. Backend: 147 passed with networking disabled. Frontend: 55 passed; lint, typecheck, and production export passed. Browser: 40 passed, 4 intentional skips; separate live AI browser check passed against a disposable container, including exact combined create/edit/move validation and persistence through its restart. See `docs/PART10_VALIDATION.md` for checks, isolation, and platform limits.

## Part 11: Google authentication and Vercel architecture

Parts 1-10 describe the completed local MVP. Parts 11-15 are planned work; the new production requirements supersede the earlier local-only and shared-login limitations.

- [x] Verify current official Vercel guidance for deploying the static Next.js frontend and Python FastAPI API, including project roots, build outputs, `/api/*` routing, supported Python versions, lifespan behavior, and function duration limits. Record the supported configuration before implementation.
- [x] Keep FastAPI responsible for authentication, board storage, and OpenRouter calls. Preserve same-origin browser API requests and keep frontend routing from swallowing API or OAuth callback routes.
- [x] Select managed PostgreSQL with serverless-compatible connections; document provider setup, connection limits, and separate development/preview/production databases. Retain SQLite for local Docker use without changing board JSON or revision behavior.
- [x] Select a maintained Python Google OpenID Connect integration using authorization code flow with state, nonce, and PKCE. Verify library and provider support using current official documentation.
- [x] Document Google OAuth consent-screen setup, required `openid email profile` scopes, test-user behavior, and exact callback paths for localhost and stable preview/production hostnames. Cloud hostnames remain explicit placeholders until account setup; test-user lists do not restrict basic identity scopes.
- [x] Document server-only settings: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, `APP_BASE_URL`, `DATABASE_URL`, and existing OpenRouter settings. Production requires configured secrets and HTTPS; no generated per-instance session secret or shared-password fallback.
- [x] Update `docs/DATABASE.md` with identity and PostgreSQL migration details before implementation. Keep historical validation documents unchanged.

Validation: review the proposed hosting configuration against official platform documentation and trace sign-in, callback, authenticated board/chat requests, and durable writes across function instances. Record verified capabilities and unresolved account/setup prerequisites in `docs/`.

Success: a documented, supported deployment architecture and Google callback configuration, with production storage and authentication requirements defined.

Completed 2026-11-18. See `docs/AUTH_DEPLOYMENT.md` for the selected single-project FastAPI/static-export Vercel architecture, Neon/Psycopg storage, Authlib Google flow, environment contract, and setup instructions. `docs/DATABASE.md` adds the planned identity/OAuth-state schema and migration behavior. See `docs/PART11_VALIDATION.md` for official sources, design walkthroughs, and checks still requiring implementation/account access. No runtime code or cloud resources changed.

## Part 12: Durable production storage and Google identities

- [x] Add the PostgreSQL connection path and explicit schema migration/setup command; do not run destructive migrations during function startup. Preserve SQLite support for local Docker development.
- [x] Add a unique Google identity keyed by validated issuer and subject (`iss`, `sub`) linked to the internal user ID. Store display name/email only as profile information; never match or merge accounts by email alone.
- [x] Create the user identity and its initial board transactionally on the first successful Google sign-in. Concurrent or repeated callbacks must not create duplicate identities/boards or reset saved data.
- [x] Resolve authenticated sessions through the internal user ID. Keep ownership outside client-controlled board JSON and apply it to board and chat operations.
- [x] Preserve atomic whole-board writes, validation, and conditional revision updates on both databases. Keep provider calls outside database transactions.
- [x] Define the existing demo board migration explicitly: back up SQLite, preserve JSON and revisions, and import into a deliberately selected Google account through an operator command if wanted. Never assign the shared demo board to the first public sign-in automatically.

Tests:

- [x] Run storage integration tests against SQLite and an isolated PostgreSQL database for initialization, rollback, uniqueness, ownership, and stale revisions.
- [x] Test repeated/concurrent first sign-ins, two Google identities, changed email for the same subject, and the same email on different subjects.
- [x] Verify reconnects, new app instances, PostgreSQL server restart, and migration/import against disposable databases.
- [ ] Verify hosted production data across Vercel function restarts and redeployment (requires Parts 14-15 hosting setup).

Success: each Google identity has exactly one isolated, durable board; saved data and conflict protection survive deployment lifecycle changes.

Implementation completed 2026-11-18. PostgreSQL and SQLite storage, versioned migrations, Google identity provisioning, internal-ID sessions, and an explicit backed-up demo-board import are implemented. See `docs/PART12_VALIDATION.md` and `docs/DATABASE_OPERATIONS.md`. Hosted lifecycle verification remains pending for Parts 14-15; Google OAuth endpoints and state storage remain Part 13.

## Part 13: Google sign-in and authenticated sessions

- [x] Add Google sign-in start/callback endpoints and replace the production login form with a clearly labeled Google sign-in action. Keep demo credentials available only through explicit local development configuration, disabled in production.
- [x] Validate OAuth state, nonce, PKCE, token signature, issuer, audience, and expiration using the selected library. Reject replayed/mismatched callbacks and restrict post-login redirects to approved application paths. Request no Google API scopes or offline refresh tokens beyond sign-in needs.
- [x] Establish an expiring app session after verified sign-in and clear the temporary OAuth state. Keep provider tokens out of browser storage and app session payloads.
- [x] Configure HttpOnly, Secure production cookies and SameSite behavior compatible with Google's callback. Protect cookie-authenticated mutation endpoints, including logout, against CSRF through an explicit origin/token strategy.
- [x] Keep session lookup and logout behavior, restore sessions on reload, and clear private board/chat state on logout or expiration. App logout clears the app session without signing the user out of Google.
- [x] Require authenticated ownership on every board/chat route. Preserve no-store responses for session and private data; static UI assets can remain public.
- [x] Handle cancelled consent, provider errors, expired sessions, and unavailable configuration with clear retry behavior and no credential/token logging.

Tests:

- [x] Mock Google authorization/token responses for success, cancellation, invalid/replayed state, nonce mismatch, bad/expired tokens, provider failure, and unsafe redirect attempts.
- [x] Verify cookie attributes, expiration, tampering rejection, logout, CSRF rejection, and disabled demo login in production configuration.
- [x] Verify two signed-in users cannot read, manually edit, or AI-edit each other's boards; unauthenticated board/chat calls return 401.
- [x] Component/browser tests cover sign-in navigation, callback errors, session restoration, logout, expiration, and private-state clearing. Routine checks use mocked identity flows.
- [x] Perform real Google sign-in separately with a test account after configuring Google client settings and a stable session secret. User completed consent; the local database confirms one verified Google identity with one valid, persistent private board.

Success: verified Google users can sign in, resume their own board, and sign out securely; production never grants access through the shared MVP password.

Additional UI request:

- [x] Replace the permanent AI sidebar with an on-demand modal that preserves drafts/history on close, supports Escape, and restores focus.
- [x] Fit all five columns in a desktop row; wrap columns on smaller screens without horizontal scrolling.
- [x] Verify popup lifecycle, pending requests, persistence, Google sign-in navigation/errors, account-state clearing, and desktop/mobile layout in component/browser tests.

Completed 2026-11-18. See `docs/PART13_VALIDATION.md` and `docs/GOOGLE_SIGN_IN.md`. Follow-up configuration enabled Google sign-in and disabled demo login; the user completed real Google consent, and the verified identity/private board were confirmed in the local database. Hosted deployment and the full two-account production smoke test remain Parts 14-15.

## Part 14: Vercel configuration and preview deployment

- [x] Add the verified Vercel build/entrypoint/routing configuration for frontend and FastAPI. Retain supported Python 3.14, Node 24, and locked uv dependency installation; exercise the deployment build hook locally.
- [x] Configure database connections and app initialization for short-lived/concurrent function instances. Cloud startup requires migrated PostgreSQL and explicit cloud settings; no production database file, identity, or session state depends on instance memory/filesystem.
- [x] Bound the complete OpenRouter network operation to 40 seconds inside a 60-second function. Keep 5-second database connection/statement limits, atomic writes, safe errors, and no silent retries. Bound request/board/error response sizes below platform limits.
- [x] Prepare ignored preview/production staging settings with separate session secrets, disabled demo login, and explicit empty account-specific values.
- [ ] Provision separate preview/production databases, cloud Google clients/callback registrations, stable HTTPS hostnames, and environment values after Vercel/Neon access is connected.
- [x] Document deployment procedure, schema migration, Google setup, environment settings, and rollback in `docs/VERCEL_DEPLOYMENT.md`; retain concise README guidance.
- [x] Run local backend/frontend checks and prepare reviewable deployment configuration.
- [ ] Deploy the configured preview and register its stable callback URL when account access/settings are available.

Tests:

- [x] Run backend/frontend suites, lint, TypeScript, production builds, and local Docker sign-in/board/chat regressions.
- [x] Verify sessions, secure cookie issuance, no-store responses, durable PostgreSQL writes, and new app instances using local HTTPS ASGI simulation and disposable storage.
- [x] Verify total provider timeouts and revision conflicts preserve saved data; perform a separate live free-model answer/update check on synthetic local data.
- [ ] Verify actual preview `/`, static assets, `/api/health`, auth/callback routes, and missing-resource behavior over hosted HTTPS.
- [ ] Verify cookie/session continuity, no caching of private responses, durable PostgreSQL writes, and deployment lifecycle on Vercel.
- [ ] Run a separate hosted preview AI smoke test and verify provider errors/timeouts and revision conflicts there.

Success: a working HTTPS preview supports Google authentication and persistent manual/AI board updates using external storage and server-only secrets.

Local implementation and validation prepared 2026-11-18. See `docs/PART14_VALIDATION.md` and `docs/VERCEL_DEPLOYMENT.md`. Actual cloud resource setup, preview deployment, and hosted acceptance checks remain pending because Vercel and Neon integrations are not connected. Local success is not a hosted deployment result.

## Part 15: Production release and verification

Production smoke verification completed 2026-11-21: migrated the selected Neon database and verified its schema; deployed Part 14 commit `7ef079b` to the existing `belwalparth/kanban-app` production project. Corrected Production `APP_BASE_URL` and Google callback settings. Public smoke checks passed before and after a production redeployment. The user exercised Google sign-in, saved manual/AI changes, two-account isolation, sessions/boards surviving redeployment, persistent deletion, and concurrent-edit conflicts. Authenticated results are user-reported; the agent did not collect credentials or independently compare private-board snapshots. See `docs/PART15_VALIDATION.md` for evidence and operational limitations, and `docs/PRODUCTION_OPERATIONS.md` for recovery. Backup rehearsal, independent runtime-role/consent-setting inspection, and separate preview resource setup/acceptance remain follow-ups.

- [x] Configure and verify the final Vercel production hostname, Google authorized callback, production database schema, and required runtime environment settings. Two real accounts can sign in; Google consent-screen audience/publishing settings have not been independently inspected.
- [x] Apply verified migrations and deploy the tested release without importing or modifying the local SQLite boards. No new schema migration or data import was needed for this verification redeploy; Neon backup/history configuration and a restore rehearsal remain documented operational follow-ups.
- [x] Complete real Google sign-in smoke tests with two accounts: create/edit/move cards, rename columns, use AI, reload, sign out/in, and verify account isolation. The user performed and confirmed these checks in a normal browser because Google rejected the automation browser.
- [x] Verify saved boards and existing sessions survive a production redeployment. User confirmed both accounts retained their saved state and sessions.
- [x] Verify persistent card deletion and hosted concurrent manual edits return conflicts without lost writes. User observed the expected stale-edit message, confirmed the winning card remained, and confirmed deletion persisted after refresh.
- [x] Exercise a manual save overlapping an in-flight AI response in production. User reported `conflict shown` in the overlapping-edit checklist; prior local tests cover winning-update preservation. No independent authenticated board snapshot comparison was performed in production.
- [x] Review bounded production runtime/request logs for credential/token exposure and document database backup/restore and app rollback steps, including schema compatibility. Samples showed no errors or obvious credential/OAuth query exposure; full platform redaction and backup rehearsal remain unverified.
- [x] Record deployed URL, actual check results, deployment/runtime limits, and remaining limitations in `docs/PART15_VALIDATION.md`.

Success: the production Vercel app supports Google sign-in and private persistent boards with working chat; deployment and data recovery procedures are documented and verified where access permits.

## Part 16: Multiple-board storage and API

- [x] Update `docs/DATABASE.md` and the API contract for multiple named boards per owner before implementation. Retain whole-board JSON and give each board its own revision.
- [x] Add a versioned migration for SQLite and PostgreSQL that removes the one-board-per-user constraint and adds board names. Preserve existing board IDs, card/column IDs, JSON, revisions, Google identities, and ownership; give existing boards a default name.
- [x] Keep first-sign-in provisioning idempotent: a new user receives one initial board; repeated or concurrent sign-ins never create duplicate initial boards or reset existing boards.
- [x] Add authenticated list, create, rename, read, and update operations with explicit board IDs. Validate board names and resolve ownership from the session on every operation, including AI requests; never accept an owner ID from the browser.
- [x] Create additional boards with the existing five column IDs and no cards. Return enough board metadata for the selector without loading every board's card JSON.
- [x] Adapt the operator-only demo import to require an explicit destination board owned by the selected verified identity, retaining backup and overwrite safeguards.
- [x] Document compatibility and release order: deploy matching frontend/backend together and do not roll back to code that assumes a single board once users have created additional boards.

Tests:

- [x] Migrate populated SQLite and disposable PostgreSQL databases; verify original contents and revisions are unchanged and repeated migrations preserve data.
- [x] Verify one user can create and independently edit several boards, with revision conflicts confined to the affected board.
- [x] Verify missing authentication, invalid names, and unknown/foreign board IDs cannot read or mutate another user's data, including through chat and import operations.
- [x] Verify repeated/concurrent first sign-ins create exactly one initial board and subsequent sign-ins preserve all boards.

Success: both storage engines support multiple private boards per user without losing existing data or weakening ownership and revision checks.

Completed locally 2026-11-21. Schema migration 3, metadata/board/AI endpoints, legacy initial-board compatibility, and explicitly targeted imports are implemented. Final backend suite: 276 passed, 3 expected skips across SQLite and isolated PostgreSQL; runtime image build and actual HTTP checks passed. The running local database and production remain on the prior release. See `docs/PART16_VALIDATION.md`; board-selector UI and hosted release remain Parts 17-18.

## Part 17: Board switching and board-scoped AI

- [x] Add a compact board selector with create and rename actions. Keep the AI assistant as an on-demand popup and preserve the five-column desktop layout.
- [x] Load only the selected board. Preserve the selected board in the URL so refresh/back/forward navigation restores it; validate access on the server and recover clearly when a board is unavailable.
- [x] On initial sign-in without a selected board, open the user's initial board. Creating a board selects it after successful creation, unless a later history navigation is queued; failed creation or rename retains the current board and shows a useful error.
- [x] Wait for pending saves or AI operations before switching boards, and prevent stale responses from replacing another board's state. Keep loading, save errors, and conflicts associated with the correct board.
- [x] Keep AI drafts/history separate for each board during the signed-in session, send only the selected board's context, and apply AI changes only to the explicitly requested board. Clear all private board/chat state on logout or session expiration.
- [x] Keep board creation and renaming as explicit UI actions; AI continues to manage cards within the selected board.

Tests:

- [x] Component and browser checks cover create, rename, switching, refresh/navigation restoration, failed requests, unavailable boards, and session expiration.
- [x] Create distinct cards and column names on two boards; switch repeatedly and confirm state and chat history remain isolated.
- [x] Exercise slow saves/AI responses and revision conflicts while attempting a board switch; verify no response updates the wrong board.
- [x] Verify keyboard/mobile board selection, popup focus behavior, and all five desktop columns remain usable.

Success: users can manage and switch their boards without losing changes or mixing board contents and AI context.

Completed locally 2026-11-21. Frontend tests: 78 passed; lint, type checking, static export, and runtime build passed. Browser verification covered 59 passing cases and five expected skips across regression/feature runs, including real API persistence on a disposable database. A pending-create/history race was reproduced and fixed. Review preview: localhost:8002 with synthetic demo data; the original local app and production remain unchanged. Live provider requests and hosted release are Part 18. See `docs/PART17_VALIDATION.md`.

## Part 18: Multiple-board deployment and acceptance

- [x] Back up the target database and rehearse migration and release compatibility against a disposable copy before applying the migration to hosted environments.
- [x] Deploy and verify in an isolated preview environment, then apply the reviewed migration and matching application release to production.
- [ ] With two real Google accounts, create at least two boards each and verify card/column operations, board names, AI edits, and cross-account isolation.
- [ ] Verify original boards survive migration and all boards persist across refresh, logout/login, function instances, and redeployment.
- [x] Run relevant backend/frontend suites, lint, type checks, builds, and browser checks; record actual hosted results and remaining limitations in `docs/`.
- [x] Update user/deployment documentation to explain board selection and the schema-compatible recovery procedure.

Success: the deployed app supports multiple durable private boards per user, with verified migration safety, ownership isolation, and board-scoped AI.

Released 2026-11-22 with acceptance still in progress. Backed up PostgreSQL 18, restored and rehearsed schema 3, and verified preservation before/after production migration. Preview uses a separate empty database, restricted login, and independent session secret. Preview hosted checks: 38 passed including live AI; user confirmed real Google sign-in. Fresh local checks: 277 backend tests, 78 frontend tests, and 59 browser cases passed, with expected skips. Production public checks: 18 passed after promotion. Two-account production acceptance and final redeployment persistence remain pending. See `docs/PART18_VALIDATION.md`.

## Part 19: Shared-board membership and invitation API

- [x] Extend the database/API design with board memberships and invitations, keeping each board's existing owner. Add versioned SQLite/PostgreSQL migrations that preserve boards, contents, revisions, and ownership; existing boards stay private.
- [x] Let only the owner create, list, and revoke invitations and remove members. Invitations identify a board and intended email address, expire after seven days, and use random single-use tokens stored as hashes. Return the shareable link only when created; keep tokens out of logs and analytics.
- [x] Require Google sign-in to accept an invitation. Match its intended email against the currently verified Google email claim, then attach membership to the authenticated internal user ID. Never merge user identities or grant access using an unverified profile email.
- [x] Accept invitations transactionally, enforcing one membership per board/user. Handle repeated acceptance, duplicate invites, expired/revoked tokens, wrong accounts, and multiple invitations without duplicate memberships or revealing private board contents.
- [x] Include owned and joined boards in the authenticated board list. Enforce owner/member permissions consistently for listing, reading, card/column updates, board renaming, AI, and membership operations; keep operator imports owner-targeted.
- [x] Recheck access at the write transaction, including after an external AI call. Removing a member must block subsequent reads/writes and prevent an already-running AI response from committing changes after removal.
- [x] Retain per-board revision checks for concurrent edits by different users. An outdated manual or AI update must return a conflict without overwriting another user's work.

Tests:

- [x] On both databases, verify migration preservation, owner permissions, multiple accepted members, duplicate/replayed acceptance, and membership uniqueness under concurrent acceptance.
- [x] Reject unauthenticated users, nonmembers, wrong-email/unverified-email acceptance, expired/revoked invitations, and member attempts to manage invitations or ownership.
- [x] Verify an invitation alone does not grant access before acceptance, and joining one board never exposes another board owned by the same user.
- [x] Remove a member during a pending manual/AI operation and prove the operation cannot commit afterward. Verify edits from two authorized members conflict safely.

Success: several explicitly invited users can access and edit the same board, with owner-controlled membership and consistent authorization on every path.

Completed locally 2026-11-22. Schema 4 and the sharing API are implemented; original boards stay private. Final checks: 321 backend tests passed with three expected skips, 78 frontend tests passed, lint/type checks and container/static build passed. Tests cover both SQLite and disposable PostgreSQL, including invitation replay/concurrency, verified Google claims, removal during pending manual/AI work, and shared revision conflicts. No hosted migration or deployment was performed. UI and hosted acceptance remain Parts 20-21; Part 18's outstanding acceptance is unchanged. See `docs/PART19_VALIDATION.md` and `docs/SHARING_API.md`.

## Part 20: Invitation UI and shared-board collaboration

- [x] Add an owner-only Share action with invite-by-email, copy-link, pending-invitation revocation, member listing, and member removal. Confirm removal before applying it; preserve the existing board layout and AI popup.
- [x] Provide an invitation landing flow that retains the pending invitation through Google sign-in, names the board only after validating access, and requires an explicit Accept action. Show clear messages for expired, revoked, already-used, or wrong-account invitations.
- [x] Show joined boards in the existing selector with an owner/shared indicator. Joining a board selects that board without creating another copy or changing ownership.
- [x] Show editing controls according to owner/member permissions, backed by server checks. Keep AI conversation history and drafts private to each user's session and selected board; only saved board changes are shared.
- [x] Load other members' saved changes on refresh and when returning focus to the board if no local edit/save is pending. Preserve pending drafts and offer a clear reload/retry path on revision conflicts. Start with request-based refresh rather than WebSockets.
- [x] When access is removed, clear the inaccessible board and its chat state on the next access check and return to an accessible board with a clear message. Do not silently resubmit failed edits.

Tests:

- [x] Browser/component checks cover owner invitation management, sign-in/acceptance, wrong-account recovery, switching owned/shared boards, and access removal.
- [x] Use separate user sessions to verify that accepted members see the same saved cards and columns, while their AI chat histories remain separate.
- [x] Exercise simultaneous manual/AI edits, focus refresh during an unsaved edit, and member removal during active use; verify no lost writes or private-state leakage.
- [x] Verify keyboard/mobile access to sharing controls and that the board's desktop columns and AI popup remain usable.

Success: an owner can invite several users, and each accepted member can find and work on the same board with clear permissions and conflict recovery.

Completed locally 2026-11-23. Owner sharing dialog, invitation sign-in/acceptance flow, role indicators, focus refresh, retained conflict drafts and access-removal cleanup are implemented. Checks: 88 frontend tests, 321 backend tests (three expected skips), and 62 desktop/mobile browser cases (six expected skips) passed; lint, type checking, static export and test-container build passed. Separate synthetic sessions exercised real API/SQLite invitation and collaboration operations; Google round-trip recovery and provider responses used mocks. Isolated review app: localhost:8003 with disposable data. Production is unchanged; real Google collaboration and hosted release remain Part 21. See `docs/PART20_VALIDATION.md`.

## Part 21: Shared-board deployment and acceptance

- [x] Back up the destination, rehearse migrations, and deploy matching frontend/backend changes to an isolated preview before production. Document schema-compatible recovery and invitation expiry/revocation behavior.
- [ ] Verify a real owner can invite at least two distinct Google users to one board, both can accept, and all three see the same persistent manual/AI changes after refresh and sign-out/in.
- [x] Verify a separate nonmember cannot access the shared board, members cannot manage access, and revoking an invitation/removing a member takes effect as designed.
- [x] Verify concurrent edits preserve the last committed board and return recoverable revision conflicts; repeat membership removal during an in-flight AI request against hosted infrastructure.
- [x] Verify owned/shared board lists, membership, invitation acceptance, and saved contents survive new function instances and redeployment; keep invite tokens and Google credentials out of recorded evidence.
- [x] Run relevant suites/build checks, document actual hosted acceptance results and refresh behavior, and update user instructions for inviting and joining.

Success: the deployed app supports multiple invited collaborators per board while preserving private boards, owner control, durable shared state, and safe concurrent edits.

Released 2026-11-23 with real-account acceptance pending. Backed up production, restored and rehearsed schema 4, and verified original identities and all six board fingerprints before promotion. Preview sharing, permissions, conflicts, live AI, member removal during a pending live AI request and redeployment persistence passed 93 HTTP checks using four explicitly synthetic identities. Fresh checks: 321 backend tests (three skips), 88 frontend tests, 62 browser cases (six skips), lint/type checks and hosted static builds passed. Production migration/grants and coordinated promotion completed; 30 public release checks passed. No synthetic identities or sessions were created in production. The user can arrange three Google users; their invitation/sign-in/refresh/logout acceptance and follow-up production redeployment check remain pending, alongside Part 18's real-account acceptance. See `docs/PART21_VALIDATION.md`.

## Hardening upgrade (2026-12-29)

The seven-phase user task supersedes the historical MVP limitations and incomplete checklist status above. Existing content and pre-existing edits are preserved as historical planning context.

1. Safety foundations: schema compatibility, migration parsing, input/rate/body limits, security headers, revocable sessions, dependency pins, CI and operational checks. Work on `hardening-phase-1`; see [phase report](HARDENING_PHASE1.md). Stop after verification and commit for user approval.
2. Normalize columns/cards with repeatable, verified expand/contract backfill and typed atomic operations. Preserve JSON. User must choose maintenance window or dual write before cutover.
3. Allocate cards to current board members; safe member names, filters and membership/ownership management.
4. Append-only history and conflict-safe per-user undo/redo.
5. Assistant typed operations with shared validation, previews and confirmation.
6. Calm, compact accessible UI; present desktop/mobile wireframes for approval before coding.
7. Full SQLite/PostgreSQL/browser/accessibility verification and release handover.

Run all checks after each phase and stop for approval. Commit and push each phase with automatic deployments disabled for the phase branches. No preview/production migration or deployment without explicit approval. Optional features remain excluded.

## Phase 2 execution (2026-12-29)

Phase 1 was approved with "next". The user chose to clear both local and production app data while preserving sign-in accounts. Build and review the reset command/release plan first; hosted deletion waits for that review, and remote migrations/deployments still require explicit approval. Use a brief write pause rather than dual writes. Keep the verified, repeatable backfill tool for tests and recovery; retain board_json.

Schema 6 expands normalized tables; 7 verifies/backfills, activates normalized writes, freezes JSON snapshots and raises compatibility to 7. Typed operations use initial batch entity versions; unrelated edits succeed and true conflicts return current values. New boards are empty. Sharing reads are read-only and requests reuse a pooled connection without holding a transaction during AI waits. The assistant's complete-board response adapter remains until Phase 5. Phase 3 UI/member lifecycle and Phase 4 history remain pending. See [Phase 2 report](HARDENING_PHASE2.md). Stop after verification, commit and push for approval.

## Phase 3 execution (2026-12-29)

The user confirmed real local Google sign-in, checked Phase 2 and approved proceeding with "okay, checked, proceed". Work on `hardening-phase-3`. Production reset, migrations and deployment still require their own explicit authorization.

Schema 8 completes card allocation with safe names and multiple assignees, member departure cleanup/audit, leave, confirmed deletion and ownership transfer. The existing assignment operation foundation is retained; the missing reads/UI/lifecycle were confirmed by regression tests first. Assignment filters never change the complete board used for writes. Member changes advance the board sequence. Departure audit events form the minimum foundation needed now; history UI and undo/redo remain Phase 4. Keep normalized data and frozen JSON, take a private local schema-7 backup, and preserve the user's newly created cards during local upgrade. See [Phase 3 report](HARDENING_PHASE3.md). Run all checks, commit/push and stop for approval before Phase 4.

## Phase 4 execution (2026-12-29)

Phase 3 was approved with "approved". Work on `hardening-phase-4`; stop after verification, commit and push for approval before Phase 5. The user paused the work, then explicitly resumed with "continue". Production reset, migrations and deployment still require separate explicit authorization.

Schema 9 protects append-only events and records grouped card/column changes, assistant source and safe access-management audit. Per-user undo/redo derives from events, uses the same atomic operation engine, refuses changed data and never reinstates removed assignees. History includes pagination, per-card views and deleted-card restoration. Shortcuts preserve native text undo; delete notices target the exact saved group. Preserve all current local rows with a new private backup before upgrading; do not repeat the Phase 2 reset. See [Phase 4 report](HARDENING_PHASE4.md). Assistant typed output/previews and the broader UI redesign remain Phases 5 and 6.

## Phase 6 design review (2026-12-29)

The user explicitly requested "do phase 6 first", superseding the original ordering. Phase 4 is complete at `6bd8465`; [all Phase 4 CI checks passed](https://github.com/belwalparth/kanban_app/actions/runs/52560592281): backend 452 passed/4 skipped, frontend 112 passed, regular browsers 67 passed/15 skipped plus 8 real multi-user cases, lint, typecheck, audit and export. This is the baseline before any Phase 6 implementation.

Work on `hardening-phase-6`. Present [design plan and desktop/mobile wireframes](PHASE6_DESIGN.md) before coding and await design approval. Current step changes documentation only; the running app stays on Phase 4. Implement Phase 6 after approval, run all checks, commit/push and stop again. Phase 5 assistant typed output, previews and prompt-injection protection are deferred, not complete. Production reset, migrations and deployment still require separate explicit authorization.

## Phase 6 execution (2026-12-29)

The user approved the wireframes and asked to use a design skill. Apply Anthropic's frontend-design skill within the approved daily-work board direction, discovered using find-skills. The full design-commit CI at `15acaea` passed before implementation; see [Phase 6 report](HARDENING_PHASE6.md) for baseline counts, confirmed regressions and results.

Implement readable self-hosted typography, compact plain controls/cards, search, safe member names, precise mouse/touch/keyboard movement and Move to fallback, independent optimistic saves with rollback, a non-modal assistant, dirty-draft warnings and visible-tab sequence polling that preserves drafts. Schema remains 9; no normalization reset, migration or remote deployment is needed or authorized. Preserve the current local data during the runtime upgrade. Run all checks, commit/push and STOP for approval. Phase 5 remains pending.

## Phase 6 visual revision (2026-12-30)

The first light implementation at `25a3808` passed all checks but the user rejected its visual direction as too basic. The user selected "Dark workbench: charcoal, clear type and coloured accents". Apply the frontend-design skill with the revised tokens and desktop/mobile wireframes in [the design document](PHASE6_DESIGN.md). Keep Phase 6 active on its current branch; preserve its completed interactions while giving navigation, lanes and cards a deliberate visual identity.

Use charcoal navigation, a slate canvas/card hierarchy, pale readable text, purple actions, blue links/focus and yellow highlights. The real board navigator must use existing access/draft/request guards. Keep schema 9 and all current local rows, with a private backup before the UI runtime replacement. Run all checks, record results in [the revision report](PHASE6_VISUAL_REVISION.md), commit/push and STOP for approval. Phase 5 and remote release remain pending.
