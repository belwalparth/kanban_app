"""User-specified permission matrix and adversarial API checks, on both stores."""
import asyncio
import itertools
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import HTTPException
from app.authorization import authorize, board_context
from app.boards import apply_in_transaction
from app.database import begin_write, connection, provision_google_user, GOOGLE_ISSUER
from app.models import COLUMN_IDS
from app.operations import OperationBatch
from test_multiple_boards import clients
from test_sharing import people, join


def setup(people):
    users, (owner, member, viewer, outsider), board_id = people
    join(owner, member, board_id, 'first@example.test')
    invite = owner.post(f'/api/boards/{board_id}/invitations', json={'email': 'second@example.test', 'role': 'viewer'})
    assert invite.status_code == 201
    assert viewer.post('/api/invitations/accept', json={'token': invite.json()['link'].split('#invite=')[1]}).status_code == 200
    return users, (owner, member, viewer, outsider), board_id, f'/api/boards/{board_id}'


def expected(role, own, assigned, other, column, action, target=None, self_target=True, deleted_by_self=True):
    # Specification oracle, independent of the implementation's decision branches.
    if action in ('view', 'view_history', 'view_people'):
        return role in ('owner', 'member', 'viewer')
    if action == 'erase_card' or role == 'outsider':
        return False
    if action == 'leave':
        return role in ('member', 'viewer')
    if role == 'owner':
        return True
    if role == 'viewer':
        return False
    table = {
        'manage_board': False, 'rename_column': False, 'restore_history': False,
        'create_card': target in ('backlog', 'todo'),
        'update_card': own or assigned,
        'move_card': own or (assigned and (target == column or 'done' not in (target, column))),
        'delete_card': own and column in ('backlog', 'todo') and not other,
        'restore_card': own and deleted_by_self,
        'assign': column != 'done' and ((not other or assigned) if self_target else own),
        'unassign': column != 'done' and (self_target or own),
    }
    return table[action]


def test_entire_permission_matrix_from_database_on_each_engine(store, people):
    users, sessions, bid, url = setup(people)
    actions = ('view', 'view_history', 'view_people', 'create_card', 'update_card', 'move_card', 'delete_card',
               'restore_card', 'assign', 'unassign', 'rename_column', 'manage_board', 'restore_history', 'leave', 'erase_card')
    with connection(store) as db:
        for index, role in enumerate(('owner', 'member', 'viewer', 'outsider')):
            actor = users[index].id
            board = board_context(db, bid, actor)
            assert board['role'] == role
            for own, assigned, other, column, deleted_self, action in itertools.product(
                    (False, True), (False, True), (False, True), COLUMN_IDS, (False, True), actions):
                assignees = ([actor] if assigned else []) + ([99999] if other else [])
                card = {'created_by': actor if own else -1, 'assignee_ids': assignees, 'column_id': column,
                        'deleted_by': actor if deleted_self else -1}
                targets = COLUMN_IDS if action in ('create_card', 'move_card') else (None,)
                for target, self_target in itertools.product(targets, (False, True) if action in ('assign', 'unassign') else (True,)):
                    allowed = authorize(actor, action, board, card, target_column=target, target_user=actor if self_target else -1) is None
                    assert allowed == expected(role, own, assigned, other, column, action, target, self_target, deleted_self), (
                        role, own, assigned, other, column, action, target, self_target, deleted_self)


def post(client, url, *operations):
    return client.post(url + '/operations', json={'operations': list(operations)})


def create(id='card', column='todo'):
    return {'type': 'create_card', 'id': id, 'column_id': column, 'title': id}


def op(type, **kwargs):
    return {'type': type, 'id': 'card', 'expected_version': 0, **kwargs}


