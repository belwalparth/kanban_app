# Kanban App

Next.js static UI served by FastAPI, with SQLite locally and PostgreSQL (Neon) in the cloud. Supports Google sign-in, multiple boards, invited members, card editing/movement, column renaming, and an optional OpenRouter assistant.

Source is undergoing a seven-phase upgrade. Phase 1 adds schema 5, revocable sessions, sign out everywhere, database-backed rate limits, input/body limits, security headers, database health checks and CI. The last recorded production release uses schema 4; Phase 1 has not been deployed. See [phase report](docs/HARDENING_PHASE1.md) and [plan](docs/Plan.md).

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

Sessions expire after eight hours. Sign out revokes the current session; Sign out everywhere revokes all sessions for that user. Schema 5 rejects old cookie-only sessions, requiring a fresh sign-in. APIs return no-store responses, enforce Origin on writes, and return 429 with Retry-After when limited. `/api/health` checks storage and returns 503 when unavailable.

See [database and release operations](docs/DATABASE_OPERATIONS.md), [Vercel deployment](docs/VERCEL_DEPLOYMENT.md), [Google sign-in](docs/GOOGLE_SIGN_IN.md), and [production recovery](docs/PRODUCTION_OPERATIONS.md). Historical hosted acceptance is recorded in [Part 21](docs/PART21_VALIDATION.md).
