CREATE TABLE IF NOT EXISTS board_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 board_id BIGINT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 seq BIGINT NOT NULL,
 actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
 source TEXT NOT NULL CHECK (source IN ('user','assistant')),
 group_id TEXT NOT NULL,
 operation TEXT NOT NULL,
 before_json TEXT NOT NULL,
 after_json TEXT NOT NULL,
 created_at BIGINT NOT NULL,
 UNIQUE (board_id,seq)
);
CREATE INDEX IF NOT EXISTS board_events_recent ON board_events(board_id,seq DESC);
UPDATE schema_compatibility SET minimum_app_schema = 8 WHERE id = 1;
