CREATE TABLE IF NOT EXISTS schema_compatibility (
 id INTEGER PRIMARY KEY CHECK (id = 1), minimum_app_schema INTEGER NOT NULL
);
INSERT INTO schema_compatibility VALUES (1, 5) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS user_sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON user_sessions(expires_at);
CREATE TABLE IF NOT EXISTS rate_limits (
 bucket TEXT NOT NULL, subject TEXT NOT NULL, window_end INTEGER NOT NULL, hits INTEGER NOT NULL,
 PRIMARY KEY (bucket, subject)
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(window_end);
CREATE TRIGGER IF NOT EXISTS boards_input_limits_insert BEFORE INSERT ON boards
WHEN CASE WHEN json_valid(NEW.board_json) THEN EXISTS (
 SELECT 1 FROM json_each(NEW.board_json, '$.columns') c
 WHERE length(replace(json_extract(c.value, '$.title'), char(0), 'x')) > 100
 OR EXISTS (SELECT 1 FROM json_each(c.value, '$.cards') k
 WHERE length(replace(json_extract(k.value, '$.id'), char(0), 'x')) > 128
 OR length(replace(json_extract(k.value, '$.title'), char(0), 'x')) > 200
 OR length(replace(json_extract(k.value, '$.details'), char(0), 'x')) > 20000)
) ELSE 0 END
BEGIN SELECT RAISE(ABORT, 'Board input limits exceeded'); END;
CREATE TRIGGER IF NOT EXISTS boards_input_limits_update BEFORE UPDATE OF board_json ON boards
WHEN CASE WHEN json_valid(NEW.board_json) THEN EXISTS (
 SELECT 1 FROM json_each(NEW.board_json, '$.columns') c
 WHERE length(replace(json_extract(c.value, '$.title'), char(0), 'x')) > 100
 OR EXISTS (SELECT 1 FROM json_each(c.value, '$.cards') k
 WHERE length(replace(json_extract(k.value, '$.id'), char(0), 'x')) > 128
 OR length(replace(json_extract(k.value, '$.title'), char(0), 'x')) > 200
 OR length(replace(json_extract(k.value, '$.details'), char(0), 'x')) > 20000)
) ELSE 0 END
BEGIN SELECT RAISE(ABORT, 'Board input limits exceeded'); END;
