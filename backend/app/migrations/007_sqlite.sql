UPDATE normalized_boards SET active = 1;
UPDATE schema_compatibility SET minimum_app_schema = 7 WHERE id = 1;
CREATE TRIGGER IF NOT EXISTS freeze_board_json BEFORE UPDATE OF board_json ON boards
WHEN EXISTS (SELECT 1 FROM normalized_boards n WHERE n.board_id = OLD.id AND n.active = 1)
BEGIN SELECT RAISE(ABORT, 'Board JSON is a retained snapshot; use typed operations'); END;
