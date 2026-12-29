ALTER TABLE board_events ADD COLUMN action TEXT NOT NULL DEFAULT 'apply' CHECK (action IN ('apply','undo','redo'));
ALTER TABLE board_events ADD COLUMN related_group_id TEXT;
ALTER TABLE board_events ADD COLUMN entity_type TEXT;
ALTER TABLE board_events ADD COLUMN entity_id TEXT;
UPDATE board_events SET entity_type = 'card', entity_id = json_extract(before_json, '$.id')
 WHERE operation = 'unassign' AND json_extract(before_json, '$.id') IS NOT NULL;
CREATE INDEX board_events_entity ON board_events(board_id,entity_type,entity_id,seq DESC);
CREATE INDEX board_events_actor ON board_events(board_id,actor_id,seq);
CREATE TRIGGER board_events_no_update BEFORE UPDATE ON board_events
 WHEN NOT (OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL
 AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.actor_id)
 AND NEW.id IS OLD.id AND NEW.board_id IS OLD.board_id AND NEW.seq IS OLD.seq
 AND NEW.source IS OLD.source AND NEW.group_id IS OLD.group_id AND NEW.operation IS OLD.operation
 AND NEW.before_json IS OLD.before_json AND NEW.after_json IS OLD.after_json AND NEW.created_at IS OLD.created_at
 AND NEW.action IS OLD.action AND NEW.related_group_id IS OLD.related_group_id
 AND NEW.entity_type IS OLD.entity_type AND NEW.entity_id IS OLD.entity_id)
BEGIN SELECT RAISE(ABORT, 'History events are append-only'); END;
CREATE TRIGGER board_events_no_delete BEFORE DELETE ON board_events
 WHEN EXISTS (SELECT 1 FROM boards WHERE id = OLD.board_id)
BEGIN SELECT RAISE(ABORT, 'History events are append-only'); END;
UPDATE schema_compatibility SET minimum_app_schema = 9 WHERE id = 1;