def test_direct_api_permissions_atomic_batch_and_client_spoofing(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(member, url, create()).status_code == 200
    before = owner.get(url).json()
    forbidden = post(member, url, op('update_card', title='Allowed'), {'type': 'rename_column', 'id': 'todo', 'title': 'Forbidden', 'expected_version': 0})
    assert forbidden.status_code == 403 and 'Operation 2' in forbidden.json()['detail']
    assert owner.get(url).json() == before
    for client, status in ((viewer, 403), (outsider, 404)):
        assert post(client, url, op('update_card', title='Denied')).status_code == status
        assert post(client, url, create('denied')).status_code == status
    assert post(member, url, create('done', 'done')).status_code == 403
    assert post(member, url, {**create('spoof'), 'created_by': users[0].id}).status_code == 422
    assert post(member, url, {**op('update_card', title='spoof'), 'actor_id': users[0].id}).status_code == 422
    assert post(member, url, op('assign', user_id=users[2].id)).status_code == 422
    assert post(member, url, op('assign', user_id=users[3].id)).status_code == 422
    other_url = f'/api/boards/{outsider.get("/api/boards").json()[0]["id"]}'
    assert post(outsider, other_url, create('foreign')).status_code == 200
    assert post(member, url, {'type': 'delete_card', 'id': 'foreign', 'expected_version': 0}).status_code == 404
    assert member.get(url).json()['board']['columns'][1]['cards'][0]['created_by'] == users[1].id
    assert '@' not in str(viewer.get(url).json()['people'])
    assert viewer.get(url + '/members').status_code == 403
    assert viewer.get(url + '/invitations').status_code == 403
    assert viewer.get(url + '/history').status_code == 200


def test_sequential_authorization_and_done_assignment_and_duplicate_noop(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(owner, url, create()).status_code == 200
    # Gaining an assignment allows a later edit in this same batch.
    assert post(member, url, op('assign', user_id=users[1].id), op('update_card', title='Assigned edit')).status_code == 200
    card = member.get(url + '/cards/card').json()
    assert post(member, url, op('move_card', column_id='done', expected_version=card['version'])).status_code == 403
    # Losing assignment removes the editing right before the next operation.
    before = owner.get(url).json()
    assert post(member, url, op('unassign', user_id=users[1].id, expected_version=card['version']), op('update_card', title='Denied', expected_version=card['version'])).status_code == 403
    assert owner.get(url).json() == before
    assert post(owner, url, op('assign', user_id=users[1].id, expected_version=card['version'])).status_code == 200
    assert owner.get(url).json() == before  # no version, revision or event for duplicate
    assert post(owner, url, op('move_card', column_id='done', expected_version=card['version'])).status_code == 200
    card = member.get(url + '/cards/card').json()
    assert post(member, url, op('unassign', user_id=users[1].id, expected_version=card['version'])).status_code == 403


def test_demotion_cleans_live_and_deleted_assignments_revokes_undo_and_reinvite_restores_creator(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(member, url, create(), create('deleted'), op('assign', user_id=users[1].id), {'type': 'assign', 'id': 'deleted', 'user_id': users[1].id, 'expected_version': 0}).status_code == 200
    assert post(member, url, {'type': 'delete_card', 'id': 'deleted', 'expected_version': 1}).status_code == 200
    undo = member.get(url + '/undo-state').json()['undo']
    assert owner.patch(url + f'/members/{users[1].id}', json={'role': 'viewer'}).status_code == 200
    for id in ('card', 'deleted'):
        card = owner.get(url + '/cards/' + id).json()
        assert card['assignee_ids'] == [] and card['created_by'] == users[1].id
    assert post(member, url, op('update_card', title='Denied', expected_version=2)).status_code == 403
    assert member.post(url + '/undo', json={'group_id': undo['group_id']}).status_code in (403, 409)
    assert owner.delete(url + f'/members/{users[1].id}').status_code == 204
    assert post(member, url, op('update_card', title='Denied', expected_version=2)).status_code == 404
    join(owner, member, bid, 'first@example.test')
    assert post(member, url, op('update_card', title='Creator rights return', expected_version=2)).status_code == 200
    assert member.get(url + '/cards/card').json()['assignee_ids'] == []
    deleted = member.get(url + '/cards/deleted').json()
    assert post(member, url, {'type': 'restore_card', 'id': 'deleted', 'expected_version': deleted['version']}).status_code == 200


def test_ownership_requires_target_acceptance_and_board_name_confirmation(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    state = owner.get(url).json()
    assert owner.post(url + '/transfer-ownership', json={'user_id': users[2].id, 'revision': state['revision']}).status_code == 422
    assert owner.post(url + '/transfer-ownership', json={'user_id': users[1].id, 'revision': state['revision']}).status_code == 200
    assert owner.get(url).json()['role'] == 'owner'
    revision = member.get(url).json()['revision']
    assert owner.post(url + '/transfer-ownership/accept', json={'revision': revision}).status_code == 403
    assert member.post(url + '/transfer-ownership/accept', json={'revision': revision - 1}).status_code == 409
    assert member.post(url + '/transfer-ownership/accept', json={'revision': revision}).status_code == 200
    assert owner.get(url).json()['role'] == 'member' and member.get(url).json()['role'] == 'owner'
    revision = member.get(url).json()['revision']
    assert member.request('DELETE', url, json={'revision': revision, 'name': 'wrong'}).status_code == 422
    assert member.request('DELETE', url, json={'revision': revision, 'name': 'My board'}).status_code == 204
    assert owner.get(url).status_code == 404


def test_simultaneous_assignments_cannot_exceed_five(store, people, clients):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    extra = [provision_google_user(store, issuer=GOOGLE_ISSUER, subject=f'limit-{i}', email=f'limit-{i}@example.test', email_verified=True) for i in range(6)]
    for i, user in enumerate(extra):
        join(owner, clients(user), bid, f'limit-{i}@example.test')
    assert post(owner, url, create(), *[op('assign', user_id=user.id) for user in extra[:4]]).status_code == 200
    barrier = Barrier(2)
    def assign(index):
        session = clients(users[0])
        barrier.wait(timeout=10)
        return post(session, url, op('assign', user_id=extra[index].id, expected_version=4)).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(assign, (4, 5)))
    assert sorted(results) == [200, 409]
    card = owner.get(url + '/cards/card').json()
    assert len(card['assignee_ids']) == 5
    remaining = next(user.id for user in extra if user.id not in card['assignee_ids'])
    assert post(owner, url, op('assign', user_id=remaining, expected_version=5)).status_code == 422


def test_typed_engine_permission_matrix_in_locked_transactions(store, people):
    users, sessions, bid, url = setup(people)
    cases = []
    for role, actor in zip(('owner', 'member', 'viewer', 'outsider'), users):
        for own, assigned, other, column in itertools.product((False, True), (False, True), (False, True), COLUMN_IDS):
            for action in ('create_card', 'update_card', 'delete_card', 'restore_card', 'rename_column', 'assign', 'unassign', 'move_card'):
                targets = COLUMN_IDS if action in ('create_card', 'move_card') else (None,)
                for target in targets:
                    cases.append((role, actor, own, assigned, other, column, action, target))
    with connection(store) as db:
        for role, actor, own, assigned, other, column, action, target in cases:
            begin_write(db, store)
            try:
                creator = actor.id if own else users[3 if actor.id != users[3].id else 0].id
                db.execute('''INSERT INTO cards (board_id,id,column_id,title,details,position,created_by,created_at,updated_at,deleted_at,deleted_by)
                    VALUES (?,?,?,?,?,0,?,0,0,?,?)''', (bid, 'matrix', column, 'Matrix', '', creator, 1 if action == 'restore_card' else None, actor.id))
                others = next(user.id for user in users if user.id != actor.id)
                for uid in ([actor.id] if assigned else []) + ([others] if other else []):
                    db.execute('INSERT INTO card_assignees (board_id,card_id,user_id,assigned_by,assigned_at) VALUES (?,?,?,?,0)', (bid, 'matrix', uid, users[0].id))
                operation = {'type': action, 'id': 'matrix', 'expected_version': 0}
                if action == 'create_card':
                    operation = {**create('new-matrix', target)}
                elif action == 'rename_column':
                    operation.update(id='todo', title='Renamed')
                elif action == 'update_card':
                    operation.update(title='Changed')
                elif action == 'move_card':
                    operation.update(column_id=target)
                elif action in ('assign', 'unassign'):
                    operation.update(user_id=actor.id)
                permitted = expected(role, own, assigned, other, column, action, target)
                try:
                    apply_in_transaction(db, store, bid, actor, OperationBatch(operations=[operation]))
                except HTTPException as error:
                    assert not permitted and error.status_code == (404 if role == 'outsider' else 403), (role, own, assigned, other, column, action, target, error)
                else:
                    assert permitted, (role, own, assigned, other, column, action, target)
            finally:
                db.rollback()


def test_assistant_forbidden_batch_and_demotion_between_preview_and_confirmation(store, people):
    import json
    from app.chat import get_ai_client
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    class AI:
        operations = [create('assistant-card'), {'type': 'rename_column', 'id': 'todo', 'title': 'Forbidden', 'expected_version': 0}]
        async def complete(self, *args, **kwargs):
            return json.dumps({'reply': 'Review these changes.', 'operations': self.operations})
    ai = AI()
    api = next(route.app for route in member.app.routes if route.path == '/api')
    api.dependency_overrides[get_ai_client] = lambda: ai
    try:
        before = member.get(url).json()
        denied = member.post(url + '/chat', json={'revision': before['revision'], 'message': 'Help'})
        assert denied.status_code == 403 and 'Operation 2' in denied.json()['detail']
        assert 'confirmation_token' not in denied.json()
        assert member.get(url).json() == before
        ai.operations = [create('assistant-card')]
        preview = member.post(url + '/chat', json={'revision': before['revision'], 'message': 'Help'})
        assert preview.status_code == 200
        assert owner.patch(url + f'/members/{users[1].id}', json={'role': 'viewer'}).status_code == 200
        denied = member.post(url + '/chat/confirm', json={'token': preview.json()['confirmation_token']})
        assert denied.status_code in (403, 409)
        assert owner.get(url + '/cards/assistant-card').status_code == 404
        # Viewers may ask read-only questions, but receive no write proposal.
        ai.operations = []
        answer = member.post(url + '/chat', json={'revision': member.get(url).json()['revision'], 'message': 'Count cards'})
        assert answer.status_code == 200 and answer.json()['proposal'] is None
    finally:
        api.dependency_overrides.clear()


def test_schema_ten_preserves_data_backfills_creator_and_blocks_older_writers(store, people, monkeypatch):
    from board_fixtures import remove_permission_columns
    from app.database import migrate, check_schema
    from app import database
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(member, url, create()).status_code == 200
    assert post(member, url, op('delete_card')).status_code == 200
    with connection(store) as db:
        before = {table: [dict(row) for row in db.execute(f'SELECT * FROM {table} ORDER BY 1')]
                  for table in ('users', 'google_identities', 'boards', 'cards', 'board_memberships', 'board_invitations', 'board_events')}
        remove_permission_columns(db)
        db.execute('UPDATE schema_compatibility SET minimum_app_schema = 9')
        db.commit()
    migrate(store)
    migrate(store)
    with connection(store) as db:
        for table in ('users', 'google_identities', 'board_events'):
            assert [dict(row) for row in db.execute(f'SELECT * FROM {table} ORDER BY 1')] == before[table]
        card = dict(db.execute('SELECT * FROM cards WHERE board_id = ? AND id = ?', (bid, 'card')).fetchone())
        old = before['cards'][0]
        assert card == {**old, 'created_by': users[0].id, 'deleted_by': users[1].id}
        assert all(row['role'] == 'member' for row in db.execute('SELECT role FROM board_memberships'))
        assert db.execute('SELECT minimum_app_schema FROM schema_compatibility').fetchone()['minimum_app_schema'] == 10
        for row in db.execute('SELECT * FROM boards ORDER BY id'):
            old = next(old for old in before['boards'] if old['id'] == row['id'])
            assert dict(row) == old
    monkeypatch.setattr(database, 'SCHEMA_VERSIONS', tuple(range(1, 10)))
    with pytest.raises(RuntimeError, match='newer application'):
        check_schema(store)


def test_member_cannot_restore_owner_deleted_card_and_owner_can_restore_history(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(member, url, create()).status_code == 200
    original = owner.get(url + '/history?card_id=card').json()['items'][0]
    assert post(owner, url, op('update_card', title='Later')).status_code == 200
    assert post(owner, url, op('delete_card', expected_version=1)).status_code == 200
    assert post(member, url, op('restore_card', expected_version=2)).status_code == 403
    endpoint = url + f"/history/{original['seq']}/restore"
    assert member.post(endpoint, json={'expected_version': 2}).status_code == 403
    assert owner.post(endpoint, json={'expected_version': 1}).status_code == 409
    assert owner.post(endpoint, json={'expected_version': 2}).status_code == 200
    card = owner.get(url + '/cards/card').json()
    assert card['title'] == 'card' and card['deleted_at'] is None and card['created_by'] == users[1].id


def test_history_restore_keeps_removed_and_viewer_users_unassigned(store, people):
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(owner, url, create(), op('assign', user_id=users[1].id)).status_code == 200
    event = owner.get(url + '/history?card_id=card').json()['items'][0]
    assert owner.patch(url + f'/members/{users[1].id}', json={'role': 'viewer'}).status_code == 200
    card = owner.get(url + '/cards/card').json()
    result = owner.post(url + f"/history/{event['seq']}/restore", json={'expected_version': card['version']})
    assert result.status_code == 200
    assert owner.get(url + '/cards/card').json()['assignee_ids'] == []


def test_removed_member_cannot_commit_an_already_waiting_undo(store, people, monkeypatch):
    from threading import Event
    from app import history
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    assert post(member, url, create()).status_code == 200
    group = member.get(url + '/undo-state').json()['undo']['group_id']
    waiting = Event()
    original = history.begin_write
    def begin(db, path):
        waiting.set()
        return original(db, path)
    monkeypatch.setattr(history, 'begin_write', begin)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with connection(store) as db:
            begin_write(db, store)
            from app.database import is_postgres
            if is_postgres(store):
                db.execute('SELECT id FROM boards WHERE id = ? FOR UPDATE', (bid,))
            pending = pool.submit(member.post, url + '/undo', json={'group_id': group})
            assert waiting.wait(timeout=5)
            db.execute('DELETE FROM board_memberships WHERE board_id = ? AND user_id = ?', (bid, users[1].id))
            db.commit()
        assert pending.result(timeout=10).status_code == 404
    assert owner.get(url + '/cards/card').json()['deleted_at'] is None


def test_board_read_queries_stay_bounded_as_cards_grow(store, people):
    from app.normalization import read_normalized
    users, (owner, member, viewer, outsider), bid, url = setup(people)
    class CountedReads:
        def __init__(self, db):
            self.db, self.count = db, 0
        def execute(self, *args):
            self.count += 1
            return self.db.execute(*args)
    def measure():
        with connection(store) as db:
            counted = CountedReads(db)
            state = read_normalized(counted, bid, actor_id=users[1].id)
            return counted.count, state
    small_count, _ = measure()
    assert post(owner, url, *[create(f'bulk-{index}') for index in range(80)]).status_code == 200
    large_count, state = measure()
    assert sum(len(column.cards) for column in state.board.columns) == 80
    assert large_count <= small_count + 2
    assert all(card.allowed_actions['assign'][str(users[1].id)]['allowed'] for column in state.board.columns for card in column.cards)
