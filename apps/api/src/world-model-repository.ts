import { randomUUID } from "node:crypto";

import type { WorldEdge, WorldEntity, WorldSnapshot } from "@modus/shared-types";
import { Pool } from "pg";

export type WorldSnapshotCreateInput = {
  summary?: string;
  entities: WorldEntity[];
  edges: WorldEdge[];
  evidenceIds?: string[];
};

export type WorldSnapshotListResult = {
  items: WorldSnapshot[];
  total: number;
  limit: number;
  offset: number;
};

export interface WorldModelRepository {
  createSnapshot(projectId: string, input: WorldSnapshotCreateInput): Promise<WorldSnapshot>;
  getLatestSnapshot(projectId: string): Promise<WorldSnapshot | undefined>;
  getSnapshotByVersion(projectId: string, version: number): Promise<WorldSnapshot | undefined>;
  listSnapshots(projectId: string, limit?: number, offset?: number): Promise<WorldSnapshotListResult>;
  deleteByProject(projectId: string): Promise<void>;
  close(): Promise<void>;
}

type Backend = "postgres" | "memory";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;

const normalizeLimit = (value: number | undefined): number => {
  if (value === undefined) {
    return DEFAULT_LIMIT;
  }

  if (value < 1) {
    return 1;
  }

  if (value > MAX_LIMIT) {
    return MAX_LIMIT;
  }

  return value;
};

const normalizeOffset = (value: number | undefined): number => {
  if (value === undefined || value < 0) {
    return 0;
  }

  return value;
};

const parseSnapshotPayload = (value: unknown): { entities: WorldEntity[]; edges: WorldEdge[] } => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { entities: [], edges: [] };
  }

  const payload = value as { entities?: WorldEntity[]; edges?: WorldEdge[] };
  return {
    entities: Array.isArray(payload.entities) ? payload.entities : [],
    edges: Array.isArray(payload.edges) ? payload.edges : []
  };
};

const mapRowToSnapshot = (row: Record<string, unknown>): WorldSnapshot => {
  const payload = parseSnapshotPayload(row.payload);
  const snapshot: WorldSnapshot = {
    id: String(row.id),
    projectId: String(row.project_id),
    version: Number(row.version),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date().toISOString()),
    entities: payload.entities,
    edges: payload.edges,
    evidenceIds: Array.isArray(row.evidence_ids)
      ? row.evidence_ids.filter((item): item is string => typeof item === "string")
      : []
  };

  if (typeof row.summary === "string") {
    snapshot.summary = row.summary;
  }

  return snapshot;
};

class InMemoryWorldModelRepository implements WorldModelRepository {
  private readonly byProject = new Map<string, WorldSnapshot[]>();

  async createSnapshot(projectId: string, input: WorldSnapshotCreateInput): Promise<WorldSnapshot> {
    const snapshots = this.byProject.get(projectId) ?? [];
    const latest = snapshots.at(-1);
    const nextVersion = latest ? latest.version + 1 : 1;

    const snapshot: WorldSnapshot = {
      id: `wld_${randomUUID()}`,
      projectId,
      version: nextVersion,
      createdAt: new Date().toISOString(),
      entities: input.entities,
      edges: input.edges,
      evidenceIds: input.evidenceIds ?? []
    };

    if (input.summary !== undefined) {
      snapshot.summary = input.summary;
    }

    snapshots.push(snapshot);
    this.byProject.set(projectId, snapshots);
    return snapshot;
  }

  async getLatestSnapshot(projectId: string): Promise<WorldSnapshot | undefined> {
    const snapshots = this.byProject.get(projectId) ?? [];
    return snapshots.length > 0 ? snapshots[snapshots.length - 1] : undefined;
  }

  async getSnapshotByVersion(projectId: string, version: number): Promise<WorldSnapshot | undefined> {
    const snapshots = this.byProject.get(projectId) ?? [];
    return snapshots.find((snapshot) => snapshot.version === version);
  }

