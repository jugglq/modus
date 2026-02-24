ALTER TABLE projects
ADD COLUMN IF NOT EXISTS prompt TEXT NULL;

UPDATE projects
SET prompt = goal
WHERE prompt IS NULL OR btrim(prompt) = '';
