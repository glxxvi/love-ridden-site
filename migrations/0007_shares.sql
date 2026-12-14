-- Posts sent to social accounts from the site (src/share.js). One row per platform per post.
CREATE TABLE IF NOT EXISTS shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  user_id INTEGER,
  kind TEXT NOT NULL,          -- story | final | live
  ref TEXT NOT NULL,           -- article id, schedule game id or live game id
  platform TEXT NOT NULL,      -- facebook, threads, bluesky, mastodon, x
  status TEXT NOT NULL,        -- posted | failed
  post_url TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS shares_ref ON shares (kind, ref, platform);
CREATE INDEX IF NOT EXISTS shares_at ON shares (id DESC);