  async listSnapshots(
    projectId: string,
    limit?: number,
    offset?: number
  ): Promise<WorldSnapshotListResult> {
    const snapshots = this.byProject.get(projectId) ?? [];
    const normalizedLimit = normalizeLimit(limit);
    const normalizedOffset = normalizeOffset(offset);
    const items = snapshots.slice(normalizedOffset, normalizedOffset + normalizedLimit);
    return {
      items,
      total: snapshots.length,
      limit: normalizedLimit,
      offset: normalizedOffset
    };
  }

  async deleteByProject(projectId: string): Promise<void> {
    this.byProject.delete(projectId);
  }

  async close(): Promise<void> {}
}

class PostgresWorldModelRepository implements WorldModelRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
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
    `);
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS idx_world_model_snapshots_project ON world_model_snapshots (project_id);"
    );
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS idx_world_model_snapshots_created ON world_model_snapshots (created_at);"
    );
  }

  async createSnapshot(projectId: string, input: WorldSnapshotCreateInput): Promise<WorldSnapshot> {
    const id = `wld_${randomUUID()}`;
    const payload = {
      entities: input.entities,
      edges: input.edges
    };

    const result = await this.pool.query(
      `
      WITH next_version AS (
        SELECT COALESCE(MAX(version), 0) + 1 AS version
        FROM world_model_snapshots
        WHERE project_id = $1
      )
      INSERT INTO world_model_snapshots (
        id, project_id, version, summary, payload, evidence_ids
      )
      SELECT
        $2, $1, next_version.version, $3, $4::jsonb, $5::text[]
      FROM next_version
      RETURNING *;
      `,
      [
        projectId,
        id,
        input.summary ?? null,
        JSON.stringify(payload),
        input.evidenceIds ?? []
      ]
    );

    return mapRowToSnapshot(result.rows[0] as Record<string, unknown>);
  }

  async getLatestSnapshot(projectId: string): Promise<WorldSnapshot | undefined> {
    const result = await this.pool.query(
      `
      SELECT *
      FROM world_model_snapshots
      WHERE project_id = $1
      ORDER BY version DESC
      LIMIT 1;
      `,
      [projectId]
    );

    if (result.rowCount === 0) {
      return undefined;
    }

    return mapRowToSnapshot(result.rows[0] as Record<string, unknown>);
  }

  async getSnapshotByVersion(projectId: string, version: number): Promise<WorldSnapshot | undefined> {
    const result = await this.pool.query(
      `
      SELECT *
      FROM world_model_snapshots
      WHERE project_id = $1 AND version = $2
      LIMIT 1;
      `,
      [projectId, version]
    );

    if (result.rowCount === 0) {
      return undefined;
    }

    return mapRowToSnapshot(result.rows[0] as Record<string, unknown>);
  }

  async listSnapshots(
    projectId: string,
    limit?: number,
    offset?: number
  ): Promise<WorldSnapshotListResult> {
    const normalizedLimit = normalizeLimit(limit);
    const normalizedOffset = normalizeOffset(offset);

    const totalResult = await this.pool.query(
      "SELECT COUNT(*)::int AS total FROM world_model_snapshots WHERE project_id = $1;",
      [projectId]
    );
    const total = Number((totalResult.rows[0] as { total: number | string }).total);

    const rowsResult = await this.pool.query(
      `
      SELECT *
      FROM world_model_snapshots
      WHERE project_id = $1
      ORDER BY version ASC
      LIMIT $2
      OFFSET $3;
      `,
      [projectId, normalizedLimit, normalizedOffset]
    );

    return {
      items: rowsResult.rows.map((row) => mapRowToSnapshot(row as Record<string, unknown>)),
      total,
      limit: normalizedLimit,
      offset: normalizedOffset
    };
  }

  async deleteByProject(projectId: string): Promise<void> {
    await this.pool.query(
      `
      DELETE FROM world_model_snapshots
      WHERE project_id = $1;
      `,
      [projectId]
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export const createWorldModelRepository = async (
  backend: Backend,
  databaseUrl: string
): Promise<WorldModelRepository> => {
  if (backend === "memory") {
    return new InMemoryWorldModelRepository();
  }

  const repository = new PostgresWorldModelRepository(databaseUrl);
  await repository.init();
  return repository;
};

export const parseWorldModelBackend = (raw: string | undefined): Backend => {
  if (raw === "memory") {
    return "memory";
  }

  return "postgres";
};
