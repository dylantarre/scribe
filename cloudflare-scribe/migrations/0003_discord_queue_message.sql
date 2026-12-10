ALTER TABLE videos ADD COLUMN discord_queue_message_id TEXT;
CREATE INDEX IF NOT EXISTS idx_videos_discord_queue_message ON videos(discord_queue_message_id);
