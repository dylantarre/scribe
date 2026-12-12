-- Isolated D1 schema for Lambgoat YouTube -> Facebook native video 30-video test.
-- Completely separate from The Needle Drop's scribe-automation D1 database.

CREATE TABLE IF NOT EXISTS lambgoat_video_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state TEXT NOT NULL CHECK (state IN ('preview', 'live', 'paused', 'completed')) DEFAULT 'preview',
  test_batch_tag TEXT NOT NULL DEFAULT 'lg-yt-fb-30-test-v1',
  max_total_posts INTEGER NOT NULL DEFAULT 30,
  max_daily_posts INTEGER NOT NULL DEFAULT 2,
  min_page_spacing_minutes INTEGER NOT NULL DEFAULT 90,
  consecutive_error_limit INTEGER NOT NULL DEFAULT 2,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  pause_reason TEXT,
  paused_at INTEGER,
  preview_posted_at INTEGER,
  preview_message_ids TEXT,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO lambgoat_video_control (id, state, test_batch_tag, updated_at)
VALUES (1, 'preview', 'lg-yt-fb-30-test-v1', 0);

CREATE TABLE IF NOT EXISTS lambgoat_video_queue (
  video_id TEXT PRIMARY KEY,
  test_batch_tag TEXT NOT NULL,
  queue_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  video_url TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('comment_reaction', 'editorial', 'interview', 'vanflip')),
  duration_seconds REAL NOT NULL,
  youtube_views INTEGER NOT NULL DEFAULT 0,
  youtube_published_at TEXT,
  copyright_verdict TEXT NOT NULL CHECK (copyright_verdict IN ('clear', 'low_risk', 'quarantined', 'rejected')),
  copyright_notes TEXT NOT NULL,
  caption TEXT NOT NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_slot TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'publishing', 'posted', 'failed', 'skipped', 'quarantined')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  workflow_id TEXT,
  kind TEXT,
  facebook_video_id TEXT,
  facebook_post_id TEXT,
  permalink_url TEXT,
  meta_status TEXT,
  meta_status_checked_at INTEGER,
  meta_copyright_flag INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  posted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS lambgoat_video_queue_due
  ON lambgoat_video_queue (status, scheduled_at, queue_order);

CREATE INDEX IF NOT EXISTS lambgoat_video_queue_batch_posted
  ON lambgoat_video_queue (test_batch_tag, status, posted_at);

CREATE TABLE IF NOT EXISTS lambgoat_video_metrics (
  video_id TEXT NOT NULL,
  facebook_video_id TEXT NOT NULL,
  facebook_post_id TEXT,
  test_batch_tag TEXT NOT NULL,
  target_window TEXT NOT NULL CHECK (target_window IN ('24h', '7d', '30d')),
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'complete', 'incomplete')) DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  video_views INTEGER,
  video_views_10s INTEGER,
  video_views_60s INTEGER,
  post_media_views INTEGER,
  post_media_views_unique INTEGER,
  earnings_micro INTEGER,
  earnings_usd REAL,
  reactions INTEGER,
  comments INTEGER,
  shares INTEGER,
  raw_json TEXT,
  collected_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (video_id, target_window)
);

CREATE INDEX IF NOT EXISTS lambgoat_video_metrics_due
  ON lambgoat_video_metrics (status, due_at);
