ALTER TABLE board_memberships ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','viewer'));
ALTER TABLE board_invitations ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','viewer'));
ALTER TABLE boards ADD COLUMN pending_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cards ADD COLUMN deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
UPDATE cards SET created_by = (SELECT user_id FROM boards WHERE id = cards.board_id);
UPDATE cards SET deleted_by = (SELECT actor_id FROM board_events WHERE board_id = cards.board_id
 AND entity_type = 'card' AND entity_id = cards.id AND operation = 'delete_card' ORDER BY seq DESC LIMIT 1)
 WHERE deleted_at IS NOT NULL;
UPDATE schema_compatibility SET minimum_app_schema = 10 WHERE id = 1;
