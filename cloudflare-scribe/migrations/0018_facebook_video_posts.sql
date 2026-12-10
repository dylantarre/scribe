-- Native Facebook Page video posts for videos discovered on the monitored YouTube channels.
-- Replaces the retired Docker-host facebook_reposter (latest_videos.db facebook_reposts).
CREATE TABLE IF NOT EXISTS facebook_video_posts (
  video_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  video_url TEXT NOT NULL,
  channel_title TEXT,
  published_at TEXT,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'publishing', 'posted', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  workflow_id TEXT,
  kind TEXT,
  duration_seconds REAL,
  facebook_video_id TEXT,
  facebook_post_id TEXT,
  permalink_url TEXT,
  last_error TEXT,
  posted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS facebook_video_posts_due ON facebook_video_posts (status, scheduled_at);
