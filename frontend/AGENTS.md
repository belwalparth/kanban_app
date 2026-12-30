# Frontend instructions

Read root `Agents.md`, `README.md` and `docs/Plan.md`. The user moved Phase 6 ahead of Phase 5 and approved `docs/PHASE6_DESIGN.md`, requesting a design skill. Apply Anthropic's frontend-design skill within that approved practical board brief; see `docs/HARDENING_PHASE6.md`. Stop after full verification, commit/push and wait for approval. Remote reset/migration/deployment remains separately authorized only.

## Architecture and visual rules

Latest user revision: preserve the board format, give the sign-in homepage more human character with Anthropic's frontend-design skill, replace the blue/purple theme with charcoal/olive/ochre, and remove horizontal scrolling. `docs/PHASE6_HUMAN_REVISION.md` supersedes the earlier palette, single-font sign-in, plain-form-only and horizontal-lane-scroll directions below. The sign-in introduction uses system Georgia; controls/workspace retain self-hosted Source Sans 3. Five desktop lanes share available width, mobile lanes stack vertically and the selector jumps to a lane. The assistant sits below the board below 1700px, then docks right. Management controls wrap. All interaction/security contracts remain.

Next.js static export, React/TypeScript and plain global CSS, served by FastAPI. No production Node server. Schema 9 supplies typed atomic operations, assignments, access control, append-only history and per-user undo. The assistant still uses its transitional complete-board adapter until Phase 5; preserve its server revision guard and safe failures.

Use pinned dependencies and npm ci. The user rejected the initial light implementation and selected a dark workbench. One self-hosted Source Sans 3 family (regular/semibold WOFF2, OFL license under public/fonts). Body/details/controls at least 14px, metadata at least 12px, card titles 16px and board headings 24-28px. Charcoal canvas/navigation, slate cards, pale text, purple primary actions, accessible blue links/focus, yellow highlights only. Verify actual contrast. Open lanes and darker card action trays establish hierarchy; no slogans, TASK badges, column numbers, heading dots, gradients, decorative shadows, emojis or sparkle icons. Tokens and current wireframes are in docs/PHASE6_DESIGN.md.

The workbench navigator lists real accessible boards and calls the existing guarded selection path. Keep its selected indicator and mobile disclosure accessible. Initialize responsive disclosure after hydration; server and first client render must agree. Do not bypass pending-write/draft locks or duplicate board state.

The board is the workspace. Keep header controls compact, five desktop lanes and mobile lanes with a selector and contained horizontal scrolling. Search and assignee filters only affect rendering. Keep the complete board when deriving operations. Touch controls at least 44px; native scrolling outside handles, reduced motion and visible focus.

## Components and contracts

- AuthGate checks configured Google/demo sign-in and revocable server sessions. Stale responses cannot restore logged-out state. Both sign-out actions clear all private board/chat state. SignIn is a plain account form; callback errors remain sanitized. Never expose secrets/provider tokens or use browser storage for sessions/boards/chat.
- KanbanBoard owns board summaries, URL selection, management, membership/ownership dialogs and per-board chat memory. Immediate lock refs queue browser navigation during requests/drafts/forms. It must not discard drafts or apply obsolete responses to another board. Access loss clears inaccessible data/memory and chooses an accessible board. Owner-only sharing remains private; members see safe people names in board data/header.
- BoardView owns filters, editor/move/history state, shortcuts and the optional assistant. Card/column pending keys disable only affected entities. Global history actions wait for pending writes. Keep original editor versions through polling; a 409 reload preserves the draft and allows an explicit retry against reviewed current values. A removed card cannot be recreated through a stale edit.
- use-board holds a confirmed snapshot plus ordered pending-operation overlays. Merge only nondecreasing canonical revisions; rollback only the failed layer. In-flight keys prevent duplicate card saves. Keep draft IDs stable for uncertain creation retries. Reapply remaining overlays when polling/other saves return. Do not add a second independent board state for the assistant.
- Poll /sequence about every five seconds only while visible and with one in-flight poll; back off after errors, fetch content only on revision change, and stop on unmount/logout. Focus can refresh immediately. Preserve card/column drafts, filters and pending overlays. Pause during active drags. Handle 401/404 before other state updates.
- BoardCard/BoardColumn use dnd-kit sortable/droppable handles. Update insertion position throughout pointer movement, preserve the last valid target when sorting shifts cards, and use full column order for filtered positions. boardKeyboardCoordinates makes horizontal arrows choose adjacent lanes regardless of differing heights; vertical sorting uses the library getter. Keyboard scrolling is immediate. MoveCard offers top/bottom/before-card placement as a complete fallback. Server IDs, versions and permissions remain authoritative.
- CardEditor is a native dialog. Dirty cancellation requires Keep editing/Discard changes; form controls are inert during confirmation. Save closes the editor optimistically and disables only that card, allowing another editor immediately. A failure restores its draft when possible or queues Reopen unsaved draft without overwriting another editor. Retain raw text, selections and IDs; guard late replies after unmount. Pending/recoverable drafts block board switching and warn on browser unload. Never let the completion of one save close another card's editor.
- ChatSidebar is a non-modal complementary panel, docked right on desktop/lower on mobile, with no backdrop/focus trap. Closing/reopening retains memory. Preserve the onSettled contract: persist reply/error/draft memory before releasing pending navigation. Manual work remains available during provider waits; a stale assistant result is refused by the server. No automatic provider retries. AI-disabled/manual workflows must work.
- HistoryPanel retains paginated board/card events, deleted restoration and current permissions. Undo/redo POST a specific incarnation group, never a blind "next" command. Keep exact-group delete notices. Shortcuts ignore inputs, textareas, selects and editable content; native text undo wins. Clear inaccessible history on first load and pagination failures.
- ColumnTitle retains drafts independently of canonical polling. Enter/blur saves; Escape cancels. Failed blur cannot retry until Enter or a changed draft. Never key it by revision.
- ShareDialog/InvitationLanding/BoardSettings retain explicit confirmation and focus recovery. Invitation tokens are single-display, never request URLs/logs; only a pending invite token can use tab session storage through Google navigation. Non-owners never see email-bearing management lists. Server access checks are authoritative.

## Validation

From frontend: npm ci, npm run test:run, npm run lint, npm run typecheck, npm run build, npm run test:e2e. Build must run scripts/finalize-export.mjs to externalize Next hydration scripts for script-src self. Never weaken CSP or add inline executable scripts. Backend tests must cover SQLite and a disposable PostgreSQL database.

Use disposable browser storage. Ordinary e2e fixtures mock board data/sequence/undo status; real persistence/history and multi-user suites use real APIs. browser_server.py is test-only and real suites require localhost:8003 plus explicit flags. Keep synthetic cookies in ignored files and never print them. Run browser suites sequentially because they share test-results unless separate output directories are configured.

Verify mouse, touch, keyboard and fallback movement, exact order, independent optimistic saves/rollback, polling with drafts, permissions/revocation, native text undo and mobile layout. Axe A/AA scans support screenshot/keyboard/contrast review; they are not a complete accessibility certification. Do not delete/weaken tests. Document intentional assertion changes for redesigned behavior. Historical milestones remain in docs/PART* and HARDENING_PHASE1-4.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
