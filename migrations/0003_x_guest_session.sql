CREATE TABLE IF NOT EXISTS x_guest_sessions (
  id TEXT PRIMARY KEY,
  guest_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  blocked_until INTEGER,
  updated_at INTEGER NOT NULL
);
