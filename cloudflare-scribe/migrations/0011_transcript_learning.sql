CREATE TABLE IF NOT EXISTS transcript_learning_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id TEXT NOT NULL UNIQUE,
  ghost_post_id TEXT NOT NULL,
  ghost_updated_at TEXT,
  pipeline_version TEXT NOT NULL,
  scribe_key TEXT NOT NULL,
  human_html_key TEXT NOT NULL,
  human_text_key TEXT NOT NULL,
  comparison_key TEXT NOT NULL,
  eligible INTEGER NOT NULL DEFAULT 0,
  exclusion_reason TEXT,
  original_words INTEGER NOT NULL DEFAULT 0,
  human_words INTEGER NOT NULL DEFAULT 0,
  retained_words INTEGER NOT NULL DEFAULT 0,
  filler_removed_words INTEGER NOT NULL DEFAULT 0,
  corrected_original_words INTEGER NOT NULL DEFAULT 0,
  corrected_human_words INTEGER NOT NULL DEFAULT 0,
  inserted_words INTEGER NOT NULL DEFAULT 0,
  deleted_non_filler_words INTEGER NOT NULL DEFAULT 0,
  word_error_rate REAL NOT NULL DEFAULT 0,
  punctuation_accuracy REAL NOT NULL DEFAULT 0,
  alignment_score REAL NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_transcript_learning_examples_eligible
  ON transcript_learning_examples(eligible, id);

CREATE TABLE IF NOT EXISTS transcript_learning_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  example_id INTEGER NOT NULL,
  change_type TEXT NOT NULL,
  find_text TEXT NOT NULL,
  replace_text TEXT NOT NULL,
  original_words INTEGER NOT NULL DEFAULT 0,
  human_words INTEGER NOT NULL DEFAULT 0,
  safe INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (example_id) REFERENCES transcript_learning_examples(id)
);

CREATE INDEX IF NOT EXISTS idx_transcript_learning_changes_example
  ON transcript_learning_changes(example_id, safe, change_type);

CREATE TABLE IF NOT EXISTS transcript_learning_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  champion_model TEXT NOT NULL,
  champion_rules_through_example_id INTEGER NOT NULL DEFAULT 0,
  previous_champion_model TEXT,
  previous_rules_through_example_id INTEGER,
  proofreader_enabled INTEGER NOT NULL DEFAULT 0,
  last_evaluated_example_id INTEGER NOT NULL DEFAULT 0,
  last_run_id TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transcript_learning_runs (
  run_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  champion_model TEXT NOT NULL,
  challenger_model TEXT NOT NULL,
  champion_rules_through_example_id INTEGER NOT NULL DEFAULT 0,
  challenger_rules_through_example_id INTEGER NOT NULL DEFAULT 0,
  holdout_example_ids TEXT NOT NULL,
  case_count INTEGER NOT NULL DEFAULT 0,
  champion_score REAL,
  challenger_score REAL,
  improvement REAL,
  challenger_win_rate REAL,
  maximum_case_regression REAL,
  safety_violations INTEGER NOT NULL DEFAULT 0,
  promoted INTEGER NOT NULL DEFAULT 0,
  result_key TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_transcript_learning_runs_status
  ON transcript_learning_runs(status, created_at);

CREATE TABLE IF NOT EXISTS transcript_learning_run_cases (
  run_id TEXT NOT NULL,
  example_id INTEGER NOT NULL,
  champion_score REAL NOT NULL,
  challenger_score REAL NOT NULL,
  champion_safety_violations INTEGER NOT NULL DEFAULT 0,
  challenger_safety_violations INTEGER NOT NULL DEFAULT 0,
  result_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (run_id, example_id),
  FOREIGN KEY (run_id) REFERENCES transcript_learning_runs(run_id),
  FOREIGN KEY (example_id) REFERENCES transcript_learning_examples(id)
);
