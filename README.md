# Kanban

A project management app for turning ideas into shared, visible work. Create boards, organize cards, collaborate with clear permissions, and follow the history of every change. An optional assistant helps prepare changes for review; everyday board work works independently of it.

## Why this project exists

Small teams need a shared view of what needs doing, who is involved, and what has changed. This project brings those essentials into a focused workspace with a simple workflow, explicit ownership, and recoverable changes.

The design favors direct interaction: readable cards, a warm charcoal workspace, keyboard and touch controls, and drafts that survive failed saves. Automation supports the people doing the work, with a review step before assistant changes are saved.

## What you can do

- **Organize projects:** create multiple named boards with five columns: Backlog, To do, In progress, Review, and Done. Column titles are editable; their identities and order are fixed.
- **Manage tasks:** create cards with titles and details, edit them, reorder them, move them between columns, and recover deleted cards.
- **Work together:** invite Members or Viewers, assign up to five people per card, and transfer board ownership through an acceptance step.
- **Find your work:** search card titles and details, or filter by assignee, yourself, or unassigned cards.
- **Stay in sync:** visible tabs check for updates while preserving local drafts. Independent saves let you continue working on other cards.
- **Understand changes:** inspect board or card history and undo or redo your own eligible changes.
- **Use the board your way:** drag cards with a handle, use keyboard movement, or choose a destination through the move control. Desktop columns fit the available width; mobile columns stack with navigation between them.
- **Ask for help:** use the optional OpenRouter assistant to answer board questions or propose changes with before-and-after values for review.

## Collaboration rules

Each board has one **Owner**. Invited collaborators are **Members** or read-only **Viewers**. A card's **creator** is the person who created it; an **assignee** is someone assigned to work on it. Creator and assignee rights apply only while that person is a current Member or Owner.

| Action | Owner | Member | Viewer |
| --- | --- | --- | --- |
| View cards, history, and collaborator names | Yes | Yes | Yes |
| Create cards | Any column | Backlog or To do | No |
| Edit title and details | Any card | Own or assigned cards | No |
| Move among Backlog, To do, In progress, and Review | Any card | Own or assigned cards | No |
| Move into or out of Done | Any card | Own cards only | No |
| Reorder within a column | Any card | Own or assigned cards | No |
| Delete a card | Any card | Own card in Backlog or To do, with no other assignee | No |
| Restore a deleted card | Any card | Own card that they deleted | No |
| Rename the board or columns | Yes | No | No |
| Manage invitations, roles, and people | Yes | No | No |
| See collaborator emails and invitations | Yes | No | No |
| Delete the board | Type its exact name to confirm | No | No |

### Assignments and ownership

- Only the Owner and current Members can be assigned. Viewers, outsiders, and pending invitees cannot.
- A card has at most five assignees. Assigning someone twice changes nothing. New cards start unassigned unless assignees are chosen, subject to the same assignment rules.
- The Owner can assign or unassign anyone eligible. Members can assign themselves only to an unassigned card, and can unassign themselves. They can assign or unassign other eligible people only on cards they created.
- Cards in Done retain their assignees; only the Owner can change those assignments.
- Removing someone, changing them to Viewer, or having them leave clears their assignments and records the changes. Their cards and history remain. Rejoining as a Member restores creator rights, but does not restore old assignments.
- Ownership transfers require acceptance by the nominated Member. The transfer is atomic; the former Owner becomes a Member. An Owner must transfer ownership before leaving. Members and Viewers can leave directly.
- Any signed-in user can create a board. Outsiders, including removed collaborators, cannot access it.

### History, undo, and assistant safeguards

History is append-only. Nobody can edit or separately delete it. Individual cards cannot be permanently erased; deleting a board removes its cards and history together.

Undo and redo affect only your own changes, require current permission for the reverse action, and cannot overwrite a later conflicting change. The Owner can also restore earlier card values from history.

The assistant acts with the requesting user's permissions. It proposes changes before saving; deletes and bulk changes require confirmation. Every operation in a batch is checked, and a forbidden operation rejects the entire batch. Permissions are checked again when confirming. Changed boards invalidate older previews, and previews expire after ten minutes.

The server enforces permissions using the signed-in session and current database state. Permission checks, writes, and history records happen in one transaction. Disabled controls explain the rules; the API enforces them even when called directly. See [permission details](docs/PERMISSIONS.md) and [assistant safety](docs/HARDENING_PHASE5.md).

## How it is built

| Layer | Technology |
| --- | --- |
| Interface | Next.js static export, React, TypeScript, plain CSS |
| API and static hosting | Python FastAPI |
| Local storage | SQLite in a persistent Docker volume |
| Hosted storage | PostgreSQL through a Neon pooled runtime connection |
| Authentication | Google OAuth and revocable server sessions |
| Optional assistant | OpenRouter, configured on the server |
| Verification | Vitest, Testing Library, Playwright, pytest, SQLite and PostgreSQL |

FastAPI serves both the exported interface and `/api/*` from the same origin. The runtime does not require a Node server. Secrets stay on the server, outside browser assets and logs.

