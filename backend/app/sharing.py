"""Owner-managed, email-bound invitations. Raw tokens exist only at creation."""
import secrets
import time
import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import StringConstraints, field_validator, Field

from app.boards import BoardId, CurrentUser, DatabasePath, check_board_access
from app.database import begin_write, begin_read, connection, hash_login_value, is_postgres
from app.models import BoardSummary, StrictModel
from app.safety import consume_rate
from app.events import append_event, remove_allocations
from app.authorization import board_context, require_authorized
from typing import Literal

router = APIRouter(tags=["sharing"])
INVITATION_LIFETIME = 7 * 24 * 60 * 60


class InvitationEmail(StrictModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]
    role: Literal['member', 'viewer'] = 'member'

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value):
        local, separator, domain = value.rpartition("@")
        if not separator or not local or not domain or "@" in local or any(c.isspace() for c in value):
            raise ValueError("Enter an email address")
        return value.lower()


class InvitationToken(StrictModel):
    token: Annotated[str, StringConstraints(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$")]


def invitation_metadata(row):
    status = ("revoked" if row["revoked_at"] is not None else "accepted" if row["accepted_at"] is not None
              else "expired" if row["expires_at"] <= int(time.time()) else "pending")
    return {"id": row["id"], "email": row["email"], "expires_at": row["expires_at"], "status": status, 'role': row['role']}


@router.post("/boards/{board_id}/invitations", status_code=201)
def create_invitation(board_id: BoardId, data: InvitationEmail, user: CurrentUser, path: DatabasePath, request: Request):
    consume_rate(path, 'invitations', str(user.id))
    now = int(time.time())
    token = secrets.token_urlsafe(32)
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        existing = db.execute("""SELECT 1 FROM google_identities g JOIN boards b ON b.id = ?
            WHERE lower(trim(g.email)) = ? AND g.email_verified = 1 AND (g.user_id = b.user_id OR EXISTS
            (SELECT 1 FROM board_memberships m WHERE m.board_id = b.id AND m.user_id = g.user_id))""",
                              (board_id, data.email)).fetchone()
        pending = db.execute("""SELECT 1 FROM board_invitations WHERE board_id = ? AND email = ?
            AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > ?""", (board_id, data.email, now)).fetchone()
        if existing or pending:
            raise HTTPException(status_code=409, detail="This email already has access or a pending invitation")
        row = db.execute("""INSERT INTO board_invitations (board_id, email, token_hash, expires_at, role)
            VALUES (?, ?, ?, ?, ?) RETURNING *""", (board_id, data.email, hash_login_value(token), now + INVITATION_LIFETIME, data.role)).fetchone()
        append_event(db, board_id, user.id, 'create_invitation', None, {'invitation_id': row['id']}, uuid.uuid4().hex)
        db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
        db.commit()
    return {**invitation_metadata(row), "link": f"{request.app.state.auth_settings.base_url}/#invite={token}"}


@router.get("/boards/{board_id}/invitations")
def list_invitations(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    consume_rate(path, 'invitations', str(user.id))
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, owner=True, lock=False)
        return [invitation_metadata(row) for row in db.execute(
            "SELECT * FROM board_invitations WHERE board_id = ? ORDER BY id", (board_id,))]


@router.delete("/boards/{board_id}/invitations/{invitation_id}", status_code=204)
def revoke_invitation(board_id: BoardId, invitation_id: BoardId, user: CurrentUser, path: DatabasePath):
    consume_rate(path, 'invitations', str(user.id))
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        row = db.execute("UPDATE board_invitations SET revoked_at = ? WHERE id = ? AND board_id = ? AND revoked_at IS NULL RETURNING id",
                         (int(time.time()), invitation_id, board_id)).fetchone()
        if row:
            append_event(db, board_id, user.id, 'revoke_invitation', {'invitation_id': row['id'], 'revoked': False}, {'invitation_id': row['id'], 'revoked': True}, uuid.uuid4().hex)
            db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
        db.commit()
    return Response(status_code=204)


@router.get("/boards/{board_id}/members")
def list_members(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_read(db, path)
        check_board_access(db, path, board_id, user.id, owner=True, lock=False)
        rows = [dict(row) for row in db.execute("""SELECT m.user_id, m.joined_at, m.role, g.email, g.display_name
            FROM board_memberships m LEFT JOIN google_identities g ON g.user_id = m.user_id
            WHERE m.board_id = ? ORDER BY m.user_id""", (board_id,))]
        return rows


@router.delete("/boards/{board_id}/members/{member_id}", status_code=204)
def remove_member(board_id: BoardId, member_id: BoardId, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        if member_id == user.id:
            raise HTTPException(status_code=422, detail="The Owner cannot be removed; transfer ownership first")
        end_membership(db, board_id, member_id, user.id, 'remove_member')
        db.commit()
    return Response(status_code=204)


def end_membership(db, board_id, member_id, actor_id, operation):
    if db.execute('SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, member_id)).fetchone() is None:
        return
    group_id = uuid.uuid4().hex
    remove_allocations(db, board_id, member_id, actor_id, group_id)
    db.execute('DELETE FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, member_id))
    cancel_transfer(db, board_id, member_id, actor_id, group_id)
    append_event(db, board_id, actor_id, operation, {'user_id': member_id, 'member': True}, {'user_id': member_id, 'member': False}, group_id)
    db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))


class BoardConfirmation(StrictModel):
    revision: Annotated[int, Field(ge=0, le=2**63 - 1)]


class OwnershipTransfer(BoardConfirmation):
    user_id: Annotated[int, Field(gt=0, le=2**63 - 1)]


class BoardDeletion(BoardConfirmation):
    name: Annotated[str, StringConstraints(min_length=1, max_length=100)]


class MemberRole(StrictModel):
    role: Literal['member', 'viewer']


def cancel_transfer(db, board_id, member_id, actor_id, group_id):
    row = db.execute('SELECT pending_owner_id FROM boards WHERE id = ?', (board_id,)).fetchone()
    if row['pending_owner_id'] == member_id:
        db.execute('UPDATE boards SET pending_owner_id = NULL WHERE id = ?', (board_id,))
        append_event(db, board_id, actor_id, 'cancel_transfer', {'pending_owner_id': member_id}, {'pending_owner_id': None}, group_id)


@router.patch('/boards/{board_id}/members/{member_id}')
def change_member_role(board_id: BoardId, member_id: BoardId, data: MemberRole, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        member = db.execute('SELECT role FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, member_id)).fetchone()
        if member is None:
            raise HTTPException(422, 'Choose a current Member or Viewer')
        if member['role'] != data.role:
            group = uuid.uuid4().hex
            if data.role == 'viewer':
                remove_allocations(db, board_id, member_id, user.id, group)
                cancel_transfer(db, board_id, member_id, user.id, group)
            db.execute('UPDATE board_memberships SET role = ? WHERE board_id = ? AND user_id = ?', (data.role, board_id, member_id))
            append_event(db, board_id, user.id, 'change_role', {'user_id': member_id, 'role': member['role']}, {'user_id': member_id, 'role': data.role}, group)
            db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board_id,))
        db.commit()
    return {'user_id': member_id, 'role': data.role}


def confirm_revision(db, board_id, revision):
    current = db.execute('SELECT revision FROM boards WHERE id = ?', (board_id,)).fetchone()['revision']
    if current != revision:
        raise HTTPException(409, 'The board changed. Reload it and confirm again.')


@router.post('/boards/{board_id}/leave', status_code=204)
def leave_board(board_id: BoardId, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id)
        require_authorized(user.id, 'leave', board_context(db, board_id, user.id))
        end_membership(db, board_id, user.id, user.id, 'leave_board')
        db.commit()
    return Response(status_code=204)


@router.delete('/boards/{board_id}', status_code=204)
def delete_board(board_id: BoardId, data: BoardDeletion, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        confirm_revision(db, board_id, data.revision)
        if db.execute('SELECT name FROM boards WHERE id = ?', (board_id,)).fetchone()['name'] != data.name:
            raise HTTPException(422, 'Type the board name exactly to confirm deletion')
        db.execute('DELETE FROM boards WHERE id = ?', (board_id,))
        db.commit()
    return Response(status_code=204)


@router.post('/boards/{board_id}/transfer-ownership')
def transfer_ownership(board_id: BoardId, data: OwnershipTransfer, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        check_board_access(db, path, board_id, user.id, owner=True)
        confirm_revision(db, board_id, data.revision)
        if db.execute("SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ? AND role = 'member'", (board_id, data.user_id)).fetchone() is None:
            raise HTTPException(422, 'Choose a current member as the new owner')
        previous = db.execute('SELECT pending_owner_id FROM boards WHERE id = ?', (board_id,)).fetchone()['pending_owner_id']
        row = db.execute('UPDATE boards SET pending_owner_id = ?, revision = revision + 1 WHERE id = ? RETURNING revision', (data.user_id, board_id)).fetchone()
        append_event(db, board_id, user.id, 'request_transfer', {'pending_owner_id': previous}, {'pending_owner_id': data.user_id}, uuid.uuid4().hex)
        db.commit()
    return {'pending_owner_id': data.user_id, 'revision': row['revision']}


@router.post('/boards/{board_id}/transfer-ownership/accept', response_model=BoardSummary)
def accept_ownership(board_id: BoardId, data: BoardConfirmation, user: CurrentUser, path: DatabasePath):
    with connection(path) as db:
        begin_write(db, path)
        context = check_board_access(db, path, board_id, user.id)
        require_authorized(user.id, 'accept_transfer', context)
        confirm_revision(db, board_id, data.revision)
        now = int(time.time())
        old_owner = context['user_id']
        db.execute('INSERT INTO board_memberships (board_id,user_id,joined_at,role) VALUES (?,?,?,?)', (board_id, old_owner, now, 'member'))
        db.execute('DELETE FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, user.id))
        row = db.execute('UPDATE boards SET user_id = ?, pending_owner_id = NULL, revision = revision + 1 WHERE id = ? RETURNING id,name,revision', (user.id, board_id)).fetchone()
        db.execute('UPDATE board_invitations SET revoked_at = ? WHERE board_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', (now, board_id))
        append_event(db, board_id, user.id, 'transfer_ownership', {'owner_id': old_owner}, {'owner_id': user.id}, uuid.uuid4().hex)
        db.commit()
    return {**dict(row), 'role': 'owner'}


def validated_invitation(db, path, token, user, *, lock=True):
    # Find the board first, then lock it, then reload the token under that lock.
    invite = db.execute("SELECT board_id FROM board_invitations WHERE token_hash = ?", (hash_login_value(token),)).fetchone()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation unavailable")
    suffix = " FOR UPDATE" if lock and is_postgres(path) else ""
    board = db.execute("SELECT id, name, revision, user_id FROM boards WHERE id = ?" + suffix,
                       (invite["board_id"],)).fetchone()
    invite = db.execute("SELECT * FROM board_invitations WHERE token_hash = ?", (hash_login_value(token),)).fetchone()
    if board is None or invite is None or invite["revoked_at"] is not None or invite["expires_at"] <= int(time.time()):
        raise HTTPException(status_code=404, detail="Invitation unavailable")
    profile = db.execute("SELECT email, email_verified FROM google_identities WHERE user_id = ?", (user.id,)).fetchone()
    if not profile or not profile["email_verified"] or not profile["email"] or profile["email"].strip().lower() != invite["email"]:
        raise HTTPException(status_code=403, detail="Sign in with the invited verified Google email")
    if invite["accepted_at"] is not None:
        membership = db.execute("SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ?",
                                (board["id"], user.id)).fetchone()
        if invite["accepted_by"] != user.id or not membership:
            raise HTTPException(status_code=404, detail="Invitation unavailable")
    return invite, board


@router.post("/invitations/inspect")
def inspect_invitation(data: InvitationToken, user: CurrentUser, path: DatabasePath):
    consume_rate(path, 'invitations', str(user.id))
    with connection(path) as db:
        begin_read(db, path)
        invite, board = validated_invitation(db, path, data.token, user, lock=False)
        return {"board_id": board["id"], "name": board["name"], "status": invitation_metadata(invite)["status"]}


@router.post("/invitations/accept", response_model=BoardSummary)
def accept_invitation(data: InvitationToken, user: CurrentUser, path: DatabasePath):
    consume_rate(path, 'invitations', str(user.id))
    with connection(path) as db:
        begin_write(db, path)
        invite, board = validated_invitation(db, path, data.token, user)
        if board["user_id"] == user.id:
            raise HTTPException(status_code=409, detail="You already own this board")
        now = int(time.time())
        new_membership = db.execute('SELECT 1 FROM board_memberships WHERE board_id = ? AND user_id = ?', (board['id'], user.id)).fetchone() is None
        db.execute("""INSERT INTO board_memberships (board_id, user_id, joined_at, role) VALUES (?, ?, ?, ?)
            ON CONFLICT(board_id, user_id) DO NOTHING""", (board["id"], user.id, now, invite['role']))
        db.execute("UPDATE board_invitations SET accepted_by = ?, accepted_at = ? WHERE id = ? AND accepted_at IS NULL",
                   (user.id, now, invite["id"]))
        if new_membership:
            db.execute('UPDATE boards SET revision = revision + 1 WHERE id = ?', (board['id'],))
            append_event(db, board['id'], user.id, 'join_board', None, {'user_id': user.id}, uuid.uuid4().hex)
        revision = db.execute('SELECT revision FROM boards WHERE id = ?', (board['id'],)).fetchone()['revision']
        role = db.execute('SELECT role FROM board_memberships WHERE board_id = ? AND user_id = ?', (board['id'], user.id)).fetchone()['role']
        db.commit()
    return {"id": board["id"], "name": board["name"], "revision": revision, "role": role}
