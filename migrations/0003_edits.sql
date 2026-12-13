-- Admin edits to school game histories, reviewed and submitted as a batch.
-- draft     -> in the admin's pending batch, not shown anywhere yet
-- submitted -> live on The Wolf Den and the ticker right away; the next build writes it into the repo files
-- synced    -> written into static/wolf-den/data/games/*.json by scripts/sync-edits.mjs
-- discarded -> thrown out before submitting
CREATE TABLE IF NOT EXISTS edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,              -- game_add | game_edit | game_delete
  team TEXT NOT NULL,              -- school id whose history was edited
  payload TEXT NOT NULL,           -- JSON: { game?, match? }
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  source TEXT NOT NULL DEFAULT 'history', -- history | final (from Admin -> Scores)
  created_at INTEGER NOT NULL,
  created_by INTEGER,
  submitted_at INTEGER,
  submitted_by INTEGER,
  synced_at INTEGER
);
CREATE INDEX IF NOT EXISTS edits_status ON edits (status, id);
CREATE INDEX IF NOT EXISTS edits_team ON edits (team, status);
