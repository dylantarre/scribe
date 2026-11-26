CREATE TABLE IF NOT EXISTS instagram_x_publications (
  instagram_media_id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL,
  source_image_url TEXT,
  caption_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  x_media_id TEXT,
  x_post_ids_json TEXT NOT NULL DEFAULT '[]',
  last_error TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_instagram_x_publications_status
  ON instagram_x_publications(status, published_at);

CREATE TABLE IF NOT EXISTS instagram_x_bridge_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  initialized_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
