# Project Management App

Read `frontend/AGENTS.md`, `README.md`, and `docs/Plan.md` before changes. Planning and execution documents belong in `docs/`.

## Current architecture

- Next.js static export with React and TypeScript, served by Python FastAPI at `/`.
- SQLite locally in Docker; PostgreSQL (Neon pooled runtime connection) on Vercel. Use uv for Python.
- Google OAuth in cloud environments. Hardcoded `user` / `password` only in explicit local demo mode.
- Multiple named boards per user, five fixed column IDs with editable titles, and invited board members.
- Cards can be created, edited, deleted and moved. Optional OpenRouter assistant; keep manual use independent of AI availability.
- OpenRouter model is configured server-side with `OPENROUTER_MODEL`; current default is `nvidia/nemotron-3.5-super-vl:free`. Never expose keys in browser assets or logs.
- Phase 4 source uses schema 9: normalized operations, assignments, board lifecycle, append-only history and per-user grouped undo/redo. Frozen board_json snapshots remain. Phase 1 sessions/rate limits/security and bounded Google token clock tolerance remain. Hosted release approval is still required; production's last recorded schema is 4.

## Approved upgrade process

The user's seven-phase hardening task supersedes the earlier single-board, local-only MVP limits. Phases 1-4 are complete. The user explicitly reordered the remaining work with "do phase 6 first": prepare the Phase 6 design review, then implement the approved UI design, followed by Phase 5 assistant safety and Phase 7 verification. See `docs/PHASE6_DESIGN.md`. Present desktop/mobile wireframes before coding and wait for design approval. Commit each phase separately, run all checks and stop for approval after each phase. The account-preserving local fresh start is complete. Hosted resets wait for review of the command/release plan; remote migrations/deployments require separate explicit approval. Optional features require approval.

Never migrate or deploy preview or production without explicit approval. Use only disposable databases for destructive test fixtures. Exclude `hardening-phase-*` branches from automatic Vercel deployment before pushing. Preserve existing uncommitted work. Never print or commit secrets.

## Standards

1. Keep the implementation simple. No unnecessary abstraction, services or speculative features.
2. Diagnose failures with evidence before fixing the cause. Do not delete or weaken tests to get a green run.
3. Use supported libraries and idiomatic APIs. Pin frontend direct dependencies to the versions in the lockfile; upgrade deliberately.
4. Keep SQLite and PostgreSQL working. Use expand/contract migrations and document compatibility and rollback.
5. Keep README concise. No emojis.

## Palette

- Navy `#032147`: text and headings.
- Blue `#209dd7`: links and focus (adjust text presentation for AA contrast).
- Purple `#753991`: primary actions.
- Yellow `#ecad0a`: highlights only.
- Gray `#888888`: legacy supporting color; do not use for small text on white because it fails AA contrast.

Local start/stop scripts are in `scripts/`. Current safety controls and release instructions are in `docs/HARDENING_PHASE4.md` and `docs/DATABASE_OPERATIONS.md`.
