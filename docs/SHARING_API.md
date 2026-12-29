# Shared-board API

## Phase 6 refresh (schema 9 unchanged)

`GET /api/boards/{id}/sequence` returns only `{revision}` to a current owner/member in a read transaction; outsiders receive 404. It is authenticated and no-store. Visible tabs poll about every five seconds with error backoff and fetch board content only when changed. Drafts and pending operation overlays survive refresh; 401/404 clear inaccessible private state. No new database table or grant is needed. See [Phase 6 verification](HARDENING_PHASE6.md).

## Phase 4 history (schema 9)

| Endpoint | Current-member permission/result |
| --- | --- |
| `GET /api/boards/{id}/history?before=<seq>&limit=20&card_id=<optional>` | Newest-first events, safe actor names, before/after and next cursor. Max 50; no invitation emails/tokens. |
| `GET /api/boards/{id}/undo-state` | Only the requesting user's undo/redo steps; current incarnation group IDs. |
| `POST /api/boards/{id}/undo` or `/redo`, `{group_id}` | Same user, fresh incarnation, current permissions and unchanged affected data; appends inverse events atomically. Stale/changed data returns 409 with a clear reason. |
| `GET /api/boards/{id}/deleted-cards` | Deleted-card titles/versions; tuple cursor `before_time` and `before_id`, max 50. |

Restoration uses the existing typed restore_card operation with the listed version. It appends to the saved column by default and never reinstates a removed assignee. Undo uses saved neighbor anchors to restore placement while preserving unrelated cards. Card/column operations (including assignments) are undoable; board/access changes are audited without undoable privilege grants. All endpoints retain session, Origin/write checks and 404 for outsiders/removed members. `change_group_id` identifies the latest canonical board event group; undo availability is separately scoped to the requesting actor.

## Phase 3 additions (schema 8)

GET board and successful operation responses include card `assignee_ids` and `people: [{user_id,name,role}]` for the owner and current members. Names never fall back to emails; email-like or missing display names use a generic member label. The existing `/members` and invitation management lists remain owner-only because they contain emails.

Any current member can submit assign/unassign operations with the initial card version. A target must currently own/belong to the same board when assigning. Removal/leave removes the user's live and deleted-card assignments, bumps affected versions and appends grouped cleanup/membership audit events in one transaction. New membership and departure also advance the board sequence. Repeated owner removal is idempotent.

| Endpoint | Result |
| --- | --- |
| `POST /api/boards/{id}/leave` | Member only; 204, clears assignments/access. Owner must transfer first. |
| `DELETE /api/boards/{id}` with `{revision}` | Owner only, fresh confirmation; 204 cascades board content/shares/history. |
| `POST /api/boards/{id}/transfer-ownership` with `{user_id,revision}` | Owner only; target is a current member; old owner becomes member; pending invites revoked; returns old owner's new member metadata. |

Every action retains Origin/session checks. Outsiders get 404; members attempting owner actions get 403; stale delete/transfer confirmations return 409 before any mutation. Assignment with a removed target returns 422. Full history/undo UI follows in Phase 4.

Phase 2 changes: use GET `/api/boards/{id}` and POST `/api/boards/{id}/operations` for board data. Whole-board PUT and the duplicate `/api/board` and `/api/chat` aliases are removed; assistant requests remain `/api/boards/{id}/chat`. Owners/members share the operation engine and per-entity version checks. Member/invitation listing and inspection use read-only data transactions without board-row write locks; abuse counters remain a separate short transaction. Each request reuses one connection and closes transactions before provider waits.

The invitation/owner permissions and routes documented below remain; the historical whole-document route entry is superseded. Source requires schema 7 and hosted release approval is pending.

Local implementation contract; Part 20 adds the UI and Part 21 is the hosted release. See [user instructions](GOOGLE_SIGN_IN.md#sharing-boards-part-20-local-implementation).

Schema 4 adds `board_memberships` (board/user composite primary key, joined timestamp) and `board_invitations` (generated ID, board, normalized email, unique SHA-256 token hash, seven-day expiry, revoked timestamp, accepted user/timestamp). Foreign keys cascade with board/user deletion. The owner remains `boards.user_id`; owners are not duplicated as members. Migration preserves all existing board data and creates no memberships. Google identities gain `email_verified`, default false; existing accounts must sign in again before accepting invitations. Only a validated Google ID token can update this flag. Email is compared case-insensitively after trimming; no dot/plus/alias rewriting or identity merging.

| Endpoint under `/api` | Permission and result |
| --- | --- |
| `GET /boards` | Owned and joined metadata with `role: owner/member`; initial-board compatibility routes still select an owned board. |
| `GET/PUT /boards/{id}`, `POST /boards/{id}/chat` | Owner or accepted member; revision checks apply to everyone. |
| `PATCH /boards/{id}` | Owner only; shares the board revision. |
| `POST /boards/{id}/invitations` | Owner; `{email}`; 201 metadata plus one-time `link`. Duplicate active email invite or existing collaborator returns 409. |
| `GET /boards/{id}/invitations` | Owner; metadata/status only, never token/hash/link. |
| `DELETE /boards/{id}/invitations/{invite_id}` | Owner; 204; idempotent revocation. |
| `GET /boards/{id}/members` | Owner; accepted member IDs and Google display profile only. |
| `DELETE /boards/{id}/members/{user_id}` | Owner; 204; idempotent removal; owner removal rejected. |
| `POST /invitations/inspect` | Signed-in, verified intended Google email; `{token}`; validated board name/status, without granting access. |
| `POST /invitations/accept` | Same checks; transactional single-use acceptance, returns board metadata; retry by the same accepted user succeeds only while membership exists. |

Invitation links use `APP_BASE_URL/#invite=<token>` so tokens stay out of HTTP request URLs, access logs and referrers. The UI consumes the fragment, retains the pending token in tab session storage for Google sign-in, and sends it only in JSON bodies; do not add analytics for fragments/bodies. Acceptance/dismissal clears the stored token. No unauthenticated invitation lookup or automatic email. All API responses are no-store and writes retain same-origin enforcement. Unknown/nonmember boards return 404; members attempting owner actions get 403. Invalid, expired, revoked or consumed invitations use generic errors and disclose no board data; wrong/unverified accounts receive 403 without consuming the invitation.

Revoking an invitation prevents acceptance/retry; it does not remove an existing membership. Remove that member separately to revoke board access. A successful acceptance retry requires the same verified email, the same internal user, an unexpired/unrevoked invitation, and a current membership.

All access-changing operations and board writes lock the same board row in PostgreSQL before checking membership; SQLite uses `BEGIN IMMEDIATE`. This orders removal and writes: a removal committed first prevents a waiting write from saving. AI calls hold no transaction; commit rechecks access, including answer-only replies. Revision checks continue to reject stale collaborators with 409. A new invitation is required to rejoin after removal; an old consumed token cannot restore access. Operators may import only into boards owned by the explicitly selected identity.

References: [Google ID token claims](https://developers.google.com/identity/openid-connect/openid-connect), [PostgreSQL row locking](https://www.postgresql.org/docs/18/explicit-locking.html). No dependencies are added or upgraded.
