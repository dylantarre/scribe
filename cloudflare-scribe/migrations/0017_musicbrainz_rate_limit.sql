CREATE TABLE IF NOT EXISTS musicbrainz_rate_limit (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  available_at_ms INTEGER NOT NULL,
  owner TEXT
);

INSERT OR IGNORE INTO musicbrainz_rate_limit (id, available_at_ms) VALUES (1, 0);
