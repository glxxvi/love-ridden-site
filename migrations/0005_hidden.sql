-- Pages an admin hid from the live site (admin mode -> Hide / Delete).
-- Visitors get a "not available" page right away; admins still see it with a banner.
-- remove = 1: the next build deletes the story's file from the repo (scripts/sync-articles.mjs) and sets remove = 2.
CREATE TABLE IF NOT EXISTS hidden_pages (
  path TEXT PRIMARY KEY,          -- served path, e.g. /pines/some-story/ for pines.loveridden.com/some-story/
  note TEXT NOT NULL DEFAULT '',
  remove INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  created_by INTEGER
);
