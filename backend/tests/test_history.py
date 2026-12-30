"""Append-only history and conflict-safe per-user undo on both database engines."""
import json
import pytest
import sqlite3
import psycopg
import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from app.database import connection, migrate, is_postgres
from test_multiple_boards import clients
from test_sharing import people, join


def board(people):
    users, (owner, member, second, outsider), id = people
    join(owner, member, id, 'first@example.test')
    return users, owner, member, outsider, f'/api/boards/{id}'


def mutate(client, url, *operations):
    response = client.post(url + '/operations', json={'operations': list(operations)})
    assert response.status_code == 200, response.text
    return response.json()


def create(id, column='todo'):
    return {'type': 'create_card', 'id': id, 'column_id': column, 'title': id}


def current(client, url, id):
    return client.get(url + '/cards/' + id).json()


def act(client, url, action):
    status = client.get(url + '/undo-state')
    assert status.status_code == 200, status.text
    group = status.json()[action]
    assert group is not None
    response = client.post(url + '/' + action, json={'group_id': group['group_id']})
    assert response.status_code == 200, response.text
    return response.json()


def test_atomic_batch_writes_ordered_grouped_history_with_safe_actor_names(store, people):
    users, owner, member, outsider, url = board(people)
    saved = mutate(member, url, create('one'), create('two'))
    response = member.get(url + '/history?limit=1')
    assert response.status_code == 200
    data = response.json()
    event = data['items'][0]
    assert event['group_id'] == saved['change_group_id']
    assert event['actor_id'] == users[1].id and '@' not in event['actor_name']
    assert event['source'] == 'user' and event['operation'] == 'create_card'
    assert event['before'] is None and event['after']['id'] == 'two'
    page = member.get(url + f"/history?before={data['next_cursor']}&limit=1").json()
    assert page['items'][0]['after']['id'] == 'one'
    assert page['items'][0]['seq'] < event['seq']
    assert member.get(url + '/history?card_id=one').json()['items'][0]['entity_id'] == 'one'
    assert outsider.get(url + '/history').status_code == 404


def test_consecutive_undo_and_redo_keep_versions_monotonic_and_history(store, people):
    _, owner, member, _, url = board(people)
    mutate(owner, url, create('card'))
    for title in ('First', 'Second', 'Third'):
        mutate(owner, url, {'type': 'update_card', 'id': 'card', 'title': title, 'expected_version': current(owner, url, 'card')['version']})
    for title in ('Second', 'First', 'card'):
        act(owner, url, 'undo')
        assert current(owner, url, 'card')['title'] == title
    for title in ('First', 'Second', 'Third'):
        act(owner, url, 'redo')
        assert current(owner, url, 'card')['title'] == title
    assert current(owner, url, 'card')['version'] == 9
    events = owner.get(url + '/history?card_id=card').json()['items']
    assert len(events) == 10
    assert sum(event['action'] == 'undo' for event in events) == 3
    assert sum(event['action'] == 'redo' for event in events) == 3
    assert member.get(url + '/undo-state').json() == {'undo': None, 'redo': None}


def test_other_users_changes_conflict_without_overwriting_and_new_actions_clear_redo(store, people):
    users, owner, member, _, url = board(people)
    mutate(owner, url, create('mine'))
    mutate(member, url, create('theirs'))
    act(owner, url, 'undo')
    assert current(owner, url, 'mine')['deleted_at'] is not None
    assert current(member, url, 'theirs')['deleted_at'] is None
    mutate(owner, url, create('branch'), {'type': 'assign', 'id': 'branch', 'user_id': users[1].id, 'expected_version': 0})
    assert owner.get(url + '/undo-state').json()['redo'] is None
    target = owner.get(url + '/undo-state').json()['undo']['group_id']
    mutate(member, url, {'type': 'update_card', 'id': 'branch', 'title': 'Their edit', 'expected_version': 1})
    before = owner.get(url).json()
    conflict = owner.post(url + '/undo', json={'group_id': target})
    assert conflict.status_code == 409
    assert 'changed' in conflict.json()['detail']['message'].lower()
    assert owner.get(url).json() == before
    assert owner.post(url + '/redo', json={'group_id': target}).status_code == 409


def test_delete_restore_and_redo_do_not_reassign_a_removed_member(store, people):
    users, owner, member, _, url = board(people)
    mutate(owner, url, create('allocated'), {'type': 'assign', 'id': 'allocated', 'user_id': users[1].id, 'expected_version': 0})
    act(owner, url, 'undo')
    assert current(owner, url, 'allocated')['deleted_at'] is not None
    assert owner.delete(url + f'/members/{users[1].id}').status_code == 204
    # Removal is audited, not an undoable permission grant; restore is still possible.
    deleted = owner.get(url + '/deleted-cards').json()['items']
    assert deleted[0]['id'] == 'allocated'
    mutate(owner, url, {'type': 'restore_card', 'id': 'allocated', 'expected_version': deleted[0]['version']})
    assert current(owner, url, 'allocated')['assignee_ids'] == []
    assert member.get(url + '/history').status_code == 404


