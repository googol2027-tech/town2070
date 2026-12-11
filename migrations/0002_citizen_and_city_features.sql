-- TOWN 2070 citizen, conversation, feed and civic records.
-- Additive migration. Existing Supabase source data is not modified.
CREATE TABLE IF NOT EXISTS citizen_accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  citizenship_type TEXT NOT NULL DEFAULT 'none',
  citizenship_issued_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT,
  avatar_data_url TEXT
);
CREATE INDEX IF NOT EXISTS idx_citizen_accounts_status ON citizen_accounts(status,citizenship_type);

CREATE TABLE IF NOT EXISTS citizen_attendance (
  account_id TEXT NOT NULL,
  visit_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(account_id,visit_date)
);
CREATE INDEX IF NOT EXISTS idx_citizen_attendance_date ON citizen_attendance(visit_date);

CREATE TABLE IF NOT EXISTS citizen_conversations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_citizen_conversations_account ON citizen_conversations(account_id,created_at);

CREATE TABLE IF NOT EXISTS citizen_conversation_days (
  account_id TEXT NOT NULL,
  conversation_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(account_id,conversation_date)
);

CREATE TABLE IF NOT EXISTS citizen_messages (
  id TEXT PRIMARY KEY,
  recipient_account_id TEXT NOT NULL,
  source_comment_id TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at TEXT,
  sender_type TEXT NOT NULL,
  message_kind TEXT NOT NULL DEFAULT 'message',
  parent_message_id TEXT,
  admin_read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_citizen_messages_recipient ON citizen_messages(recipient_account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_citizen_messages_parent ON citizen_messages(parent_message_id);

CREATE TABLE IF NOT EXISTS citizen_rights_audit (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_type TEXT,
  next_type TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_citizen_rights_audit_account ON citizen_rights_audit(account_id,created_at DESC);

CREATE TABLE IF NOT EXISTS citizen_login_notices (
  id TEXT PRIMARY KEY,
  recipient_account_id TEXT NOT NULL,
  source_comment_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  acknowledged_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_citizen_login_notices_recipient ON citizen_login_notices(recipient_account_id,acknowledged_at,created_at);

CREATE TABLE IF NOT EXISTS citizen_test_progress (
  account_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  day_no INTEGER NOT NULL,
  activity_type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(account_id,stage,day_no,activity_type)
);

CREATE TABLE IF NOT EXISTS citizen_auth_rate_limits (
  rate_key TEXT NOT NULL,
  action TEXT NOT NULL,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(rate_key,action)
);

CREATE TABLE IF NOT EXISTS citizen_signup_guard (
  ip_hash TEXT PRIMARY KEY,
  attempt_window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  violation_window_started_at TEXT NOT NULL,
  violations INTEGER NOT NULL DEFAULT 0,
  last_violation_at TEXT,
  blocked_until TEXT,
  reserved_until TEXT,
  last_registered_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS moderated_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  original_text TEXT NOT NULL,
  visitor_id TEXT,
  citizen_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS chat_moderation (
  visitor_id TEXT PRIMARY KEY,
  violation_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  blocked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS citizen_posts (
  id TEXT PRIMARY KEY,
  citizen_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  slot_start TEXT NOT NULL,
  tag TEXT
);
CREATE INDEX IF NOT EXISTS idx_citizen_posts_created ON citizen_posts(created_at DESC);

CREATE TABLE IF NOT EXISTS citizen_likes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  citizen_name TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  liked_on TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(citizen_name,visitor_id,liked_on)
);
CREATE INDEX IF NOT EXISTS idx_citizen_likes_name_date ON citizen_likes(citizen_name,liked_on);

CREATE TABLE IF NOT EXISTS city_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  slot_start TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS city_feed_schedule (
  id INTEGER PRIMARY KEY CHECK(id=1),
  next_run_at TEXT,
  last_run_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS city_generation_slots (
  id TEXT PRIMARY KEY,
  slot_start TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS town_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  icon TEXT NOT NULL,
  content TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  submission_source TEXT NOT NULL DEFAULT 'admin',
  submitted_by_account_id TEXT,
  submitted_by_nickname TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'approved',
  moderation_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_town_events_published ON town_events(published,created_at DESC);

CREATE TABLE IF NOT EXISTS town_event_reactions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  citizen_name TEXT NOT NULL,
  reaction TEXT NOT NULL,
  comment TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_town_event_reactions_event ON town_event_reactions(event_id,created_at);

CREATE TABLE IF NOT EXISTS citizen_relationships (
  id TEXT PRIMARY KEY,
  from_citizen TEXT NOT NULL,
  to_citizen TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  role TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(from_citizen,to_citizen,relationship_type)
);
