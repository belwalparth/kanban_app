"""Opt-in disposable browser fixture; packaged only in the Docker test target."""
import json
import os
import sys
import time
from base64 import b64encode
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    if (os.environ.get("KANBAN_DISPOSABLE_E2E") != "1" or os.environ.get("APP_ENV") != "local"
            or os.environ.get("APP_BASE_URL") != "http://localhost:8003"):
        raise RuntimeError("Browser fixture requires disposable local mode on localhost:8003")
    import uvicorn
    from itsdangerous import TimestampSigner
    from app.auth import create_session, SESSION_COOKIE
    from app.database import GOOGLE_ISSUER, initialize, provision_google_user
    from app.main import create_app

    database = Path("/tmp/part20-disposable.db")
    secret = "part20-disposable-session-secret-only"
    initialize(database)
    sessions = {}
    subjects = ['owner', 'first', 'second', *[f'{suite}-{project}-{role}' for suite in ('allocation', 'sharing', 'history', 'assistant') for project in ('desktop', 'mobile') for role in ('owner', 'first', 'second')]]
    for subject in subjects:
        role = subject.rsplit('-', 1)[-1]
        email_name = role if subject.startswith('sharing-') else subject
        user = provision_google_user(database, issuer=GOOGLE_ISSUER, subject=f"part20-{subject}",
                                     email=f"{email_name}@example.test", display_name=f"Test {role}", email_verified=True)
        payload = create_session(database, user.id)
        cookie = TimestampSigner(secret).sign(b64encode(json.dumps(payload).encode())).decode()
        sessions[subject] = {"id": user.id, "cookie": {"name": SESSION_COOKIE, "value": cookie,
            "domain": "localhost", "path": "/", "httpOnly": True, "secure": False, "sameSite": "Lax"}}
    Path("/tmp/part20-sessions.json").write_text(json.dumps(sessions))
    app = create_app(database_path=database, session_secret=secret, allow_demo_login=True)
    if os.environ.get('KANBAN_ASSISTANT_E2E') == '1':
        from app.chat import get_ai_client
        import uuid
        class SyntheticAssistant:
            async def complete(self, messages, **kwargs):
                context = json.loads(messages[-1]['content'])
                if context['current_request'] != 'Synthetic: create a reviewed card':
                    return json.dumps({'reply': 'Synthetic answer only.', 'operations': []})
                return json.dumps({'reply': 'Review this synthetic card.', 'operations': [{
                    'type': 'create_card', 'id': 'synthetic-' + uuid.uuid4().hex,
                    'column_id': 'todo', 'title': 'Reviewed assistant card', 'details': 'Created only after confirmation',
                }]})
        api = next(route.app for route in app.routes if route.path == '/api')
        api.dependency_overrides[get_ai_client] = SyntheticAssistant
    port = int(os.environ.get('KANBAN_FIXTURE_PORT', '8000'))
    if port not in (8000, 8003):
        raise RuntimeError('Disposable sharing fixture uses port 8000 or 8003 only')
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
