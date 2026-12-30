# Phase 6 design: dark workbench

Latest user-approved revision: [welcoming sign-in, warm colours and no horizontal board scrolling](PHASE6_HUMAN_REVISION.md). It supersedes the palette, sign-in and scrolling guidance below while preserving the board format and interaction contracts.

## Current direction (2026-12-30)

The user rejected the first light implementation as too basic and selected **Dark workbench: charcoal, clear type and coloured accents**. This selection supersedes the light direction below. Apply the same frontend-design skill, now grounding the identity in a working project board: a dark navigator, open lanes, slate cards with a distinct action tray, and colour that marks selected boards, workflow and actions. Retain all Phase 6 interaction contracts.

Core tokens: navigation `#141c27`, canvas `#1c232e`, card `#293343`, heading `#e8eef7`, secondary text `#bac7d9`, primary `#8751ac`. Blue links/focus use `#80c9f0`; yellow `#ecad0a` highlights actual completion. Navy remains the original brand reference; pale foreground replaces navy body text on dark surfaces. Source Sans 3 remains self-hosted: 14px body/controls, 16px card titles, 24-28px board title and 12px metadata.

Desktop is left aligned, with a 196px board navigator and a board toolbar above five open lanes. The main contrast is between the darker navigation, open canvas and raised-value slate cards, without shadows or gradients. Selected navigation has a purple edge; lane markers carry workflow colour and labels still identify every lane. The small completion bar derives from actual Done cards. No invented metrics or extra product features.

```text
+----------------+---------------------------------------------------------+
| Kanban         |                                Account / sign out       |
| Boards         | [Board v] [New] [Rename] [Share] [Settings]               |
| My board       | Release planning   [Search] [Assignee] [Undo/History]    |
| > Release plan | Backlog    To do      In progress   Review     Done      |
|                | [slate]    [slate]    [slate]       [slate]    [slate]   |
|                | [actions]  [actions]  [actions]     [actions]  [actions] |
+----------------+---------------------------------------------------------+
```

Mobile collapses navigation into a Boards disclosure; the existing board selector remains available. Management actions scroll inside their own row. Cards use one full-width lane with the existing column selector. The assistant remains a lower non-modal panel.

```text
+-----------------------------------+
| Kanban                  [Boards v] |
| Account                [Sign out] |
| [Board v] [New] [Rename] ...       |
| Release planning                 |
| [Search cards__________________] |
| [Assignee v] [Assistant]          |
| [Undo] [Redo] [History] [+ Add]    |
| [View column: Backlog v]         |
| [Slate card / action tray]       |
| [Slate card / action tray]       |
+-----------------------------------+
```

Screenshot critique checks hierarchy, actual contrast and mobile card visibility. Axe A/AA scans cover board, assistant and editor; browser tests retain mouse/touch/keyboard movement and draft protection. See [revision report](PHASE6_VISUAL_REVISION.md).

## Historical light proposal (superseded)

