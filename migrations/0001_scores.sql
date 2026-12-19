-- One row per finished game. board: solo (also competition) | coop | copilot.
CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,
  mode TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  delivered INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  created_at INTEGER NOT NULL -- milliseconds since 1970 (UTC)
);
CREATE INDEX scores_board_score ON scores (board, score DESC);
CREATE INDEX scores_created ON scores (created_at);
