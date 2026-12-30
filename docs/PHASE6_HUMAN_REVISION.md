# Phase 6: welcoming sign-in and warmer colours

The user likes the board format and requested a less basic homepage and a less AI-oriented colour theme, explicitly asking for Anthropic's frontend-design skill. They clarified that homepage means the sign-in page. This supersedes the earlier plain sign-in and blue/purple palette directions; board layout and interaction contracts remain.

## Design pass

Apply [Anthropic's frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md): plan, critique, implement and inspect screenshots.

- Palette: charcoal `#262823`, moss `#34382f`, paper `#f0eee5`, supporting stone `#c7cbbc`, olive `#beca9c`, ochre `#dfbf78`. Use ochre for the sign-in illustration field and olive for primary workspace actions. Check contrast rather than relying on colour names.
- Type: retain self-hosted Source Sans 3 for controls and the workspace. Use the system Georgia serif for the large sign-in introduction only, to bring a less mechanical voice without adding a font dependency or network request.
- Layout: an ochre introduction with an illustrative arrangement of working notes beside a quiet, left-aligned sign-in area. Keep Google and explicitly configured demo authentication unchanged. On mobile put the compact introduction above the form.
- Subject: everyday project work, represented by notes at different stages. The composition is decorative, hidden from assistive technology, and never presented as a user's real board or activity.

```text
Desktop
+-----------------------------------+-----------------------------+
| Kanban                            |                             |
|                                   | Sign in to Kanban           |
| Big plans.                        | Your boards ...             |
| Small next steps.                 | [Continue with Google]      |
|                                   |                             |
|    [idea note]                    | Configured demo form only   |
|            [work in progress]     |                             |
|      [finished note]              |                             |
+-----------------------------------+-----------------------------+
```

Critique before building: avoid cream/terracotta styling, purple technology branding, a rounded feature-card grid, fake metrics and automatic animation. Put the personality into one task-note composition. Keep the sign-in action easy to find and the board as dense and practical as before. No new product features, authentication paths or schema changes.

## Validation

The user also requested removal of board horizontal scrolling. Five desktop columns now share the available width; on phones lanes stack vertically and the existing column selector jumps to a lane. All cards remain in the complete board and remain reachable by scrolling vertically. The assistant sits below the board when there is insufficient room to dock without narrowing the lanes, and docks at 1700px and above. Board management controls wrap. This supersedes the previous contained-horizontal-scroll behavior; card movement, including keyboard and Move to, is retained.

Desktop (1440px) and mobile (393px) screenshots of the actual Google-only local runtime were reviewed. The note composition is decorative and hidden from assistive technology; there are no new remote fonts, images, dependencies or animations. Existing self-hosted fonts retain their license. Automated sign-in checks include keyboard navigation, OAuth link, callback recovery, disabled demo credentials and axe A/AA scans.

New board checks exercise widths 320, 393, 700, 768, 1024, 1440 and 1920, including the assistant, lane bounds and column-region overflow. Mobile checks assert vertical lane ordering, that the assistant cannot cover the board, selector navigation and Move to. Existing mouse/touch/keyboard movement, independent saves, conflict recovery, polling, permissions and CSP tests remain.

The scrolling assertions intentionally change from permitting mobile horizontal scroll to rejecting it. The touch fixture now centers both source and target cards before collecting coordinates, and checks that both fit the viewport. Its earlier target was at the phone's bottom edge and triggered the drag library's normal vertical auto-scroll after lanes were stacked. Exact insertion and final card-order assertions remain. No assertion or timeout was weakened.

Intermediate verification exposed a broad selector matching both View column and Review column, corrected to the exact combobox role. Repeated browser runs against one disposable database eventually hit the existing sign-in limit (429); the complete final run uses a fresh disposable database without changing rate limits. Initial Windows backend invocations encountered temporary-directory permissions and inherited local Google settings; the final backend verification uses the isolated Linux test image and disposable PostgreSQL.

## Local runtime and rollback

Backend SQLite and disposable PostgreSQL 18: **454 passed, 4 expected skips**, using the Linux test image. Frontend Vitest: **122 passed** in 13 files. Lint, TypeScript and production export passed. Docker performed a clean `npm ci` and reported zero audit vulnerabilities. Regular desktop/mobile Playwright: **87 passed, 15 expected skips**. Separate real multi-user suites: **8 passed**. This gives **95 unique browser passes with seven remaining opt-in skips**. Automated axe A/AA checks passed for sign-in, board, assistant and editor; these complement the screenshot and keyboard review and do not certify every assistive technology.

The revised runtime is healthy at http://localhost:8000. A stopped-service private SQLite backup is `/data/human-ui-before-20261230.db`; the prior image is `kanban-before-human:31c75ea`. Exact SQL-dump comparison after replacement confirmed every row matches the backup. SQLite quick_check and foreign_key_check pass. Home and health return 200, strict CSP remains present, and Google-only sign-in remains configured. No reset or migration ran; schema stays 9. Real external Google consent and live AI calls were not repeated.

To roll back the UI, stop the local service, tag `kanban-before-human:31c75ea` as `kanban-app-app:latest`, then run `docker compose up --no-build --detach --wait`. Keep the current database; restoring the backup would be a separate recovery action and could discard later writes.

Pre-existing `docs/Plan.md` edits are preserved and excluded from this revision's commit. Remote releases remain unauthorized; Phase 5 remains pending.

## Homepage viewport follow-up

The user requested that the complete sign-in homepage fit a page without scrolling. The header now sizes with viewport height. Short desktop screens use a compact note composition; phones show a single decorative finished note, and short screens omit decorative notes. Demo forms replace the mobile introduction, with compact two-column fields in landscape. Controls keep their readable type and 44px targets. Short demo layouts omit secondary prose, while callback and submission errors remain available. There is no body overflow lock or clipping of the form, so unusual zoom/keyboard sizes can still scroll when needed for access. The board layout is unchanged.

Browser regressions check full-page height and the complete sign-in button at ten portrait/landscape sizes, including 320x568, 393x851, 1366x768 and 844x390. Demo-only and combined Google/demo configurations also include a callback error in the viewport checks. The user clarified that “sign in tab” meant a Chrome browser tab, so no extra homepage navigation link is added.

Follow-up checks: **18 sign-in browser cases passed** across desktop/mobile projects; lint, TypeScript, production export and runtime image build passed. No backend or board interaction code changed, so the immediately preceding full backend/board verification above remains the baseline. The local replacement retains `kanban-before-homepage-fit:55f63d5` and a private `/data/homepage-fit-before-20261230.db` backup; exact row comparison after startup passed. The app is healthy, and a separate private Chrome window was opened to show sign-in without ending the user's board session.

## Browser-tab icon

The user reported the favicon was still missing. Inspection confirmed no icon link in the served HTML and no conventional favicon asset. Added `frontend/app/icon.svg`, matching the gold three-lane header mark on charcoal. Next.js adds the icon metadata with a content-versioned URL so the asset does not reuse an old unversioned browser cache entry. The static production build includes `/icon.svg`. This is an asset-only change; authentication, board behavior and schema are unchanged.

Verification: local and Docker production builds passed. The running app declares the versioned icon, returns 200 with `image/svg+xml`, and an isolated Chrome image-load check passed with the expected charcoal/gold SVG. A stopped-service `/data/favicon-before-20261230.db` backup and `kanban-before-favicon:264f14a` rollback image were retained. Exact database-row comparison after replacement passed. No backend or interaction tests were repeated for this static asset addition.
