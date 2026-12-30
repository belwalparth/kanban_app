# Kanban App

Next.js static UI served by FastAPI, with SQLite locally and PostgreSQL (Neon) in the cloud. Supports Google sign-in, multiple boards, invited members, card assignments/filters, card editing/movement, column renaming, and an optional OpenRouter assistant.

Source is undergoing a seven-phase upgrade. Phase 6 provides a warm charcoal workbench, precise movement, independent saves and refresh that preserves drafts. Phase 5 adds typed assistant proposals with before/after review and explicit confirmation. History/undo, security, assignments and normalized storage remain on schema 9; Phase 7 release verification is pending. The last recorded production release uses schema 4; this upgrade has not been deployed remotely. See [assistant safety](docs/HARDENING_PHASE5.md), [visual revision](docs/PHASE6_HUMAN_REVISION.md) and [plan](docs/Plan.md).

## Run locally

Requires Docker Desktop. Local Compose enables demo credentials `user` / `password`; Google sign-in can be configured instead. Data stays in the Docker volume. Keep server credentials in ignored `.env` files.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/stop.ps1
```

```sh
sh scripts/start.sh
sh scripts/stop.sh
```

Open `http://localhost:8000`. Cloud deployments disable demo login. The assistant uses `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` (default `nvidia/nemotron-3.5-super-vl:free`); manual board use works without a key.

## Verify

Requires Node 24+, Python 3.14 and uv. From `frontend/`: `npm ci`, `npm run test:run`, `npm run lint`, `npm run typecheck`, `npm run build`. The build externalizes hydration scripts for the strict CSP.

From `backend/`: `uv sync --frozen`, then `uv run --frozen pytest -q`. Set `TEST_DATABASE_URL` only to a disposable PostgreSQL database: tests destroy its public schema. SQLite tests always run.

After building, run `uv run --project backend --frozen python backend/tests/e2e_server.py` from the root, then `npm run test:e2e -- --workers=2` from `frontend/`. The browser server clears external credentials and uses disposable SQLite storage. Install Playwright Chromium first with `npx playwright install chromium`; Windows can use `PLAYWRIGHT_CHANNEL=chrome`. Live AI and extra sharing/persistence browser checks are opt-in.

GitHub Actions runs these checks with disposable PostgreSQL 18. `hardening-phase-*` branches disable automatic Vercel deployment; every remote migration/deployment needs explicit approval.

## Operations

New boards start empty. Manual saves use `/api/boards/{id}/operations`; unrelated edits can both succeed and stale edits return current values with 409. Board JSON is retained as a frozen migration snapshot. Sessions expire after eight hours. Sign out revokes the current session; Sign out everywhere revokes all sessions for that user. Schema 5 rejects old cookie-only sessions, requiring a fresh sign-in. APIs return no-store responses, enforce Origin on writes, and return 429 with Retry-After when limited. `/api/health` checks storage and returns 503 when unavailable.

Assign current members in the card editor and filter cards by person, yourself or unassigned. Board settings lets members leave and owners transfer ownership or delete after confirmation. Removal/leave clears assignments and records audit events. Ownership transfer keeps the former owner as a member and revokes pending invitation links.

Search titles/details and move cards with the drag handle or Move to. Keyboard: Space picks up/drops, arrows move, Escape cancels. Desktop lanes fit the available width; mobile lanes stack vertically with a column selector. Changes save independently; failed drafts remain. Closing an unsaved draft asks before discarding. The assistant leaves the board visible. Visible tabs check for changes about every five seconds and keep drafts intact. Source Sans 3 is self-hosted with its license; the sign-in introduction uses a system serif.

Open Board history or a card's History to see changes and restore deleted cards. Undo/Redo apply to your card/column actions; one bulk or assistant request is one step. Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z leave native text editing alone. Conflicting changes are refused. Access/ownership changes remain audited and cannot grant permissions through undo. History starts when recording is introduced; earlier edits are not reconstructed.

The assistant proposes changes without saving. Review before/after values, then choose Apply changes, Revise request or Discard proposal. Manual edits remain available; any board change makes an older preview stale. Previews expire after ten minutes and clear on reload or sign out. An uncertain confirmation requires a board reload before trying a new request.

The requested account-preserving fresh start uses an explicit backed-up reset command; review [normalization and reset procedure](docs/HARDENING_PHASE2.md) before running it.

See [database and release operations](docs/DATABASE_OPERATIONS.md), [Vercel deployment](docs/VERCEL_DEPLOYMENT.md), [Google sign-in](docs/GOOGLE_SIGN_IN.md), and [production recovery](docs/PRODUCTION_OPERATIONS.md). Historical hosted acceptance is recorded in [Part 21](docs/PART21_VALIDATION.md).
