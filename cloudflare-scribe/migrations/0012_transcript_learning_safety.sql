ALTER TABLE transcript_learning_examples ADD COLUMN automatic_learning_eligible INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transcript_learning_examples ADD COLUMN safety_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_transcript_learning_examples_automatic
  ON transcript_learning_examples(automatic_learning_eligible, id);