def test_undo_preserves_unrelated_insertions_and_bulk_actions_are_one_step(store, people):
    _, owner, member, _, url = board(people)
    mutate(owner, url, create('left'), create('right'))
    mutate(owner, url, {'type': 'move_card', 'id': 'right', 'column_id': 'done', 'position': 0, 'expected_version': 0},
           {'type': 'rename_column', 'id': 'review', 'title': 'QA', 'expected_version': 0})
    mutate(member, url, {**create('new'), 'position': 0})
    restored = act(owner, url, 'undo')
    assert [card['id'] for card in restored['board']['columns'][1]['cards']] == ['new', 'left', 'right']
    assert restored['board']['columns'][3]['title'] == 'Review'
    act(owner, url, 'redo')
    assert current(owner, url, 'right')['column_id'] == 'done'


def test_history_is_append_only_but_explicit_board_deletion_can_cascade(store, people):
    _, owner, _, _, url = board(people)
    mutate(owner, url, create('card'))
    with pytest.raises((sqlite3.DatabaseError, psycopg.Error)), connection(store) as db:
        db.execute("UPDATE board_events SET operation = 'altered'")
    with pytest.raises((sqlite3.DatabaseError, psycopg.Error)), connection(store) as db:
        db.execute('DELETE FROM board_events')
    revision = owner.get(url).json()['revision']
    assert owner.request('DELETE', url, json={'revision': revision, 'name': 'My board'}).status_code == 204


def test_assistant_request_is_one_undo_step_with_assistant_source(store, people):
    from board_fixtures import typed_assistant_reply, confirm_direct_proposal
    from app.chat import answer_chat, ChatRequest
    users, owner, member, _, url = board(people)
    snapshot = owner.get(url).json()
    proposed = snapshot['board']
    proposed['columns'][0]['cards'] = [{'id': id, 'title': id, 'details': ''} for id in ('ai-one', 'ai-two')]
    class AI:
        async def complete(self, messages, **kwargs):
            return typed_assistant_reply(messages, proposed, 'Created two cards')
    response = asyncio.run(answer_chat(ChatRequest(revision=snapshot['revision'], message='Create two cards'), users[0], store, AI(), int(url.rsplit('/', 1)[-1])))
    assert all(not column['cards'] for column in owner.get(url).json()['board']['columns'])
    response = confirm_direct_proposal(response, users[0], store, int(url.rsplit('/', 1)[-1]))
    assert response.updated
    events = owner.get(url + '/history').json()['items'][:2]
    assert all(event['source'] == 'assistant' for event in events)
    assert len({event['group_id'] for event in events}) == 1
    act(owner, url, 'undo')
    assert all(not column['cards'] for column in owner.get(url).json()['board']['columns'])
    act(owner, url, 'redo')
    assert [card['id'] for card in owner.get(url).json()['board']['columns'][0]['cards']] == ['ai-one', 'ai-two']


def test_duplicate_undo_target_cannot_undo_the_previous_action(store, people):
    _, owner, _, _, url = board(people)
    mutate(owner, url, create('one'))
    mutate(owner, url, create('two'))
    target = owner.get(url + '/undo-state').json()['undo']['group_id']
    barrier = Barrier(2)
    def undo():
        barrier.wait(timeout=10)
        return owner.post(url + '/undo', json={'group_id': target}).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: undo(), range(2)))
    assert sorted(results) == [200, 409]
    assert current(owner, url, 'one')['deleted_at'] is None
    assert current(owner, url, 'two')['deleted_at'] is not None


def test_redo_restores_a_card_without_reassigning_a_departed_person(store, people):
    users, owner, member, _, url = board(people)
    second = people[1][2]
    join(owner, second, people[2], 'second@example.test')
    mutate(member, url, create('team'), {'type': 'assign', 'id': 'team', 'user_id': users[2].id, 'expected_version': 0})
    act(member, url, 'undo')
    assert owner.delete(url + f'/members/{users[2].id}').status_code == 204
    act(member, url, 'redo')
    assert current(member, url, 'team')['deleted_at'] is None
    assert current(member, url, 'team')['assignee_ids'] == []


def test_noop_steps_can_be_undone_and_redone_between_other_own_changes(store, people):
    users, owner, _, _, url = board(people)
    mutate(owner, url, create('noop'))
    for version in (0, 1):
        mutate(owner, url, {'type': 'assign', 'id': 'noop', 'user_id': users[0].id, 'expected_version': version})
    act(owner, url, 'undo')
    act(owner, url, 'undo')
    act(owner, url, 'redo')
    act(owner, url, 'redo')
    act(owner, url, 'undo')
    act(owner, url, 'undo')
    assert current(owner, url, 'noop')['assignee_ids'] == []