```text
frontend/   Interface, client API helpers, component and browser tests
backend/    API, permissions, storage, migrations, assistant, Python tests
scripts/    Local start and stop commands
docs/       Design decisions, verification, database and release procedures
Dockerfile  Frontend build, test stages, and application runtime
```

## Run locally

Install Docker Desktop with Docker Compose, then run from the repository root:

```sh
docker compose up --build --detach --wait
```

Open [localhost:8000](http://localhost:8000). The default local demo login is `user` / `password` when demo mode is enabled. Cloud environments use Google sign-in and disable demo login.

The convenience scripts run the same local workflow:

```powershell
# Windows PowerShell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/stop.ps1
```

```sh
# macOS / Linux
sh scripts/start.sh
sh scripts/stop.sh
```

To stop directly, run `docker compose down`. Stopping preserves the database volume. Avoid `down --volumes` when you want to keep your data.

### Configuration

Put local settings in an ignored `.env` file at the repository root. Docker Compose passes the supported local settings to the backend. Keep credentials private.

| Setting | Purpose |
| --- | --- |
| `ALLOW_DEMO_LOGIN` | Enables local demo credentials; Compose defaults to `true`. Set to `false` when using Google only. |
| `APP_BASE_URL` | App origin; defaults locally to `http://localhost:8000`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth credentials. |
| `SESSION_SECRET` | Session signing secret; Google/cloud configurations require at least 32 characters. |
| `OPENROUTER_API_KEY` | Enables the optional assistant. Manual board use needs no key. |
| `OPENROUTER_MODEL` | Server-side model selection; default: `nvidia/nemotron-3.5-super-vl:free`. |

Hosted environments also use `APP_ENV` and `DATABASE_URL`. Use a pooled Neon connection for runtime traffic; reserve a direct `DATABASE_MIGRATION_URL` for approved migration commands. Local Compose sets `APP_ENV=local` and uses SQLite.

Google's callback is `/api/auth/google/callback`. Follow the [Google sign-in guide](docs/GOOGLE_SIGN_IN.md) for client setup and redirect URLs.

Invitations are links that the Owner copies and shares; the app does not send invitation emails. A `localhost` link works only on the same computer. Collaborators on other computers need a shared deployment URL.

Assistant requests allow up to 180 seconds overall, with a 150-second provider read timeout. Manual editing remains available while waiting. Provider availability and response quality depend on the configured model.

## Build and verify

For development outside Docker, use Node.js 24, Python 3.14, and uv. Run these commands from the repository root; PowerShell users can use `npm.cmd` if script execution policy blocks `npm`.

```sh
# Frontend dependencies, checks, and static export to frontend/out
npm --prefix frontend ci
npm --prefix frontend run test:run
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run build

# Backend dependencies and tests
uv sync --project backend --frozen
uv run --project backend --frozen pytest backend/tests -q
```

The frontend build includes the export finalization needed by the Content Security Policy. Use the package build command rather than invoking `next build` alone.

SQLite tests run by default. To include PostgreSQL coverage, set `TEST_DATABASE_URL` to a **disposable test database only**: its public schema is destroyed and recreated by the tests.

### Browser tests

Build the frontend first. Stop any application already using port 8000, then start the isolated browser fixture from the repository root:

```sh
uv run --project backend --frozen python backend/tests/e2e_server.py
```

In a second terminal:

```sh
cd frontend
npx playwright install chromium
npm run test:e2e -- --workers=2
```

The fixture clears external credentials and uses disposable SQLite storage. Real multi-user persistence and live-provider suites require explicit opt-in settings; see the [verification report](docs/HARDENING_PHASE7.md) for their commands and results.

### Docker build targets

```sh
# Build the application image
docker build --target runtime -t kanban:local .

# Build and run backend tests against the exported frontend
docker build --target test -t kanban:test .
docker run --rm kanban:test

# Verify the Vercel frontend build hook and backend suite
docker build --target vercel-test -t kanban:vercel-test .
docker run --rm kanban:vercel-test
```

## Deployment and maintenance

The hosted target is Vercel with PostgreSQL. Source currently requires database schema 10 and configures a 240-second function limit. Application code and database schema must be released together with a verified backup and recovery plan.

Production runs schema 10 at [kanban-app-seven-nu.vercel.app](https://kanban-app-seven-nu.vercel.app). The [release record](docs/SCHEMA10_RELEASE.md) documents the data-preserving upgrade, verification, recovery backups and remaining limitations. Future hosted migrations and deployments require explicit approval. Automatic Vercel deployment is disabled for `main` and `hardening-phase-*` branches; releases use explicit deployment commands.

- [Release handover](docs/RELEASE_HANDOVER.md): remaining acceptance gates, known limitations, rollout, and rollback.
- [Verification report](docs/HARDENING_PHASE7.md): actual test results, timeout changes, and code cleanup.
- [Database operations](docs/DATABASE_OPERATIONS.md): backups, migrations, and recovery procedures.
- [Vercel deployment](docs/VERCEL_DEPLOYMENT.md): hosting configuration and release instructions.
- [Production operations](docs/PRODUCTION_OPERATIONS.md): operational checks and recovery.
