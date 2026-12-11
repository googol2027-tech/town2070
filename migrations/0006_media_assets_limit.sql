CREATE TABLE media_assets_v2 (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','image/gif')),
  data BLOB NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND 1500000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO media_assets_v2(id,content_type,data,byte_length,created_at)
  SELECT id,content_type,data,byte_length,created_at FROM media_assets;
DROP TABLE media_assets;
ALTER TABLE media_assets_v2 RENAME TO media_assets;
CREATE INDEX IF NOT EXISTS idx_media_assets_created_at ON media_assets(created_at);
