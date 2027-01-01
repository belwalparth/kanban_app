# Project Management App

Read `frontend/AGENTS.md`, `README.md`, and `docs/Plan.md` before changes. Planning and execution documents belong in `docs/`.

## Current architecture

- Next.js static export with React and TypeScript, served by Python FastAPI at `/`.
- SQLite locally in Docker; PostgreSQL (Neon pooled runtime connection) on Vercel. Use uv for Python.
- Google OAuth in cloud environments. Hardcoded `user` / `password` only in explicit local demo mode.
- Multiple named boards per user, five fixed column IDs with editable titles, and invited board members.
- Cards can be created, edited, deleted and moved. Optional OpenRouter assistant; keep manual use independent of AI availability.
- OpenRouter model is configured server-side with `OPENROUTER_MODEL`; current default is `nvidia/nemotron-3.5-super-vl:free`. Never expose keys in browser assets or logs.
- Source, production and preview use schema/floor 10: centralized Owner/Member/Viewer permissions cover operations, undo/history, lifecycle and assistant confirmation. Creator rights, five-assignee limits, assignment cleanup and accepted ownership transfers follow `docs/PERMISSIONS.md`. The approved workbench, frozen board_json, immutable history, revocable sessions and bounded assistant proposals remain. The approved 2027-01-01 hosted release preserved accounts and content; see `docs/SCHEMA10_RELEASE.md`. Future hosted changes require explicit approval.

## Approved upgrade process

Phase 7 verification, the longer API window and the requested code cleanup are complete on `hardening-phase-7`. The user subsequently approved deployment and the data-preserving preview/production migrations; that release is complete and recorded in `docs/SCHEMA10_RELEASE.md`. Preserve the approved layout, permission rules and current data. Commit/push with automatic deployment disabled. Assistant timeouts are 150 seconds read / 180 seconds total with a verified 240-second hosted function cap. The earlier account-preserving fresh start must not be repeated. Future remote resets, migrations, deployments and recovery actions require separate explicit approval. Optional features require approval.

Never migrate or deploy preview or production without explicit approval. Use only disposable databases for destructive test fixtures. Exclude `hardening-phase-*` branches from automatic Vercel deployment before pushing. Preserve existing uncommitted work. Never print or commit secrets.

## Standards

1. Keep the implementation simple. No unnecessary abstraction, services or speculative features.
2. Diagnose failures with evidence before fixing the cause. Do not delete or weaken tests to get a green run.
3. Use supported libraries and idiomatic APIs. Pin frontend direct dependencies to the versions in the lockfile; upgrade deliberately.
4. Keep SQLite and PostgreSQL working. Use expand/contract migrations and document compatibility and rollback.
5. Keep README concise. No emojis.

## Palette

- Current direction: the user likes the board format, requested a more human sign-in homepage using Anthropic's frontend-design skill, and asked to remove horizontal board scrolling. Follow `docs/PHASE6_HUMAN_REVISION.md`: warm charcoal, olive actions, ochre sign-in introduction and pale readable text. Five desktop lanes fit available width; mobile lanes stack vertically with selector navigation. This supersedes the earlier blue/purple theme and horizontal-scrolling rules below.
- Navy `#032147`: original brand reference. On charcoal use pale `#e8eef7` text/headings and `#bac7d9` supporting text for contrast.
- Blue `#209dd7`: links and focus (adjust text presentation for AA contrast).
- Purple `#753991`: brand; brighter `#8751ac` primary actions on dark surfaces.
- Yellow `#ecad0a`: highlights only.
- Gray `#888888`: legacy supporting color; do not use for small text on white because it fails AA contrast.

Local start/stop scripts are in `scripts/`. Current UI verification and release instructions are in `docs/HARDENING_PHASE6.md` and `docs/DATABASE_OPERATIONS.md`.
