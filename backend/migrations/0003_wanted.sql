-- Problems users opened that had no verified hint file yet (POST /v1/wanted).
-- The Mac's pre-fill does these first. Apply with:
--   npx wrangler d1 migrations apply leethint --remote
CREATE TABLE IF NOT EXISTS wanted (
  slug  TEXT PRIMARY KEY,
  first INTEGER NOT NULL,       -- unix ms, first request
  last  INTEGER NOT NULL,       -- unix ms, latest request
  count INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS wanted_by_last ON wanted (last);
