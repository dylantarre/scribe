ALTER TABLE videos ADD COLUMN discord_queue_channel_id TEXT;

-- e10eb980-e4fb-455b-a3be-c35b3ad163bc moved transcript announcements at
-- 2026-08-17T17:25:57.802Z. Persist the channel that was configured when each
-- existing queue message was created so editor-credit automation can fail closed.
UPDATE videos
SET discord_queue_channel_id = '1076020499370479696'
WHERE discord_queue_message_id IS NOT NULL
  AND discord_queue_announced_at IS NOT NULL
  AND discord_queue_announced_at <= '2026-08-17 17:25:57';

UPDATE videos
SET discord_queue_channel_id = '1538960288991281292'
WHERE discord_queue_message_id IS NOT NULL
  AND discord_queue_announced_at > '2026-08-17 17:25:57';