def test_undo_refuses_a_missing_destination_anchor_and_history_validates_cursors(store, people):
    _, owner, member, outsider, url = board(people)
    mutate(member, url, create('anchor'))
    mutate(owner, url, create('moved'))
    mutate(owner, url, {'type': 'move_card', 'id': 'moved', 'column_id': 'done', 'expected_version': 0})
    mutate(member, url, {'type': 'delete_card', 'id': 'anchor', 'expected_version': 0})
    target = owner.get(url + '/undo-state').json()['undo']['group_id']
    assert owner.post(url + '/undo', json={'group_id': target}).status_code == 409
    assert current(owner, url, 'moved')['column_id'] == 'done'
    assert owner.get(url + '/history?limit=51').status_code == 422
    assert owner.get(url + '/history?before=-1').status_code == 422
    assert owner.get(url + '/deleted-cards?before_time=1').status_code == 422
    assert outsider.get(url + '/deleted-cards').status_code == 404


def test_another_actors_edit_then_undo_still_conflicts_even_when_values_match(store, people):
    users, owner, member, _, url = board(people)
    mutate(owner, url, create('same'), {'type': 'assign', 'id': 'same', 'user_id': users[1].id, 'expected_version': 0})
    target = owner.get(url + '/undo-state').json()['undo']['group_id']
    mutate(member, url, {'type': 'update_card', 'id': 'same', 'title': 'Other', 'expected_version': 1})
    act(member, url, 'undo')
    assert current(owner, url, 'same')['title'] == 'same'
    assert owner.post(url + '/undo', json={'group_id': target}).status_code == 409
    assert current(owner, url, 'same')['deleted_at'] is None


def test_history_and_undo_enforce_sessions_origin_and_invitation_privacy(store, people, clients):
    users, owner, member, outsider, url = board(people)
    invitation = owner.post(url + '/invitations', json={'email': 'private-recipient@example.test'}).json()
    mutate(owner, url, create('guarded'))
    target = owner.get(url + '/undo-state').json()['undo']['group_id']
    anonymous = clients(None)
    assert anonymous.get(url + '/history').status_code == 401
    assert anonymous.post(url + '/undo', json={'group_id': target}).status_code == 401
    assert outsider.post(url + '/undo', json={'group_id': target}).status_code == 404
    assert owner.post(url + '/undo', json={'group_id': target}, headers={'Origin': 'https://foreign.test'}).status_code == 403
    assert owner.post(url + '/undo', json={'group_id': 'invalid'}).status_code == 422
    assert member.post(url + '/undo', json={'group_id': target}).status_code == 409
    public = member.get(url + '/history').text
    for private in ('private-recipient@example.test', 'owner@example.test', invitation['link'].split('#invite=')[1]):
        assert private not in public


def test_deleted_actor_is_anonymized_without_rewriting_the_event(store, people):
    users, owner, member, _, url = board(people)
    mutate(member, url, create('authored'))
    event = owner.get(url + '/history?card_id=authored').json()['items'][0]
    with connection(store) as db:
        db.execute('DELETE FROM users WHERE id = ?', (users[1].id,))
        db.commit()
    after = owner.get(url + '/history?card_id=authored').json()['items'][0]
    assert after['actor_id'] is None
    for key in ('id', 'seq', 'group_id', 'operation', 'before', 'after', 'created_at'):
        assert after[key] == event[key]


def test_schema_nine_preserves_old_audit_payloads_and_marks_card_history(store, people):
    from app.events import append_event
    import uuid
    users, owner, member, _, url = board(people)
    board_id = int(url.rsplit('/', 1)[-1])
    with connection(store) as db:
        if is_postgres(store):
            db.execute('DROP TRIGGER board_events_immutable ON board_events')
        else:
            db.execute('DROP TRIGGER board_events_no_update')
            db.execute('DROP TRIGGER board_events_no_delete')
        db.execute('DROP INDEX board_events_entity')
        db.execute('DROP INDEX board_events_actor')
        for column in ('action', 'related_group_id', 'entity_type', 'entity_id'):
            db.execute(f'ALTER TABLE board_events DROP COLUMN {column}')
        from board_fixtures import remove_permission_columns
        remove_permission_columns(db)
        db.execute('DELETE FROM schema_migrations WHERE version = 9')
        db.execute('UPDATE schema_compatibility SET minimum_app_schema = 8')
        group = uuid.uuid4().hex
        append_event(db, board_id, users[0].id, 'unassign', {'id': 'legacy', 'version': 0, 'assignee_ids': [users[1].id]}, {'id': 'legacy', 'version': 1, 'assignee_ids': []}, group, modern=False)
        append_event(db, board_id, users[0].id, 'remove_member', {'user_id': users[1].id}, None, group, modern=False)
        before = [dict(row) for row in db.execute('SELECT * FROM board_events ORDER BY id')]
        db.commit()
    migrate(store)
    migrate(store)
    with connection(store) as db:
        after = [dict(row) for row in db.execute('SELECT * FROM board_events ORDER BY id')]
        assert [{key: row[key] for key in before[0]} for row in after] == before
        assert db.execute('SELECT minimum_app_schema FROM schema_compatibility').fetchone()['minimum_app_schema'] == 10
    assert owner.get(url + '/history?card_id=legacy').json()['items'][0]['operation'] == 'unassign'
    assert owner.get(url + '/undo-state').json()['undo'] is None
