CREATE TABLE IF NOT EXISTS world_model_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  summary TEXT NULL,
  payload JSONB NOT NULL,
  evidence_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, version)
);

CREATE INDEX IF NOT EXISTS idx_world_model_snapshots_project
  ON world_model_snapshots (project_id);

CREATE INDEX IF NOT EXISTS idx_world_model_snapshots_created
  ON world_model_snapshots (created_at);
