ALTER TABLE videos ADD COLUMN claim_status TEXT NOT NULL DEFAULT 'unclaimed';
ALTER TABLE videos ADD COLUMN claimed_by_discord_user_id TEXT;
ALTER TABLE videos ADD COLUMN claimed_by_ghost_email TEXT;
ALTER TABLE videos ADD COLUMN claimed_at TEXT;
ALTER TABLE videos ADD COLUMN discord_queue_announced_at TEXT;

CREATE INDEX IF NOT EXISTS idx_videos_claim_queue ON videos(status, claim_status, published_at);
