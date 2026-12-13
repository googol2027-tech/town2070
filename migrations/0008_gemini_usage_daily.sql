-- Daily aggregate-only Gemini usage. No prompt, response, key, or user data is stored.
CREATE TABLE IF NOT EXISTS gemini_usage_daily (
  usage_date TEXT NOT NULL,
  model TEXT NOT NULL,
  feature TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  successes INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  unknown_token_calls INTEGER NOT NULL DEFAULT 0,
  total_latency_ms INTEGER NOT NULL DEFAULT 0,
  last_http_status INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (usage_date, model, feature)
);
CREATE INDEX IF NOT EXISTS idx_gemini_usage_daily_date
  ON gemini_usage_daily(usage_date DESC);
