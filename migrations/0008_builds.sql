-- Automatic site updates (src/builds.js, .github/workflows/site-build.yml).
-- One row per cloud build or rollback. version: the Worker version a build put live; prev_version: the one it replaced
-- (what "Roll back" goes back to).
CREATE TABLE IF NOT EXISTS builds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'update',        -- update | rollback
  status TEXT NOT NULL DEFAULT 'queued',      -- queued | running | done | nothing | failed
  reason TEXT,                                -- auto | manual | rollback
  summary TEXT,                               -- what was waiting when it started: "2 stories, 1 game change"
  requested_by TEXT,
  requested_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  commit_sha TEXT,
  version TEXT,
  prev_version TEXT,
  target INTEGER,                             -- rollback: the build it undid
  run_url TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS builds_time ON builds (requested_at DESC);
