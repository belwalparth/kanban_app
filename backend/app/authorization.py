"""The single deny-by-default policy. Inputs are server-loaded, never client roles."""
from fastapi import HTTPException
from app.models import COLUMN_IDS

OWNER_ACTIONS = {'manage_board', 'rename_column', 'restore_history', 'request_transfer'}
READ_ACTIONS = {'view', 'view_history', 'view_people'}


def authorize(actor, action, board, card=None, *, target_column=None, target_user=None):
    """Return None when allowed, otherwise a plain reason. No database side effects."""
    role = board['role']
    if role not in ('owner', 'member', 'viewer'):
        return 'Board not found'
    if action in READ_ACTIONS:
        return None
    if action == 'accept_transfer':
        return None if role == 'member' and board.get('pending_owner_id') == actor else 'Only the nominated Member can accept ownership'
    if action == 'leave':
        return 'Transfer ownership before leaving this board' if role == 'owner' else None
    if action == 'change_history':
        return None if role in ('owner', 'member') else 'Viewers have read-only access'
    if action in OWNER_ACTIONS:
        return None if role == 'owner' else 'Only the Owner can perform this action'
    if action not in {'create_card', 'update_card', 'move_card', 'delete_card', 'restore_card', 'assign', 'unassign'}:
        return 'This action is not permitted'
    if role == 'viewer':
        return 'Viewers have read-only access'
    if action == 'create_card':
        return None if role == 'owner' or target_column in ('backlog', 'todo') else 'Members can create cards only in Backlog or To do'
    if card is None:
        return 'Card not found'
    if role == 'owner':
        return None
    own = card.get('created_by') == actor
    assignees = card.get('assignee_ids', [])
    assigned = actor in assignees
    column = card['column_id']
    if action == 'update_card':
        return None if own or assigned else 'Only the creator or an assignee can edit this card'
    if action == 'move_card':
        if target_column != column and 'done' in (column, target_column):
            return None if own else 'Only the creator or Owner can move a card into or out of Done'
        return None if own or assigned else 'Only the creator or an assignee can move or reorder this card'
    if action == 'delete_card':
        return None if own and column in ('backlog', 'todo') and not (set(assignees) - {actor}) else 'Members can delete only their own Backlog or To do cards with no other assignee'
    if action == 'restore_card':
        return None if own and card.get('deleted_by') == actor else 'Members can restore only their own cards that they deleted'
    if column == 'done':
        return 'Only the Owner can change assignments in Done'
    if target_user == actor:
        if action == 'unassign' or not assignees or actor in assignees:
            return None
        return 'Self-assignment requires an unassigned card'
    return None if own else 'Only the creator or Owner can change someone else’s assignment'


def board_context(db, board_id, actor):
    row = db.execute('SELECT user_id,pending_owner_id FROM boards WHERE id = ?', (board_id,)).fetchone()
    if row is None:
        return {'role': 'outsider'}
    member = db.execute('SELECT role FROM board_memberships WHERE board_id = ? AND user_id = ?', (board_id, actor)).fetchone()
    return {**dict(row), 'role': 'owner' if row['user_id'] == actor else member['role'] if member else 'outsider'}


def require_authorized(actor, action, board, card=None, **kwargs):
    reason = authorize(actor, action, board, card, **kwargs)
    if reason:
        raise HTTPException(404 if board['role'] == 'outsider' else 403, reason)


def assignable_user_ids(db, board_id):
    return [row['user_id'] for row in db.execute('''SELECT user_id FROM boards WHERE id = ?
        UNION SELECT user_id FROM board_memberships WHERE board_id = ? AND role = 'member' ''',
        (board_id, board_id))]


def permission_result(actor, action, board, card=None, **kwargs):
    reason = authorize(actor, action, board, card, **kwargs)
    return {'allowed': reason is None, 'reason': reason}


def card_actions(actor, board, card, *, candidate_ids=None):
    result = {action: permission_result(actor, action, board, card)
              for action in ('update_card', 'delete_card', 'restore_card')}
    result['move_to'] = {column: permission_result(actor, 'move_card', board, card, target_column=column)
                         for column in COLUMN_IDS}
    if candidate_ids is not None:
        result['assign'] = {str(uid): permission_result(actor, 'assign', board, card, target_user=uid)
                            for uid in candidate_ids}
        result['unassign'] = {str(uid): permission_result(actor, 'unassign', board, card, target_user=uid)
                              for uid in card['assignee_ids']}
    return result


def board_actions(actor, board):
    result = {action: permission_result(actor, action, board)
              for action in ('manage_board', 'rename_column', 'restore_history', 'leave', 'accept_transfer')}
    result['create_in'] = {column: permission_result(actor, 'create_card', board, target_column=column)
                           for column in COLUMN_IDS}
    return result
