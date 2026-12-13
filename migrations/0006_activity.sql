-- Everything that changes the sites, newest first in Admin -> Activity (src/activity.js).
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',   -- kept so the entry still reads right if the account is removed
  kind TEXT NOT NULL,                   -- story, photo, page, user, home, ticker, scores, history, live, build, other
  action TEXT NOT NULL,                 -- e.g. story.publish
  summary TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',      -- what it's about: article:12, /pines/some-story/, school id...
  link TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 1          -- repeated edits within 30 minutes are folded into one entry
);
CREATE INDEX IF NOT EXISTS activity_at ON activity (id DESC);
CREATE INDEX IF NOT EXISTS activity_target ON activity (target, id DESC);
CREATE INDEX IF NOT EXISTS activity_kind ON activity (kind, id DESC);
