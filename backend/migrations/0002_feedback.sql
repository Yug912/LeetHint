-- Feedback from the extension's Stats tab (POST /v1/feedback). Apply with:
--   npx wrangler d1 migrations apply leethint --remote
CREATE TABLE IF NOT EXISTS feedback (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  install_id TEXT NOT NULL,
  day        TEXT NOT NULL,             -- YYYY-MM-DD (UTC)
  kind       TEXT NOT NULL,             -- idea | bug | other
  message    TEXT NOT NULL,
  contact    TEXT NOT NULL DEFAULT '',  -- optional email for a reply
  version    TEXT NOT NULL DEFAULT '',  -- extension version
  created    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_by_install ON feedback (install_id, day);
