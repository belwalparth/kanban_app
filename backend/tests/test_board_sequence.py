from test_sharing import people, join
from test_multiple_boards import clients


def test_sequence_is_private_and_tracks_changes_without_board_text(store, people):
    users, (owner, member, second, outsider), board_id = people
    join(owner, member, board_id, 'first@example.test')
    url = f'/api/boards/{board_id}'
    response = member.get(url + '/sequence')
    assert response.status_code == 200
    assert response.json() == {'revision': owner.get(url).json()['revision']}
    assert response.headers['cache-control'] == 'no-store'
    assert outsider.get(url + '/sequence').status_code == 404
    changed = owner.post(url + '/operations', json={'operations': [{'type': 'create_card', 'id': 'sequence-card', 'column_id': 'todo', 'title': 'Private text'}]})
    assert changed.status_code == 200
    assert member.get(url + '/sequence').json() == {'revision': changed.json()['revision']}
