ALTER TABLE videos ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN last_failure_type TEXT;
ALTER TABLE videos ADD COLUMN next_retry_at TEXT;

CREATE INDEX IF NOT EXISTS idx_videos_failure_recovery
  ON videos(status, next_retry_at, updated_at);
