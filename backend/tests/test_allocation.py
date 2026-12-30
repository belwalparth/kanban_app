"""Phase 3 allocation and board lifecycle, on SQLite and disposable PostgreSQL."""
import json
import pytest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from app.database import connection, migrate
from test_sharing import people, join, invite
from test_multiple_boards import clients


def setup_board(people):
    users, (owner, first, second, outsider), board_id = people
    join(owner, first, board_id, 'first@example.test')
    join(owner, second, board_id, 'second@example.test')
    url = f'/api/boards/{board_id}'
    result = owner.post(url + '/operations', json={'operations': [
        {'type': 'create_card', 'id': 'allocated', 'column_id': 'todo', 'title': 'Team task'},
        *[{'type': 'assign', 'id': 'allocated', 'user_id': user.id, 'expected_version': 0} for user in users[:3]],
    ]})
    assert result.status_code == 200, result.text
    return users, (owner, first, second, outsider), board_id, url


def card(client, url):
    return client.get(url).json()['board']['columns'][1]['cards'][0]


def test_board_read_exposes_assignments_and_safe_people_to_members(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    with connection(store) as db:
        db.execute('UPDATE google_identities SET display_name = ? WHERE user_id = ?', ('Owner Name', users[0].id))
        db.execute('UPDATE google_identities SET display_name = ? WHERE user_id = ?', ('first@example.test', users[1].id))
        db.commit()
    for client in (owner, first, second):
        state = client.get(url).json()
        assert card(client, url)['assignee_ids'] == [user.id for user in users[:3]]
        assert {person['user_id'] for person in state['people']} == {user.id for user in users[:3]}
        assert all(set(person) == {'user_id', 'name', 'role'} for person in state['people'])
        assert '@' not in json.dumps(state['people'])
        assert next(p for p in state['people'] if p['role'] == 'owner')['name'] == 'Owner Name'
    assert outsider.get(url).status_code == 404
    assert first.get(url + '/members').status_code == 403  # Owner's email-bearing management list remains private.


@pytest.mark.parametrize('leave', [False, True])
def test_departure_unassigns_and_records_history_atomically(store, people, leave):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    before = card(owner, url)
    response = first.post(url + '/leave') if leave else owner.delete(url + f'/members/{users[1].id}')
    assert response.status_code == 204, response.text
    after = card(owner, url)
    assert after['assignee_ids'] == [users[0].id, users[2].id]
    assert after['version'] == before['version'] + 1
    assert first.get(url).status_code == 404
    with connection(store) as db:
        assert db.execute('SELECT count(*) AS n FROM card_assignees WHERE board_id = ? AND user_id = ?', (board_id, users[1].id)).fetchone()['n'] == 0
        events = [dict(row) for row in db.execute('SELECT * FROM board_events WHERE board_id = ? ORDER BY seq', (board_id,))]
    cleanup = next(event for event in events if event['operation'] == 'unassign')
    assert cleanup['actor_id'] == users[1 if leave else 0].id
    assert json.loads(cleanup['before_json'])['assignee_ids'] == before['assignee_ids']
    assert json.loads(cleanup['after_json'])['assignee_ids'] == after['assignee_ids']
    departure = [event for event in events if event['group_id'] == cleanup['group_id']]
    assert {event['operation'] for event in departure} == {'unassign', 'leave_board' if leave else 'remove_member'}
    assert first.post(url + '/operations', json={'operations': [{'type': 'assign', 'id': 'allocated', 'user_id': users[1].id, 'expected_version': after['version']}]}).status_code == 404
    assert owner.post(url + '/operations', json={'operations': [{'type': 'assign', 'id': 'allocated', 'user_id': users[1].id, 'expected_version': after['version']}]}).status_code == 422


def test_owner_cannot_leave_and_members_cannot_remove_others(people):
    users, (owner, first, second, outsider), _, url = setup_board(people)
    assert owner.post(url + '/leave').status_code == 403
    assert outsider.post(url + '/leave').status_code == 404
    assert first.delete(url + f'/members/{users[2].id}').status_code == 403


def test_transfer_requires_owner_current_member_and_fresh_confirmation(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    pending, token = invite(owner, board_id, 'outsider@example.test')
    revision = owner.get(url).json()['revision']
    body = {'user_id': users[1].id, 'revision': revision}
    assert first.post(url + '/transfer-ownership', json=body).status_code == 403
    assert outsider.post(url + '/transfer-ownership', json=body).status_code == 404
    assert owner.post(url + '/transfer-ownership', json={**body, 'user_id': users[3].id}).status_code == 422
    assert owner.post(url + '/transfer-ownership', json={**body, 'revision': revision - 1}).status_code == 409
    transferred = owner.post(url + '/transfer-ownership', json=body)
    assert transferred.status_code == 200, transferred.text
    assert owner.get(url).json()['role'] == 'owner'
    assert first.post(url + '/transfer-ownership/accept', json={'revision': transferred.json()['revision']}).status_code == 200
    assert next(b for b in owner.get('/api/boards').json() if b['id'] == board_id)['role'] == 'member'
    assert next(b for b in first.get('/api/boards').json() if b['id'] == board_id)['role'] == 'owner'
    assert card(first, url)['assignee_ids'] == [user.id for user in users[:3]]
    assert owner.get(url + '/invitations').status_code == 403
    assert outsider.post('/api/invitations/accept', json={'token': token}).status_code == 404
    assert next(item for item in first.get(url + '/invitations').json() if item['id'] == pending['id'])['status'] == 'revoked'
    assert first.delete(url + f'/members/{users[0].id}').status_code == 204
    assert owner.get(url).status_code == 404
    assert card(first, url)['assignee_ids'] == [users[1].id, users[2].id]


def test_delete_board_requires_owner_and_fresh_confirmation_and_cascades(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    revision = owner.get(url).json()['revision']
    assert first.request('DELETE', url, json={'revision': revision, 'name': 'My board'}).status_code == 403
    assert outsider.request('DELETE', url, json={'revision': revision, 'name': 'My board'}).status_code == 404
    assert owner.request('DELETE', url, json={'revision': revision - 1, 'name': 'My board'}).status_code == 409
    assert owner.request('DELETE', url, json={'revision': revision, 'name': 'My board'}).status_code == 204
    assert first.get(url).status_code == 404
    with connection(store) as db:
        for table in ('cards', 'board_columns', 'card_assignees', 'board_memberships', 'board_invitations', 'board_events'):
            assert db.execute(f'SELECT count(*) AS n FROM {table} WHERE board_id = ?', (board_id,)).fetchone()['n'] == 0
        assert db.execute('SELECT count(*) AS n FROM users').fetchone()['n'] == 4
    assert len(second.get('/api/boards').json()) == 1


def test_departure_also_clears_deleted_card_assignments_before_restore(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    before = card(owner, url)
    assert owner.post(url + '/operations', json={'operations': [{'type': 'delete_card', 'id': 'allocated', 'expected_version': before['version']}]}).status_code == 200
    assert owner.delete(url + f'/members/{users[1].id}').status_code == 204
    deleted = owner.get(url + '/cards/allocated').json()
    assert deleted['assignee_ids'] == [users[0].id, users[2].id]
    assert second.post(url + '/operations', json={'operations': [{'type': 'restore_card', 'id': 'allocated', 'expected_version': deleted['version']}]}).status_code == 403
    response = owner.post(url + '/operations', json={'operations': [{'type': 'restore_card', 'id': 'allocated', 'expected_version': deleted['version']}]})
    assert response.status_code == 200
    assert card(second, url)['assignee_ids'] == [users[0].id, users[2].id]


def test_assignment_and_member_removal_cannot_leave_a_former_member_assigned(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    version = card(owner, url)['version']
    barrier = Barrier(2)
    def assign():
        barrier.wait(timeout=10)
        return owner.post(url + '/operations', json={'operations': [{'type': 'assign', 'id': 'allocated', 'user_id': users[1].id, 'expected_version': version}]}).status_code
    def remove():
        barrier.wait(timeout=10)
        return owner.delete(url + f'/members/{users[1].id}').status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assignment = pool.submit(assign)
        removal = pool.submit(remove)
        assert assignment.result(timeout=15) in (200, 409, 422)
        assert removal.result(timeout=15) == 204
    assert users[1].id not in card(owner, url)['assignee_ids']
    assert first.get(url).status_code == 404


def test_schema_eight_cleans_legacy_departed_assignments_with_a_repeatable_audit(store, people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    before = owner.get(url).json()
    with connection(store) as db:
        db.execute('DROP TABLE board_events')
        from board_fixtures import remove_permission_columns
        remove_permission_columns(db)
        db.execute('DELETE FROM schema_migrations WHERE version >= 8')
        db.execute('UPDATE schema_compatibility SET minimum_app_schema = 7')
        db.execute('DELETE FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, users[1].id))
        frozen = db.execute('SELECT board_json FROM boards WHERE id = ?', (board_id,)).fetchone()['board_json']
        db.commit()
    migrate(store)
    migrate(store)
    after = owner.get(url).json()
    assert card(owner, url)['assignee_ids'] == [users[0].id, users[2].id]
    assert after['revision'] == before['revision'] + 1
    with connection(store) as db:
        assert db.execute('SELECT count(*) AS n FROM board_events WHERE board_id = ?', (board_id,)).fetchone()['n'] == 1
        assert db.execute('SELECT board_json FROM boards WHERE id = ?', (board_id,)).fetchone()['board_json'] == frozen
        assert db.execute('SELECT minimum_app_schema FROM schema_compatibility').fetchone()['minimum_app_schema'] == 10


def test_lifecycle_endpoints_require_a_session_origin_and_explicit_revision(people, clients):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    anonymous = clients(None)
    revision = owner.get(url).json()['revision']
    for method, suffix, data in [('POST', '/leave', None), ('DELETE', '', {'revision': revision}), ('POST', '/transfer-ownership', {'revision': revision, 'user_id': users[1].id})]:
        kwargs = {'json': data} if data else {}
        assert anonymous.request(method, url + suffix, **kwargs).status_code == 401
        assert owner.request(method, url + suffix, headers={'Origin': 'https://foreign.test'}, **kwargs).status_code == 403
    assert owner.delete(url).status_code == 422
    assert owner.post(url + '/transfer-ownership', json={'revision': revision, 'user_id': True}).status_code == 422


def test_failed_departure_audit_rolls_back_assignments_versions_and_membership(store, people, monkeypatch):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    before = owner.get(url).json()
    with connection(store) as db:
        history_before = [dict(row) for row in db.execute('SELECT * FROM board_events ORDER BY board_id,seq')]
    from app import events
    def fail(*args, **kwargs):
        raise RuntimeError('Audit write failed')
    monkeypatch.setattr(events, 'append_event', fail)
    with pytest.raises(RuntimeError, match='Audit write failed'):
        owner.delete(url + f'/members/{users[1].id}')
    assert first.get(url).status_code == 200
    assert owner.get(url).json() == before
    with connection(store) as db:
        assert [dict(row) for row in db.execute('SELECT * FROM board_events ORDER BY board_id,seq')] == history_before


def test_demo_import_refuses_to_discard_unmapped_assignments(store, people, tmp_path):
    from app.database import initialize
    from app.manage_db import import_demo
    users, (owner, *_), board_id = people
    before = owner.get(f'/api/boards/{board_id}').json()
    source = tmp_path / 'assigned-source.db'
    initialize(source)
    with connection(source) as db:
        row = db.execute('SELECT id,user_id FROM boards').fetchone()
        source_id = row['id']
        db.execute('''INSERT INTO cards (board_id,id,column_id,title,details,position,created_by,created_at,updated_at)
            VALUES (?,'import-assigned','todo','Assigned source','',0,?,0,0)''', (source_id, row['user_id']))
        db.execute("INSERT INTO card_assignees (board_id,card_id,user_id,assigned_by,assigned_at) VALUES (?,'import-assigned',?,?,0)", (source_id, row['user_id'], row['user_id']))
        db.commit()
    with pytest.raises(ValueError, match='assignments'):
        import_demo(source, tmp_path / 'assigned-backup.db', store, 'owner', source_board_id=source_id, board_id=board_id, replace=True)
    assert owner.get(f'/api/boards/{board_id}').json() == before


def test_assignment_conflicts_return_current_assignees(people):
    users, (owner, first, second, outsider), board_id, url = setup_board(people)
    version = card(owner, url)['version']
    assert owner.post(url + '/operations', json={'operations': [{'type': 'unassign', 'id': 'allocated', 'user_id': users[0].id, 'expected_version': version}]}).status_code == 200
    stale = second.post(url + '/operations', json={'operations': [{'type': 'assign', 'id': 'allocated', 'user_id': users[0].id, 'expected_version': version}]})
    assert stale.status_code == 409
    assert stale.json()['detail']['current']['assignee_ids'] == [users[1].id, users[2].id]
    assert stale.json()['detail']['current']['version'] == version + 1
