CREATE TABLE IF NOT EXISTS evidence_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  conversation_id TEXT NULL,
  message_id TEXT NULL,
  reliability DOUBLE PRECISION NULL,
  source_url TEXT NULL,
  tool_name TEXT NULL,
  mcp_server TEXT NULL,
  metadata JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_items_project_id
  ON evidence_items (project_id);

CREATE INDEX IF NOT EXISTS idx_evidence_items_created_at
  ON evidence_items (created_at);
