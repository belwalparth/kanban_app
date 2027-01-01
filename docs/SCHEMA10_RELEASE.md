# Schema 10 production release

Released on 2027-01-01 after the user approved deployment and the data-preserving preview and production migrations. Both hosted environments now use schema/floor 10. No content reset was performed.

## Released build

| Item | Verified value |
| --- | --- |
| Source | `4464c2c5b5b8a4c0665db7ce13a506a58fa747c5`, `hardening-phase-7` |
| Vercel project | `belwalparth/kanban-app`, `prj_9o3pXim8bhI6owLCZH7DXblcefGf` |
| Production | <https://kanban-app-seven-nu.vercel.app> |
| Production deployment | `dpl_EuFuvgRphxPn5MdaYHg4KxpJkKCL` |
| Production artifact | `https://kanban-f0inahtef-belwalparth.vercel.app` |
| Accepted preview | `dpl_5xugfccoCbnSdqg6NUSBrKZ7cao8` |
| Stable preview | `https://kanban-app-git-part18-preview-belwalparth.vercel.app` |
| Effective function timeout | 240 seconds |
| Assistant provider limits | 150 seconds read, 180 seconds overall, ten seconds connect |

The production build was staged with production settings and domain assignment skipped, then promoted without rebuilding after migration and verification. Python 3.14, Node 24, FastAPI, Fluid compute, backend root, static export and CSP finalization were verified. The clean source upload contained 162 files and excluded local secrets, backups and uncommitted edits.

The user subsequently requested that the completed commits be published on GitHub's `main` branch. The full release history was fast-forwarded onto `main`. Automatic Git deployment is disabled for `main` and `hardening-phase-*` in both Vercel configuration files, so publishing commits does not replace the accepted production build. Future releases use explicit deployment commands after approval.

## Preservation and database access

Production's original four accounts, nine boards and 55 cards were preserved. All six original application data tables were compared using their original columns; every card's title, details, column and position matched its retained JSON snapshot. Original sequence values were preserved, and schema/floor 10 passed verification. Creator and membership backfills follow [the permission specification](PERMISSIONS.md).

Preview's original seven accounts, 13 boards and 52 cards were also preserved. Four synthetic preview accounts and their disposable test board were created for acceptance checks, then removed. No synthetic production users or boards were created.

Each environment now uses a separate restricted database runtime role through the Neon pooled endpoint. Schema checks, reads and normal application writes work. Runtime roles cannot directly UPDATE or DELETE `board_events` and do not inherit the board table owner's role. Whole-board deletion and its history cascade passed the hosted preview checks. Schema-owner direct connections remain private operator inputs; no `DATABASE_MIGRATION_URL` was uploaded.

Production's Google credentials and session signing secret were retained. Preview received independent fresh sessions for its synthetic acceptance checks. Existing legacy cookie-only sessions require a new sign-in under the schema-10 application.

## Cutover and verification

A temporary project-scoped firewall rule blocked production API mutations and Google sign-in writes while allowing pages and read-only API requests. Old requests were drained before the fresh backup. The write pause ran from **09:48:47 to 09:54:49 UTC**, about six minutes. The temporary rule was removed after promotion; the original managed firewall settings remain and there are no pending firewall changes. The project itself was not paused.

| Check | Result |
| --- | --- |
| Fresh preview and production backups restored locally | Passed |
| Upgrade rehearsed on restored app data before each hosted migration | Passed |
| Original production records, card values and sequences | Preserved |
| Hosted preview HTTP acceptance | **51 passed** |
| Public production smoke checks | **33 passed** |
| Promoted production domain/deployment and effective timeout | Verified |
| Local wanted application and data | Unchanged; container healthy |

Hosted preview checks covered signed sessions, invitations, Member/Viewer access, management privacy, assignments, Done restrictions, mixed-batch rollback, demotion cleanup, removal, undo/redo, deletion/restoration, history and exact-name board deletion with history cleanup.

Public production checks covered health, homepage, exported JS/CSS, the updated charcoal/ochre favicon, both self-hosted fonts, strict CSP, missing routes/assets, uncached private APIs, unauthenticated access rejection, Origin checks, disabled demo credentials and Google authorization start. The Google redirect has the exact production callback, identity-only scopes and a Secure/HttpOnly/SameSite=Lax browser binding cookie. Real Google consent and two-account interactive acceptance were not completed by these checks.

The earlier local automated results remain in [Phase 7 verification](HARDENING_PHASE7.md): 510 backend passes on SQLite/PostgreSQL, 139 frontend passes and 110 unique passing browser cases. Application code was unchanged during release preparation.

## Recovery artifacts

Private Docker volume: `kanban-schema10-release-private-20270101`.

- `/private/production-cutover-schema4.dump`: fresh production backup taken under the write guard immediately before migration.
- `/private/preview-cutover-schema4.dump`: preview backup before its migration.
- `/private/production-rehearsal-verified.dump`: earlier verified production rehearsal backup.

Keep the volume and Docker storage. These custom-format archives are not source or deployment inputs. All Kanban `public` tables and sequences were restored into separate local PostgreSQL 18 databases and verified before rehearsal migrations. Unrelated hosted schemas and vector-extension metadata were excluded from the local app-only restores; the full backups retain them. No unrelated hosted schema was changed. The local rehearsal container is stopped.

The prior production deployment is `dpl_7Fq4CatN4z6ag6ngi4uBervaTSQx`. It is schema-4 code and cannot be used as an application-only rollback. Recovery requires a reviewed matching database backup and application artifact, with traffic controlled and subsequent writes accounted for. A full backup also contains unrelated schemas in the shared hosted database; review restore scope before any recovery operation. No production database restore was performed.

## Remaining limitations

The configured free model's multi-operation reliability limitation remains: invalid proposals are rejected without writes, but real-model acceptance is not claimed. Real two-account Google consent remains a manual acceptance step. The compatible ESLint 9 pin remains an acknowledged tooling limitation. These limits were documented before release approval; see [the release handover](RELEASE_HANDOVER.md).

Future hosted migrations, resets, deployments and recovery actions require their own explicit authorization. The earlier proposed hosted content reset was not run. Existing uncommitted `docs/Plan.md` edits were preserved.
