# Production recovery

Current production: schema/floor **10**, deployment `dpl_EuFuvgRphxPn5MdaYHg4KxpJkKCL`, released with explicit approval on 2027-01-01. All four accounts, nine boards and 55 cards were preserved. See [the release record](SCHEMA10_RELEASE.md) for current private backups, verification, runtime permissions and recovery constraints. Old schema-4 artifacts are incompatible application-only rollback targets. Subsequent recovery actions still require explicit approval; the phase notes below are historical.

Phase 6 source retains schema 9 and the same data/history contract; its UI/sequence endpoint needs no new migration. Keep the prior image and a private local backup during runtime replacement. Production is unchanged; the pending hosted reset/migration/deployment plan still needs separate explicit approval. See [Phase 6 report](HARDENING_PHASE6.md).

Current Phase 4 source requires schema 9 and its history contract. Production is unchanged at the last recorded schema 4. Use a schema-9-compatible forward fix after activation, or a separately approved stop/restore with a matching image; JSON snapshots alone do not contain current normalized edits or history. See [Phase 4 operations](HARDENING_PHASE4.md).

Current Phase 3 source requires schema 8; production is still the last recorded schema-4 release. [Phase 3](HARDENING_PHASE3.md) extends the earlier release plan with allocation cleanup/audit. Schema-7 rollback is incompatible after this activation; preserve an exact private backup and matching image, and prefer a compatible forward fix. No hosted changes have been performed.

Phase 2 source requires schema 7 and is awaiting hosted release approval; the production records below describe the last hosted schema-4 release. Do not deploy/migrate remotely without explicit approval. Use the [expand/contract and rollback contract](DATABASE_OPERATIONS.md) for schema 7. See [Phase 2 reset/cutover](HARDENING_PHASE2.md). Pre-hardening binaries reject schema 5 and cannot honor session revocation; use a tested compatible release or forward fix. Health now checks the database and returns 503 on failure; retain request IDs from sanitized structured logs for diagnosis.

Production: `https://kanban-app-seven-nu.vercel.app`, Vercel project `belwalparth/kanban-app`. The separate `kanban_app` project is not this FastAPI deployment.

## Before a release

Record the production deployment ID, Git commit, schema versions, and database backup/restore point. Keep credentials and board contents out of release notes. Use a database-owner direct connection only in the private operator environment; serving functions use the pooled connection.

Before schema changes, take a provider snapshot or a custom-format `pg_dump` backup stored privately outside the repository. Use a compatible PostgreSQL client version. Verify the backup by restoring to a separate empty database, running `check_schema`, and comparing user/board counts and board revisions. Never point the integration test suite at a backup containing wanted data: its fixture drops the public schema. No production restore or backup rehearsal was performed during Part 15.

## Application rollback

Current production is schema 4, released 2026-11-23 as `dpl_99j8if5yUUGH9st4UaMF6BhvKEaF`, source `71fb8a3d9e016abb93ffddf6de8c550f8ddfa7d8`. All schema-3 releases below are now incompatible rollback targets. Use a tested schema-4 release or a forward fix; a database restore requires a separate deliberate recovery plan. Reassigning an older app alone repeats the session outage. See [Part 21 validation](PART21_VALIDATION.md).

The pre-schema-4 backups are `/private/part21-before-schema4.dump` and the fresh cutover archive `/private/part21-cutover.dump` in Docker volume `kanban-part21-private-backups`. The first archive was restored into an isolated empty database, migrated to schema 4 and checked against private record fingerprints. These backups predate sharing writes and cannot merge subsequent changes. Preserve the volume and Docker storage.

Known working production deployment before the Part 15 persistence redeploy: `dpl_HefJe5wV7vE5iygSfDmNG3dgDnpC`, commit `7ef079b43651c54045158798312b3b42f0b2d6cf`, schema versions 1 and 2.

Production was upgraded to schema 3 on 2026-11-22. The first verified schema-3 release is `dpl_4RrVRh8fnfard7GGMeKfwaNNJbXw`, commit `df4d9415942b0b3da375f9a79d724ce062b08940`. The Part 15 deployment IDs are incompatible rollback targets. Choose a schema-3-compatible release or follow a deliberate database restore plan; see [database operations](DATABASE_OPERATIONS.md).

The pre-upgrade custom-format PostgreSQL 18 backup is `/private/before-schema3-verified.dump` in Docker volume `kanban-part18-private-backups`. Its restore was rehearsed in an isolated database, then schema 3 was applied to the copy and all original data fingerprints verified. Preserve the volume and Docker storage; deleting either destroys this local recovery artifact. The archive predates new multi-board writes and does not merge later changes. See [Part 18 validation](PART18_VALIDATION.md).

1. Inspect the current project and intended prior deployment. Confirm account `belwalparth`, project `kanban-app`, schema 4 compatibility, database, `APP_BASE_URL`, and signing secret. Historical schema-3 deployments listed above are not eligible application recovery targets.
2. In the project dashboard, choose Instant Rollback and review the eligible prior deployment. Hobby supports the immediately previous production deployment. Rollback restores that deployment's original environment values; current project settings do not repair an older deployment's configuration.
3. After rollback, verify `/api/health`, Google sign-in, private board loading, and saved data. Rollback changes the application release, not database contents.
4. Verify deployment auto-assignment before the next release. Use an explicit production promotion when restoring normal release routing.

Earlier deployments before `dpl_HefJe5wV7vE5iygSfDmNG3dgDnpC` had invalid startup configuration and are not verified recovery targets. Confirm the eligible predecessor again after every release. No rollback was executed during verification.

Source: [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback).

## Database recovery

For data loss, stop writes and preserve the current state before choosing a restore point. First rehearse recovery in an isolated database and verify schema, board revisions, identities, and application access there.

In Neon, inspect the production branch's Backup & Restore history window. Point-in-time restore requires an eligible root branch and a timestamp still within its retained history. Restoring overwrites all databases on the branch and discards subsequent changes; it does not merge individual boards. Review the affected branch and time before approving a production restore. A restore temporarily interrupts connections. Verify login and board contents after recovery and record which later changes were lost.

If the required history is unavailable, restore the private dump into an isolated database with the operator's PostgreSQL tools, verify it, and plan the connection cutover. Runtime role grants must be restored or reapplied. Never substitute the local SQLite database or a preview database for production without a deliberate migration.

Neon history duration and provider snapshots remain unverified. Part 18 verified a custom-format dump restore into isolated PostgreSQL and a migration rehearsal; no production restore was performed. Preview and production are separate databases in the same Neon branch, so a provider branch-level restore affects both.

Source: [Neon instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore).

## Logs and credentials

Keep protocol/request-body debugging disabled. Review production errors using a window within the plan's available log retention. Inspect only sanitized summaries; do not copy OAuth codes/state, cookies, database URLs, or API keys into reports. Application log filtering does not establish that every platform trace or export redacts query parameters.

Keep `SESSION_SECRET` stable across ordinary deployments. A deliberate rotation invalidates existing sessions. Rotate database/API credentials through their providers, update the production Secret, and redeploy; never record the replacement value in documentation.
