ALTER TABLE board_events ADD COLUMN action TEXT NOT NULL DEFAULT 'apply' CHECK (action IN ('apply','undo','redo'));
ALTER TABLE board_events ADD COLUMN related_group_id TEXT;
ALTER TABLE board_events ADD COLUMN entity_type TEXT;
ALTER TABLE board_events ADD COLUMN entity_id TEXT;
UPDATE board_events SET entity_type = 'card', entity_id = before_json::jsonb ->> 'id'
 WHERE operation = 'unassign' AND before_json::jsonb ->> 'id' IS NOT NULL;
CREATE INDEX board_events_entity ON board_events(board_id,entity_type,entity_id,seq DESC);
CREATE INDEX board_events_actor ON board_events(board_id,actor_id,seq);
CREATE OR REPLACE FUNCTION protect_board_events() RETURNS trigger AS $$
BEGIN
 IF TG_OP = 'UPDATE' THEN
  IF OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.actor_id)
   AND to_jsonb(NEW) - 'actor_id' = to_jsonb(OLD) - 'actor_id' THEN
   RETURN NEW;
  END IF;
  RAISE EXCEPTION 'History events are append-only';
 END IF;
 IF EXISTS (SELECT 1 FROM boards WHERE id = OLD.board_id) THEN
  RAISE EXCEPTION 'History events are append-only';
 END IF;
 RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER board_events_immutable BEFORE UPDATE OR DELETE ON board_events
 FOR EACH ROW EXECUTE FUNCTION protect_board_events();
UPDATE schema_compatibility SET minimum_app_schema = 9 WHERE id = 1;
