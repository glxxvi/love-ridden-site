-- PINES articles written in the online editor (Admin -> Editor).
-- Published articles go live on pines.loveridden.com right away (the Worker renders them); the next build writes
-- them into pines/content/stories/ (scripts/sync-articles.mjs) so they become regular PINES pages.
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',   -- draft | published | unpublished | deleted
  title TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',         -- JSON: label, district, summary, author, teams, featured, game, image, template
  html TEXT NOT NULL DEFAULT '',
  css TEXT NOT NULL DEFAULT '',
  publish_at INTEGER,                     -- when it shows (scheduled posts wait until then)
  published_at INTEGER,                   -- first time it went live (slug is fixed after this)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by INTEGER,
  updated_by INTEGER,
  synced_at INTEGER,                      -- last time the build wrote it into the repo
  pending TEXT                            -- edits to a live story, held until "Update" (JSON: title, data, html, css)
);
CREATE INDEX IF NOT EXISTS articles_status ON articles (status, publish_at);

CREATE TABLE IF NOT EXISTS article_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  html TEXT NOT NULL DEFAULT '',
  css TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  created_by INTEGER
);
CREATE INDEX IF NOT EXISTS article_revisions_article ON article_revisions (article_id, id);

-- Photos uploaded in the editor: a 1600px and an 800px WebP, resized in the browser before upload
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER,
  name TEXT NOT NULL DEFAULT '',
  alt TEXT NOT NULL DEFAULT '',
  credit TEXT NOT NULL DEFAULT '',
  w INTEGER, h INTEGER,
  big BLOB NOT NULL,
  small BLOB,
  created_at INTEGER NOT NULL,
  created_by INTEGER
);
CREATE INDEX IF NOT EXISTS media_article ON media (article_id, id);

-- Article templates saved by admins (the built-in ones live in the editor)
CREATE TABLE IF NOT EXISTS article_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  html TEXT NOT NULL DEFAULT '',
  css TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  created_by INTEGER
);
