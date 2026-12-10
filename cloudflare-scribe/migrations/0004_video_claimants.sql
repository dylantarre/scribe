CREATE TABLE IF NOT EXISTS video_claimants (
  video_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  ghost_email TEXT NOT NULL,
  ghost_author_added INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (video_id, discord_user_id)
);

CREATE INDEX IF NOT EXISTS idx_video_claimants_video ON video_claimants(video_id);
