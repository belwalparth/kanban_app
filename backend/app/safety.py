"""Database-backed abuse limits and request metadata without private content."""
import json
import logging
import time
import uuid

from fastapi import HTTPException, Request
from starlette.responses import JSONResponse

from app.database import (begin_write, connection, get_database_path, hash_login_value,
                          REQUEST_DATABASES, request_database_scope)

MAX_REQUEST_BYTES = 2_000_000
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; "
       "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
SECURITY_HEADERS = {
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
}
RATE_RULES = {'login': (120, 900), 'ai': (20, 60), 'invitations': (30, 60)}
logger = logging.getLogger('kanban.requests')
logger.setLevel(logging.INFO)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter('%(message)s'))
    logger.addHandler(handler)


def consume_rate(path, bucket: str, subject: str, *, now: int | None = None) -> None:
    limit, seconds = RATE_RULES[bucket]
    now = int(time.time()) if now is None else now
    end = (now // seconds + 1) * seconds
    with connection(path) as db:
        begin_write(db, path)
        db.execute('DELETE FROM rate_limits WHERE window_end <= ?', (now,))
        row = db.execute('''INSERT INTO rate_limits (bucket, subject, window_end, hits) VALUES (?, ?, ?, 1)
            ON CONFLICT(bucket, subject) DO UPDATE SET hits = rate_limits.hits + 1
            RETURNING hits''', (bucket, hash_login_value(subject), end)).fetchone()
        db.commit()
    if row['hits'] > limit:
        raise HTTPException(429, 'Too many requests; try again after the indicated delay',
                            headers={'Retry-After': str(end - now)})


def limit_login(request: Request):
    # Only the ASGI peer; caller-supplied forwarding headers cannot evade the limit.
    consume_rate(get_database_path(request), 'login', request.client.host if request.client else 'unknown')


class SafetyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        request_id = uuid.uuid4().hex
        scope.setdefault('state', {})['request_id'] = request_id
        started = time.monotonic()
        status = 500
        databases = request_database_scope()
        database_token = REQUEST_DATABASES.set(databases)

        async def headers(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
                added = {**SECURITY_HEADERS, 'X-Request-ID': request_id}
                message['headers'] = [(k, v) for k, v in message.get('headers', [])
                                      if k.lower() not in {h.lower().encode() for h in added}]
                message['headers'].extend((k.lower().encode(), v.encode()) for k, v in added.items())
            await send(message)

        try:
            if scope['path'].startswith('/api/') and scope['method'] not in ('GET', 'HEAD', 'OPTIONS'):
                length = dict(scope['headers']).get(b'content-length', b'')
                body = bytearray()
                oversized = length.isdigit() and int(length) > MAX_REQUEST_BYTES
                while not oversized:
                    message = await receive()
                    if message['type'] == 'http.disconnect':
                        return
                    chunk = message.get('body', b'')
                    if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                        oversized = True
                        break
                    body.extend(chunk)
                    if not message.get('more_body', False):
                        break
                if oversized:
                    return await JSONResponse({'detail': 'Request exceeds the 2 MB size limit'}, status_code=413,
                                              headers={'Cache-Control': 'no-store'})(scope, receive, headers)
                original_receive = receive
                delivered = False
                async def buffered_receive():
                    nonlocal delivered
                    if delivered:
                        return await original_receive()
                    delivered = True
                    return {'type': 'http.request', 'body': bytes(body), 'more_body': False}
                receive = buffered_receive
            await self.app(scope, receive, headers)
        finally:
            databases['stack'].close()
            REQUEST_DATABASES.reset(database_token)
            # Route template rather than URL/query: unknown paths and tokens are never logged.
            route = scope.get('route')
            logger.info(json.dumps({
                'event': 'request', 'request_id': request_id, 'method': scope['method'],
                'route': getattr(route, 'path', 'static_or_unmatched'), 'status': status,
                'duration_ms': round((time.monotonic() - started) * 1000),
            }))
