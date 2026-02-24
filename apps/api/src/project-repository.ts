import type { Project } from "@modus/shared-types";
import { Pool } from "pg";

export type ProjectPatch = {
  prompt?: string;
  goal?: string;
  scope?: string;
  context?: string;
};

export interface ProjectRepository {
  create(project: Project): Promise<Project>;
  list(): Promise<Project[]>;
  getById(projectId: string): Promise<Project | undefined>;
  update(projectId: string, patch: ProjectPatch): Promise<Project | undefined>;
  deleteById(projectId: string): Promise<boolean>;
  close(): Promise<void>;
}

type Backend = "postgres" | "memory";

const toIsoString = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "string") {
    return value;
  }

  return new Date().toISOString();
};

const mapRowToProject = (row: Record<string, unknown>): Project => {
  const promptValue =
    typeof row.prompt === "string" && row.prompt.trim().length > 0
      ? row.prompt.trim()
      : String(row.goal);

  return {
    id: String(row.id),
    prompt: promptValue,
    goal: String(row.goal),
    scope: String(row.scope),
    context: String(row.context),
    createdAt: toIsoString(row.created_at)
  };
};

class InMemoryProjectRepository implements ProjectRepository {
  private readonly projects = new Map<string, Project>();

  async create(project: Project): Promise<Project> {
    this.projects.set(project.id, project);
    return project;
  }

  async list(): Promise<Project[]> {
    return [...this.projects.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getById(projectId: string): Promise<Project | undefined> {
    return this.projects.get(projectId);
  }

  async update(projectId: string, patch: ProjectPatch): Promise<Project | undefined> {
    const current = this.projects.get(projectId);
    if (!current) {
      return undefined;
    }

    const nextProject: Project = {
      ...current
    };

    if (patch.goal !== undefined) {
      nextProject.goal = patch.goal;
    }
    if (patch.scope !== undefined) {
      nextProject.scope = patch.scope;
    }
    if (patch.context !== undefined) {
      nextProject.context = patch.context;
    }
    if (patch.prompt !== undefined) {
      nextProject.prompt = patch.prompt;
      nextProject.goal = patch.prompt;
      nextProject.scope = patch.prompt;
      nextProject.context = patch.prompt;
    }

    this.projects.set(projectId, nextProject);
    return nextProject;
  }

  async deleteById(projectId: string): Promise<boolean> {
    return this.projects.delete(projectId);
  }

  async close(): Promise<void> {}
}

class PostgresProjectRepository implements ProjectRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        prompt TEXT NULL,
        goal TEXT NOT NULL,
        scope TEXT NOT NULL,
        context TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );
    `);

    await this.pool.query(
      "ALTER TABLE projects ADD COLUMN IF NOT EXISTS prompt TEXT NULL;"
    );
    await this.pool.query(
      "UPDATE projects SET prompt = goal WHERE prompt IS NULL OR btrim(prompt) = '';"
    );

    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects (created_at);"
    );
  }

  async create(project: Project): Promise<Project> {
    const result = await this.pool.query(
      `
      INSERT INTO projects (
        id, prompt, goal, scope, context, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6
      )
      RETURNING *;
      `,
      [project.id, project.prompt, project.goal, project.scope, project.context, project.createdAt]
    );

    return mapRowToProject(result.rows[0] as Record<string, unknown>);
  }

  async list(): Promise<Project[]> {
    const result = await this.pool.query(
      `
      SELECT *
      FROM projects
      ORDER BY created_at ASC;
      `
    );

    return result.rows.map((row) => mapRowToProject(row as Record<string, unknown>));
  }

  async getById(projectId: string): Promise<Project | undefined> {
    const result = await this.pool.query(
      `
      SELECT *
      FROM projects
      WHERE id = $1
      LIMIT 1;
      `,
      [projectId]
    );

    if (result.rowCount === 0) {
      return undefined;
    }

    return mapRowToProject(result.rows[0] as Record<string, unknown>);
  }

  async update(projectId: string, patch: ProjectPatch): Promise<Project | undefined> {
    const result = await this.pool.query(
      `
      UPDATE projects
      SET
        prompt = COALESCE($2, prompt, goal),
        goal = COALESCE($3, CASE WHEN $2 IS NULL THEN goal ELSE $2 END),
        scope = COALESCE($4, CASE WHEN $2 IS NULL THEN scope ELSE $2 END),
        context = COALESCE($5, CASE WHEN $2 IS NULL THEN context ELSE $2 END)
      WHERE id = $1
      RETURNING *;
      `,
      [projectId, patch.prompt ?? null, patch.goal ?? null, patch.scope ?? null, patch.context ?? null]
    );

    if (result.rowCount === 0) {
      return undefined;
    }

    return mapRowToProject(result.rows[0] as Record<string, unknown>);
  }

  async deleteById(projectId: string): Promise<boolean> {
    const result = await this.pool.query(
      `
      DELETE FROM projects
      WHERE id = $1;
      `,
      [projectId]
    );

    return (result.rowCount ?? 0) > 0;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export const createProjectRepository = async (
  backend: Backend,
  databaseUrl: string
): Promise<ProjectRepository> => {
  if (backend === "memory") {
    return new InMemoryProjectRepository();
  }

  const repository = new PostgresProjectRepository(databaseUrl);
  await repository.init();
  return repository;
};

export const parseProjectBackend = (raw: string | undefined): Backend => {
  if (raw === "memory") {
    return "memory";
  }

  return "postgres";
};
