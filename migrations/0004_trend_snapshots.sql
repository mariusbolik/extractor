CREATE TABLE IF NOT EXISTS trend_snapshots (
  source TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  captured_at INTEGER NOT NULL CHECK (captured_at > 0),
  rank INTEGER NOT NULL CHECK (rank > 0),
  metric REAL NOT NULL CHECK (metric >= 0),
  PRIMARY KEY (source, entity_key, captured_at)
);

CREATE INDEX IF NOT EXISTS trend_snapshots_window
  ON trend_snapshots(captured_at, source);
