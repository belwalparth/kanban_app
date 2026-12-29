CREATE TABLE IF NOT EXISTS schema_compatibility (
 id INTEGER PRIMARY KEY CHECK (id = 1), minimum_app_schema INTEGER NOT NULL
);
INSERT INTO schema_compatibility VALUES (1, 5) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS user_sessions (
 token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON user_sessions(expires_at);
CREATE TABLE IF NOT EXISTS rate_limits (
 bucket TEXT NOT NULL, subject TEXT NOT NULL, window_end BIGINT NOT NULL, hits INTEGER NOT NULL,
 PRIMARY KEY (bucket, subject)
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(window_end);
CREATE OR REPLACE FUNCTION enforce_board_input_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(NEW.board_json->'columns') c
  WHERE char_length(c->>'title') > 100 OR EXISTS (
   SELECT 1 FROM jsonb_array_elements(c->'cards') k
   WHERE char_length(k->>'id') > 128 OR char_length(k->>'title') > 200
   OR char_length(k->>'details') > 20000
  )
 ) THEN RAISE EXCEPTION 'Board input limits exceeded' USING ERRCODE = '23514'; END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS boards_input_limits ON boards;
CREATE TRIGGER boards_input_limits BEFORE INSERT OR UPDATE OF board_json ON boards
FOR EACH ROW EXECUTE FUNCTION enforce_board_input_limits();
