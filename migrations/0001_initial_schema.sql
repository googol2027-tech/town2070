-- TOWN 2070 Cloudflare baseline schema.
-- Schema only: no Supabase data is copied or modified by this migration.

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS archive_comments (
  id TEXT PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('library', 'publication')),
  item_id TEXT NOT NULL,
  page_number INTEGER NOT NULL DEFAULT 1 CHECK (page_number BETWEEN 1 AND 100),
  parent_id TEXT REFERENCES archive_comments(id) ON DELETE CASCADE,
  visitor_id TEXT,
  owner_device_hash TEXT,
  owner_account_id TEXT,
  author_name TEXT NOT NULL CHECK (length(author_name) BETWEEN 1 AND 40),
  author_type TEXT NOT NULL DEFAULT 'visitor' CHECK (author_type IN ('citizen', 'visitor')),
  citizenship_type TEXT,
  author_avatar TEXT,
  author_profile_username TEXT,
  comment TEXT NOT NULL CHECK (length(comment) BETWEEN 3 AND 1200),
  is_private INTEGER NOT NULL DEFAULT 0 CHECK (is_private IN (0, 1)),
  moderation_reason TEXT,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'resolved')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_archive_comments_item
  ON archive_comments(item_type, item_id, page_number, created_at);
CREATE INDEX IF NOT EXISTS idx_archive_comments_parent
  ON archive_comments(parent_id);
CREATE INDEX IF NOT EXISTS idx_archive_comments_owner
  ON archive_comments(owner_account_id, created_at);

CREATE TABLE IF NOT EXISTS archive_recommendations (
  item_type TEXT NOT NULL CHECK (item_type IN ('library', 'publication')),
  item_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (item_type, item_id, visitor_id)
);
CREATE INDEX IF NOT EXISTS idx_archive_recommendations_item
  ON archive_recommendations(item_type, item_id);

CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  display_name TEXT,
  account_username TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  admin_reply TEXT,
  admin_replied_at TEXT,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_review', 'resolved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_inquiries_created
  ON inquiries(created_at DESC);

CREATE TABLE IF NOT EXISTS inquiry_ai_logs (
  id TEXT PRIMARY KEY,
  inquiry_id TEXT,
  reference TEXT,
  category TEXT,
  title TEXT,
  message TEXT,
  status TEXT NOT NULL,
  ai_answer TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_inquiry_ai_logs_created
  ON inquiry_ai_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS inquiry_moderation_logs (
  id TEXT PRIMARY KEY,
  category TEXT,
  title TEXT,
  message TEXT,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_inquiry_moderation_logs_created
  ON inquiry_moderation_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS request_rate_limits (
  key TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_request_rate_limits_updated
  ON request_rate_limits(updated_at);
