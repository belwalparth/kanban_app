from typing import Annotated
import time
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app.database import (find_user, get_database_path, user_display_name, connection,
                          begin_write, hash_login_value)
from app.models import User
from app.safety import limit_login

router = APIRouter(prefix="/auth", tags=["auth"])
SESSION_COOKIE = "kanban_session"
SESSION_MAX_AGE = 8 * 60 * 60


class Credentials(BaseModel):
    username: str
    password: str


def require_user(request: Request) -> User:
    user_id = request.session.get("user_id")
    expires_at = request.session.get("expires_at")
    if type(user_id) is not int or type(expires_at) is not int or expires_at <= time.time():
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = request.session.get('session_id')
    if not isinstance(token, str) or len(token) != 43:
        raise HTTPException(status_code=401, detail="Not authenticated")
    with connection(get_database_path(request)) as db:
        row = db.execute('''SELECT u.id, u.username FROM user_sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ? AND s.user_id = ? AND s.expires_at > ?''',
                         (hash_login_value(token), user_id, int(time.time()))).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return User(id=row['id'], username=row['username'])


def create_session(path, user_id: int) -> dict:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    expires_at = now + SESSION_MAX_AGE
    with connection(path) as db:
        begin_write(db, path)
        db.execute('DELETE FROM user_sessions WHERE expires_at <= ?', (now,))
        db.execute('INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
                   (hash_login_value(token), user_id, expires_at))
        db.commit()
    return dict(user_id=user_id, expires_at=expires_at, session_id=token)


def revoke_session(request: Request) -> None:
    token = request.session.get('session_id')
    if isinstance(token, str):
        with connection(get_database_path(request)) as db:
            db.execute('DELETE FROM user_sessions WHERE token_hash = ?', (hash_login_value(token),))
            db.commit()
    request.session.clear()


@router.post("/login", dependencies=[Depends(limit_login)])
def login(credentials: Credentials, request: Request) -> dict[str, str | int]:
    revoke_session(request)
    if not request.app.state.allow_demo_login:
        raise HTTPException(status_code=403, detail="Demo login is disabled")
    if credentials.username != "user" or credentials.password != "password":
        raise HTTPException(status_code=401, detail="Invalid username or password")
    user = find_user(get_database_path(request), credentials.username)
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    request.session.update(create_session(get_database_path(request), user.id))
    return {"username": "user", "id": user.id}


@router.get("/session")
def session(request: Request, user: Annotated[User, Depends(require_user)]) -> dict[str, str | int]:
    return {"username": user_display_name(get_database_path(request), user), "id": user.id}


@router.get("/config")
def configuration(request: Request) -> dict[str, bool]:
    return {"google": request.app.state.auth_settings.google_enabled, "demo": request.app.state.allow_demo_login}


@router.post("/logout", status_code=204)
def logout(request: Request) -> Response:
    revoke_session(request)
    return Response(status_code=204)


@router.post('/logout-everywhere', status_code=204)
def logout_everywhere(request: Request, user: Annotated[User, Depends(require_user)]) -> Response:
    with connection(get_database_path(request)) as db:
        db.execute('DELETE FROM user_sessions WHERE user_id = ?', (user.id,))
        db.commit()
    request.session.clear()
    return Response(status_code=204)
