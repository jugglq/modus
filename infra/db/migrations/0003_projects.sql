CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL,
  scope TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_created_at
  ON projects (created_at);
