CREATE TABLE IF NOT EXISTS board_columns (
 board_id BIGINT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 id TEXT NOT NULL CHECK (id IN ('backlog','todo','in-progress','review','done')),
 title TEXT NOT NULL CHECK (length(replace(title, char(0), 'x')) BETWEEN 1 AND 100),
 position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 4),
 version BIGINT NOT NULL DEFAULT 0 CHECK (version >= 0),
 PRIMARY KEY (board_id,id), UNIQUE (board_id,position)
);
CREATE TABLE IF NOT EXISTS cards (
 board_id BIGINT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 id TEXT NOT NULL CHECK (length(replace(id, char(0), 'x')) BETWEEN 1 AND 128),
 column_id TEXT NOT NULL,
 title TEXT NOT NULL CHECK (length(replace(title, char(0), 'x')) BETWEEN 1 AND 200),
 details TEXT NOT NULL DEFAULT '' CHECK (length(replace(details, char(0), 'x')) <= 20000),
 position INTEGER NOT NULL CHECK (position >= 0),
 version BIGINT NOT NULL DEFAULT 0 CHECK (version >= 0),
 created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
 created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, deleted_at BIGINT,
 PRIMARY KEY (board_id,id),
 FOREIGN KEY (board_id,column_id) REFERENCES board_columns(board_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cards_live_position ON cards(board_id,column_id,position) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS card_assignees (
 board_id BIGINT NOT NULL, card_id TEXT NOT NULL,
 user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 assigned_by BIGINT REFERENCES users(id) ON DELETE SET NULL, assigned_at BIGINT NOT NULL,
 PRIMARY KEY (board_id,card_id,user_id),
 FOREIGN KEY (board_id,card_id) REFERENCES cards(board_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS normalized_boards (
 board_id BIGINT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
 source_revision BIGINT NOT NULL, active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1))
);
