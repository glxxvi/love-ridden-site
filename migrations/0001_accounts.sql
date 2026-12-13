-- Accounts, sessions, page locks and editable site content for loveridden.com

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name        TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  pw_hash     TEXT NOT NULL,
  pw_salt     TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,   -- 1 = temporary password, ask for a new one at next sign-in
  disabled    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  last_login  INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,             -- SHA-256 of the cookie value; the raw token is never stored
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- Failed sign-in counter, keyed by email and by IP
CREATE TABLE IF NOT EXISTS login_attempts (
  key         TEXT PRIMARY KEY,
  count       INTEGER NOT NULL,
  reset_at    INTEGER NOT NULL
);

-- A lock covers a path and everything under it. level: member = any signed-in account, admin = admins only
CREATE TABLE IF NOT EXISTS locks (
  path        TEXT PRIMARY KEY,
  level       TEXT NOT NULL CHECK (level IN ('member', 'admin')),
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);

-- Editable content (homepage ticker, cards) as JSON blobs
CREATE TABLE IF NOT EXISTS content (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL,
  updated_by  INTEGER
);
