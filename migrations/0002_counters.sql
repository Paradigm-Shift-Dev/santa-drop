-- Simple named counters: games started per mode (plays_solo, plays_versus, ...)
-- and the last numbers read from GitHub (gh_stars, gh_dl_mac, gh_dl_win, gh_checked).
CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
