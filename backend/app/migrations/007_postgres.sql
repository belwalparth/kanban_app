UPDATE normalized_boards SET active = 1;
UPDATE schema_compatibility SET minimum_app_schema = 7 WHERE id = 1;
CREATE OR REPLACE FUNCTION freeze_board_json() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM normalized_boards n WHERE n.board_id = OLD.id AND n.active = 1) THEN
  RAISE EXCEPTION 'Board JSON is a retained snapshot; use typed operations' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS freeze_board_json ON boards;
CREATE TRIGGER freeze_board_json BEFORE UPDATE OF board_json ON boards FOR EACH ROW EXECUTE FUNCTION freeze_board_json();
