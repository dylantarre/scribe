-- A claimed Ghost draft belongs to its human editor. These fields keep that
-- ownership boundary in D1, rather than making the cron mutate the post.
ALTER TABLE videos ADD COLUMN ghost_automation_handoff_at TEXT;
ALTER TABLE videos ADD COLUMN ghost_automation_handoff_reason TEXT;
ALTER TABLE videos ADD COLUMN ghost_last_automation_updated_at TEXT;

CREATE INDEX IF NOT EXISTS idx_videos_ghost_automation_handoff
  ON videos(ghost_automation_handoff_at);
