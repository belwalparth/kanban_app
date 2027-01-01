# Schema 10 deployment preparation

Prepared 2027-01-01 after the user requested deployment. Deployment is authorized; automatic approval review rejected remote migrations because the project instructions require separate explicit migration approval. Neither hosted database has been changed.

## Release candidate

- Source: `4464c2c5b5b8a4c0665db7ce13a506a58fa747c5` on `hardening-phase-7`.
- Project: `belwalparth/kanban-app`, `prj_9o3pXim8bhI6owLCZH7DXblcefGf`.
- Preview: `dpl_44FqnYoiAANn3YG8KFzZQ6zEzMcz`, <https://kanban-f1ai5xicb-belwalparth.vercel.app>.
- Preview build is Ready. Python 3.14, Node 24, Fluid compute, backend root and source access outside that root are confirmed. Compilation, TypeScript, static export and CSP finalization passed on Vercel.
- The deployed function has an effective 240-second timeout. Provider limits remain 150 seconds read and 180 seconds total.
- The upload was made from a clean archive of the commit: 162 files, with no local environment files, private backups or uncommitted edits.
- The preview is protected. Its health request fails startup with `RuntimeError: Run the database migration command before starting the app`. A successful build is not application acceptance.
- The stable preview alias has not been reassigned. Production remains on `dpl_7Fq4CatN4z6ag6ngi4uBervaTSQx`, serving <https://kanban-app-seven-nu.vercel.app>.

## Backup and local rehearsal

The hosted production database has schema versions 1-4, four accounts and nine boards. The existing isolated preview database is separate from production.

A full custom-format PostgreSQL backup is retained in Docker volume `kanban-schema10-release-private-20270101` at `/private/production-rehearsal-verified.dump`. Keep this private volume and Docker storage. It is not a deployment input. An initial failed zero-byte archive was retained separately and is not the recovery artifact.

Restored all Kanban `public` tables and sequence values into a separate local PostgreSQL 18 database and compared every restored row and sequence value with production. The shared hosted database also contains unrelated schemas and a vector extension; their metadata was excluded from the local app-only restore. The full backup retains those objects. Nothing in those unrelated hosted schemas was changed.

On the local restored copy, the input audit and schema 4-to-10 migration passed. Original account, identity, OAuth state, board and invitation values were preserved. All nine boards and 55 cards were normalized, and the schema-10 contract passed. The local rehearsal container is stopped; the user's local application remains healthy. Hosted databases remain unchanged.

## Approval needed to finish

Approve the data-preserving migrations separately from the already authorized deployment. No reset or content deletion is proposed. The sequence is:

1. Back up the isolated preview database, stop/drain its old writers, and run the input audit and migrations with its direct operator connection. Apply restricted runtime grants, preserving append-only history. Assign the stable preview alias to the matching build and verify health, authentication configuration, manual operations, permissions and history.
2. Review preview acceptance before production cutover. Take a fresh production backup immediately before migration, verify it, stop/drain old writers, and apply the same rehearsed audit and migrations. Preserve accounts and content; never run `reset-content`.
3. Deploy the matching code with production settings and domain assignment skipped. Verify the staged production build and effective timeout, then promote only the accepted build to the production domain. Verify health, sign-in configuration, static assets, persistence and permission behavior.

Operator commands, run from `backend/` with the appropriate direct migration URL supplied privately:

```sh
uv run --frozen python -m app.manage_db audit-limits
uv run --frozen python -m app.manage_db migrate
```

Keep direct URLs out of serving-function variables, shell arguments, logs and source. Use the pooled connection and a restricted role at runtime. Do not reuse an incompatible schema-4 application after the compatibility floor becomes 10. A rollback requires the matching old application and private pre-upgrade database backup; restoring it after new writes would lose those writes and requires a separate recovery decision.

## Acceptance limitations

The configured free model's multi-operation reliability gate and real two-account Google consent checks remain as documented in [the release handover](RELEASE_HANDOVER.md). Invalid assistant proposals are rejected without writes. The existing compatible ESLint 9 pin remains an acknowledged tooling limitation. These are not represented as passed checks.

See [Phase 7 verification](HARDENING_PHASE7.md) for the completed local automated checks and [database operations](DATABASE_OPERATIONS.md) for compatibility and recovery details.
