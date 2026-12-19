-- Simple named counters: games started per mode (plays_solo, plays_versus, plays_coop, plays_copilot).
CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
