ALTER TABLE citizen_accounts ADD COLUMN avatar_object_key TEXT;

CREATE TABLE IF NOT EXISTS music_tracks (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  category TEXT NOT NULL CHECK (category IN ('homepage','cafe','street','character','new_menu')),
  character_name TEXT,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND 10485760),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_music_tracks_category_order
  ON music_tracks(category, published, sort_order, created_at);
