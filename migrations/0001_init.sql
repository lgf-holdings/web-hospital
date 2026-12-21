CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  email TEXT NOT NULL,
  issue TEXT NOT NULL CHECK (issue IN (
    'My website has a problem',
    'An account was hacked or locked',
    'I lost files or customer data',
    'Something else'
  )),
  details TEXT NOT NULL CHECK (length(details) <= 2000),
  urgency TEXT NOT NULL CHECK (urgency IN ('routine', 'urgent', 'priority')),
  status TEXT NOT NULL CHECK (status IN ('open', 'needs_human', 'in_progress', 'resolved')),
  guidance TEXT NOT NULL,
  specialist_notes TEXT NOT NULL DEFAULT '[]',
  analysis_available INTEGER NOT NULL CHECK (analysis_available IN (0, 1)),
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS support_tickets_queue
  ON support_tickets(status, urgency, created_at);

CREATE INDEX IF NOT EXISTS support_tickets_expiry
  ON support_tickets(expires_at);

CREATE TABLE IF NOT EXISTS support_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0)
);

CREATE INDEX IF NOT EXISTS support_rate_limits_window
  ON support_rate_limits(window_start);
