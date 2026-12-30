# Project Management App

Read `frontend/AGENTS.md`, `README.md`, and `docs/Plan.md` before changes. Planning and execution documents belong in `docs/`.

## Current architecture

- Next.js static export with React and TypeScript, served by Python FastAPI at `/`.
- SQLite locally in Docker; PostgreSQL (Neon pooled runtime connection) on Vercel. Use uv for Python.
- Google OAuth in cloud environments. Hardcoded `user` / `password` only in explicit local demo mode.
- Multiple named boards per user, five fixed column IDs with editable titles, and invited board members.
- Cards can be created, edited, deleted and moved. Optional OpenRouter assistant; keep manual use independent of AI availability.
- OpenRouter model is configured server-side with `OPENROUTER_MODEL`; current default is `nvidia/nemotron-3.5-super-vl:free`. Never expose keys in browser assets or logs.
- Phase 6 source retains schema 9: normalized operations, assignments, board lifecycle, append-only history and per-user grouped undo/redo, with a compact accessible UI, independent optimistic writes and visible-tab refresh. Frozen board_json snapshots remain. Phase 1 sessions/rate limits/security and bounded Google token clock tolerance remain. Phase 5 assistant safety is pending. Hosted release approval is still required; production's last recorded schema is 4.

## Approved upgrade process

The user's seven-phase hardening task supersedes the earlier single-board, local-only MVP limits. Phases 1-4 are complete. The user explicitly reordered the remaining work with "do phase 6 first" and approved the desktop/mobile design with "yes, also use a skill to make the UI non-AI engineered". Phase 6 implementation is authorized; apply the frontend-design skill within the approved brief in `docs/PHASE6_DESIGN.md`. Phase 5 assistant safety and Phase 7 verification remain pending. Commit each phase separately, run all checks and stop for approval after Phase 6. The account-preserving local fresh start is complete. Hosted resets wait for review of the command/release plan; remote migrations/deployments require separate explicit approval. Optional features require approval.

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
