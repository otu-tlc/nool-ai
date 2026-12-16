-- Ask nool analytics: one row per event. Counts only; never question text, IPs or visitor IDs.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,      -- epoch ms
  kind TEXT NOT NULL,       -- view | agree | chat | mcp | feedback
  path TEXT,
  ref TEXT,                 -- referring site's hostname, or "direct"
  mobile INTEGER,
  outcome TEXT,             -- chat: answered | rate_limited | daily_cap | crisis | error | empty; feedback: up | down
  model TEXT,
  latency_ms INTEGER,
  n_sources INTEGER,
  sources TEXT,             -- JSON array of cited tip sheet titles
  chip TEXT,                -- the Try Asking question, only when used verbatim
  tool TEXT                 -- MCP tool name
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS events_kind_ts ON events(kind, ts);
