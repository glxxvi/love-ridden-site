-- Custom ticker: per-user settings, admin pinned messages, live scores from the scorer

-- Admins can let specific accounts send live scores from the scorer
ALTER TABLE users ADD COLUMN can_broadcast INTEGER NOT NULL DEFAULT 0;

-- Per-user settings (key 'ticker' holds the ticker setup as JSON)
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Messages an admin pins to the ticker, optionally with a start and end time
CREATE TABLE IF NOT EXISTS ticker_pins (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT NOT NULL,
  link        TEXT NOT NULL DEFAULT '',
  sites       TEXT NOT NULL DEFAULT 'main,pines,wolfden',
  starts_at   INTEGER,
  ends_at     INTEGER,
  created_at  INTEGER NOT NULL,
  created_by  INTEGER
);

-- Games being scored live (one row per scorer game)
CREATE TABLE IF NOT EXISTS live_games (
  id          TEXT PRIMARY KEY,
  a_id        TEXT NOT NULL DEFAULT '',
  a_name      TEXT NOT NULL,
  a_score     INTEGER NOT NULL DEFAULT 0,
  b_id        TEXT NOT NULL DEFAULT '',
  b_name      TEXT NOT NULL,
  b_score     INTEGER NOT NULL DEFAULT 0,
  period      TEXT NOT NULL DEFAULT '',
  clock       TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'final')),
  updated_at  INTEGER NOT NULL,
  created_by  INTEGER
);
CREATE INDEX IF NOT EXISTS live_games_updated ON live_games(updated_at);

-- Schedules and final scores entered by admins. A game whose kickoff has passed
-- without a score shows up in the admin panel as "needs a score".
CREATE TABLE IF NOT EXISTS schedule_games (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  season      INTEGER NOT NULL,
  week        INTEGER,
  kickoff     INTEGER NOT NULL,            -- unix time
  home_id     TEXT NOT NULL DEFAULT '',
  home_name   TEXT NOT NULL,
  away_id     TEXT NOT NULL DEFAULT '',
  away_name   TEXT NOT NULL,
  round       TEXT NOT NULL DEFAULT '',     -- '' regular season, or Bi-district, Area, Regional...
  district    INTEGER NOT NULL DEFAULT 0,   -- 1 = district game
  note        TEXT NOT NULL DEFAULT '',
  home_score  INTEGER,
  away_score  INTEGER,
  status      TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'final', 'canceled')),
  created_at  INTEGER NOT NULL,
  created_by  INTEGER,
  scored_at   INTEGER,
  scored_by   INTEGER
);
CREATE INDEX IF NOT EXISTS schedule_kickoff ON schedule_games(kickoff);
CREATE INDEX IF NOT EXISTS schedule_teams ON schedule_games(home_id, away_id);
