CREATE TABLE IF NOT EXISTS channels (
  channel_key TEXT PRIMARY KEY,
  channel_id TEXT,
  title TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS videos (
  video_id TEXT PRIMARY KEY,
  video_url TEXT NOT NULL,
  title TEXT,
  description TEXT,
  channel_id TEXT,
  channel_title TEXT,
  published_at TEXT,
  thumbnail_url TEXT,
  workflow_id TEXT,
  status TEXT NOT NULL DEFAULT 'discovered',
  ghost_post_id TEXT,
  ghost_post_url TEXT,
  error TEXT,
  discovered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS artifacts (
  video_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  bytes INTEGER,
  content_type TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (video_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status);
CREATE INDEX IF NOT EXISTS idx_videos_published_at ON videos(published_at);
