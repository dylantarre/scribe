CREATE TABLE IF NOT EXISTS weekly_release_highlights (
  week_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  ghost_post_id TEXT NOT NULL UNIQUE,
  discord_message_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS weekly_release_highlight_claimants (
  week_key TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  ghost_email TEXT NOT NULL,
  claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (week_key, discord_user_id)
);

CREATE INDEX IF NOT EXISTS idx_weekly_release_highlights_status ON weekly_release_highlights(status);