Status: approved by the user with "yes, also use a skill to make the UI non-AI engineered". Implementation is on `hardening-phase-6`, explicitly ahead of Phase 5. The design-only commit `15acaea` also passed [the complete pre-implementation CI baseline](https://github.com/belwalparth/kanban_app/actions/runs/52573945580): backend 452 passed/4 skipped, frontend 112 passed, 75 unique browser passes/7 remaining skips, lint/typecheck/audit/export passed. See [implementation report](HARDENING_PHASE6.md) for current verification and local release state.

Applied skill: Anthropic's [frontend-design SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), found with the installed find-skills workflow. The approved daily-work board is the main visual element; typography, useful grouping and explicit interactions provide its identity. The skill's generic hero/motion examples do not override this brief. Screenshot review removed excess header space and corrected the mobile filter width. No design generator or hosted design service is required.

## Direction

Make the board the main workspace. A compact header replaces the wordmark/banner/breadcrumb/large title/progress stack. Plain white cards sit in lightly separated columns with thin borders, small corner radii and no decorative shadows. Remove slogans, TASK badges, column numbers, heading dots, gradients, emoji/sparkles and empty-state filler. Empty columns say "No cards" and offer Add card. Sign-in is a simple account form without a promotional illustration.

Use navy #032147 for text, purple #753991 for primary actions and yellow #ecad0a only for highlights. Blue #209dd7 provides focus/accent; text links use an AA-compliant darker blue where required. Supporting text uses a darker neutral instead of #888888. Verify all actual text/control color combinations. Use one self-hosted Source Sans 3 family (regular/semibold WOFF2, retained OFL license), 14px body and controls, 16px card titles, 20px board title, 12px metadata. Source: [Adobe's official font repository](https://github.com/adobe-fonts/source-sans).

## Desktop wireframe

```text
+----------------------------------------------------------------------------+
| [Project board v] [Search cards____________] [Assignee v] [Members] [Account] |
| [Undo] [Redo] [History] [Settings]                  [Assistant] [+ Add card] |
+--------------+--------------+--------------+--------------+----------------+
| Backlog   4  | To do     3  | In progress 2| Review    1  | Done        8  |
| + Add card   | + Add card   | + Add card   | + Add card   | + Add card     |
| +----------+ | +----------+ | +----------+ |              |                |
| |Task title| | |Task title| | |Task title| |              |                |
| |Two lines | | |Short text| | |AB  CD    | |              |                |
| |AB     ...| | |CD     ...| | +----------+ |              |                |
| +----------+ | +----------+ | -- drop here |              |                |
|              |              |              |              |                |
+--------------+--------------+--------------+--------------+----------------+
```

The header occupies approximately 88-96px with two compact rows; cards begin immediately beneath. Wide screens show all five columns. Narrow desktop windows keep useful card widths with horizontal scrolling inside the board region. The page/header do not overflow. Search matches titles/details locally; assignee filters retain Assigned to me, each person and Unassigned. Filters never discard cards from save payloads. Board switcher includes create/rename; Account contains both sign-out actions.

```text
Assistant open on desktop
+-----------------------------------------------------+----------------------+
| Board toolbar                                       | Assistant    [Close] |
+----------+----------+----------+----------+----------+----------------------+
| Backlog  | To do    | In prog. | Review   | Done     | Conversation         |
| Cards remain visible and usable; board can scroll.   |                      |
|                                                     | [Message___________] |
|                                                     |               [Send] |
+-----------------------------------------------------+----------------------+
```

Assistant docks to the right at roughly 320-360px; no backdrop or focus trap. History can use the same panel slot, with the existing permission/error behavior. Changing the panel keeps assistant drafts and conversation. Card editing uses a plain labeled dialog with title, details, column and assignees; Save and Cancel stay clear. Closing a dirty draft asks "Discard unsaved changes?" with Keep editing and Discard.

## Mobile wireframe

```text
+-----------------------------------+
| [Project board v]       [Account] |
| [Search cards___________________] |
| [Assignee v] [History] [More]      |
| [Undo] [Redo]      [+ Add card]    |
+-----------------------------------+
| [To do (3) v] [Assistant]          |
| +-------------------------------+ |
| | Task title                    | |
| | Short details                | |
| | AB  CD               [More]  | |
| +-------------------------------+ |
| +-------------------------------+ |
| | Next task            [More]  | |
| +-------------------------------+ |
+-----------------------------------+
| Assistant                 [Close] | optional dock
| Reply                            |
| [Message________________] [Send]  |
+-----------------------------------+
```

Below roughly 700px show one selected column with its count, rather than squeezing five columns or wrapping long lanes down the page. All five remain available in the labeled column selector. More exposes Members/Settings and secondary actions. Touch targets are at least 44px. The assistant is a collapsible lower panel capped around 45% of the viewport, leaving board context visible; the virtual keyboard can scroll its input into view. It does not cover the page with a modal backdrop. At very small heights it can collapse to its header.

## Interaction and implementation

- Use dnd-kit with mouse/touch/keyboard sensors, explicit card handles and visible insertion lines. Space/Enter picks up/drops, arrows move, Escape cancels, live announcements report location. Verify the current React integration before adding pinned dependencies; [official docs](https://dndkit.com/) describe sensors and sortable primitives. Touch scrolling outside the handle stays native. In filtered views, resolve positions against the full canonical column order and preserve hidden cards' relative order.
- Every card has an accessible More menu: Edit, Move to, History, Delete. Move to offers a destination column and exact placement (top/bottom/before a named card) and is always available, including mobile/screen readers. Avoid destructive actions inside draggable handles.
- Optimistic create/edit/move/delete/assignment saves affect only the relevant card(s), with local pending state and rollback on failure. Merge canonical confirmations without erasing other pending actions. Capture expected versions before the edit. Protect uncertain responses from blind retry; preserve drafts and expose recovery. Undo/redo remain explicit grouped actions and wait for relevant pending work.
- Poll a lightweight authenticated board sequence about every five seconds only while visible, with one in-flight poll and error backoff. Fetch board content only when changed. Stop on logout/unmount and clear revoked access. Reconcile without resetting open drafts, filter/search, pending cards or assistant memory; stale drafts require explicit conflict resolution.
- Keep the assistant's existing server revision checks during this phase. Its complete-board adapter can conflict with an intervening manual save; display that safely and preserve the message. Typed assistant output/destructive previews remain Phase 5. Manual workflows must remain independent of AI availability.

## Verification and completion

After design approval, confirm gaps with regression checks, implement in reviewable commits and run the complete backend suite on SQLite/disposable PostgreSQL, frontend tests, Playwright, lint, typecheck, audit and build. Add coverage for exact position, same-column reordering, mouse/touch/keyboard and fallback movement, optimistic independent saves/rollback, filtered moves, visible-tab polling/drafts, assistant panel focus, unsaved draft warning and desktop/mobile accessibility. Test text contrast, keyboard focus, reduced motion and narrow viewports. Preserve all existing tests unless an intentional behavior change needs a documented assertion update.

Commit/push the completed phase and stop for approval. No new service or optional product feature; no remote migration or deployment. Phase 5 remains pending after this phase.
