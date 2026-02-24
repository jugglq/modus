import { randomUUID } from "node:crypto";

import type { Evidence, EvidenceMetadataValue, EvidenceSourceType } from "@modus/shared-types";
import { Pool } from "pg";

export type EvidenceCreateInput = {
  sourceType: EvidenceSourceType;
  title: string;
  content: string;
  conversationId?: string;
  messageId?: string;
  reliability?: number;
  sourceUrl?: string;
  toolName?: string;
  mcpServer?: string;
  metadata?: Record<string, EvidenceMetadataValue>;
};

export type EvidenceListQuery = {
  sourceType?: EvidenceSourceType;
  conversationId?: string;
  limit?: number;
  offset?: number;
};

export type EvidenceListResult = {
  items: Evidence[];
  total: number;
  limit: number;
  offset: number;
};

export type EvidenceStats = {
  total: number;
  bySourceType: Record<EvidenceSourceType, number>;
};

export interface EvidenceRepository {
  create(projectId: string, input: EvidenceCreateInput): Promise<Evidence>;
  listByProject(projectId: string, query?: EvidenceListQuery): Promise<EvidenceListResult>;
  getStatsByProject(projectId: string): Promise<EvidenceStats>;
  getById(evidenceId: string): Promise<Evidence | undefined>;
  deleteByProject(projectId: string): Promise<void>;
  close(): Promise<void>;
}

type Backend = "postgres" | "memory";

const DEFAULT_LIMIT = 50;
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
  if (value === undefined) {
    return 0;
  }

  if (value < 0) {
    return 0;
  }

  return value;
};

const emptyStats = (): EvidenceStats => {
  return {
    total: 0,
    bySourceType: {
      user_message: 0,
      assistant_message: 0,
      tool_result: 0,
      mcp_result: 0,
      manual: 0
    }
  };
};

const toIsoString = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "string") {
    return value;
  }

  return new Date().toISOString();
};

const mapRowToEvidence = (row: Record<string, unknown>): Evidence => {
  const evidence: Evidence = {
    id: String(row.id),
    projectId: String(row.project_id),
    sourceType: row.source_type as EvidenceSourceType,
    title: String(row.title),
    content: String(row.content),
    createdAt: toIsoString(row.created_at)
  };

  if (typeof row.conversation_id === "string") {
    evidence.conversationId = row.conversation_id;
  }
  if (typeof row.message_id === "string") {
    evidence.messageId = row.message_id;
  }
  if (typeof row.reliability === "number") {
    evidence.reliability = row.reliability;
  }
  if (typeof row.source_url === "string") {
    evidence.sourceUrl = row.source_url;
  }
  if (typeof row.tool_name === "string") {
    evidence.toolName = row.tool_name;
  }
  if (typeof row.mcp_server === "string") {
    evidence.mcpServer = row.mcp_server;
  }
  if (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)) {
    evidence.metadata = row.metadata as Record<string, EvidenceMetadataValue>;
  }

  return evidence;
};

class InMemoryEvidenceRepository implements EvidenceRepository {
  private readonly items = new Map<string, Evidence>();
  private readonly byProject = new Map<string, string[]>();

  async create(projectId: string, input: EvidenceCreateInput): Promise<Evidence> {
    const evidence: Evidence = {
      id: `evd_${randomUUID()}`,
      projectId,
      sourceType: input.sourceType,
      title: input.title,
      content: input.content,
      createdAt: new Date().toISOString()
    };

    if (input.conversationId !== undefined) {
      evidence.conversationId = input.conversationId;
    }
    if (input.messageId !== undefined) {
      evidence.messageId = input.messageId;
    }
    if (input.reliability !== undefined) {
      evidence.reliability = input.reliability;
    }
    if (input.sourceUrl !== undefined) {
      evidence.sourceUrl = input.sourceUrl;
    }
    if (input.toolName !== undefined) {
      evidence.toolName = input.toolName;
    }
    if (input.mcpServer !== undefined) {
      evidence.mcpServer = input.mcpServer;
    }
    if (input.metadata !== undefined) {
      evidence.metadata = input.metadata;
    }

    this.items.set(evidence.id, evidence);
    const projectEvidenceIds = this.byProject.get(projectId) ?? [];
    projectEvidenceIds.push(evidence.id);
    this.byProject.set(projectId, projectEvidenceIds);
    return evidence;
  }

  async listByProject(projectId: string, query?: EvidenceListQuery): Promise<EvidenceListResult> {
    const projectEvidenceIds = this.byProject.get(projectId) ?? [];
    const sourceType = query?.sourceType;
    const conversationId = query?.conversationId;
    const limit = normalizeLimit(query?.limit);
    const offset = normalizeOffset(query?.offset);

    const filtered = projectEvidenceIds
      .map((id) => this.items.get(id))
      .filter((item): item is Evidence => item !== undefined)
      .filter((item) => (sourceType ? item.sourceType === sourceType : true))
      .filter((item) => (conversationId ? item.conversationId === conversationId : true));

    const items = filtered.slice(offset, offset + limit);

    return {
      items,
      total: filtered.length,
      limit,
      offset
    };
  }

  async getStatsByProject(projectId: string): Promise<EvidenceStats> {
    const stats = emptyStats();
    const projectEvidenceIds = this.byProject.get(projectId) ?? [];

    for (const evidenceId of projectEvidenceIds) {
      const evidence = this.items.get(evidenceId);
      if (!evidence) {
        continue;
      }

      stats.total += 1;
      stats.bySourceType[evidence.sourceType] += 1;
    }

    return stats;
  }

  async getById(evidenceId: string): Promise<Evidence | undefined> {
    return this.items.get(evidenceId);
  }

  async deleteByProject(projectId: string): Promise<void> {
    const ids = this.byProject.get(projectId) ?? [];
    for (const id of ids) {
      this.items.delete(id);
    }

    this.byProject.delete(projectId);
  }

  async close(): Promise<void> {}
}

class PostgresEvidenceRepository implements EvidenceRepository {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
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
    `);
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS idx_evidence_items_project_id ON evidence_items (project_id);"
    );
    await this.pool.query(
      "CREATE INDEX IF NOT EXISTS idx_evidence_items_created_at ON evidence_items (created_at);"
    );
  }

  async create(projectId: string, input: EvidenceCreateInput): Promise<Evidence> {
    const id = `evd_${randomUUID()}`;
    const result = await this.pool.query(
      `
      INSERT INTO evidence_items (
        id, project_id, source_type, title, content,
        conversation_id, message_id, reliability,
        source_url, tool_name, mcp_server, metadata
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8,
        $9, $10, $11, $12
      )
      RETURNING *;
      `,
      [
        id,
        projectId,
        input.sourceType,
        input.title,
        input.content,
        input.conversationId ?? null,
        input.messageId ?? null,
        input.reliability ?? null,
        input.sourceUrl ?? null,
        input.toolName ?? null,
        input.mcpServer ?? null,
        input.metadata ?? null
      ]
    );

    return mapRowToEvidence(result.rows[0] as Record<string, unknown>);
  }

  async listByProject(projectId: string, query?: EvidenceListQuery): Promise<EvidenceListResult> {
    const sourceType = query?.sourceType;
    const conversationId = query?.conversationId;
    const limit = normalizeLimit(query?.limit);
    const offset = normalizeOffset(query?.offset);

    const whereClauses: string[] = ["project_id = $1"];
    const params: unknown[] = [projectId];

    if (sourceType) {
      params.push(sourceType);
      whereClauses.push(`source_type = $${params.length}`);
    }

    if (conversationId) {
      params.push(conversationId);
      whereClauses.push(`conversation_id = $${params.length}`);
    }

    const whereSql = `WHERE ${whereClauses.join(" AND ")}`;

    const totalResult = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM evidence_items ${whereSql};`,
      params
    );
    const total = Number((totalResult.rows[0] as { total: number | string }).total);

    const pagedParams = [...params, limit, offset];
    const pagedResult = await this.pool.query(
      `
      SELECT *
      FROM evidence_items
      ${whereSql}
      ORDER BY created_at ASC
      LIMIT $${pagedParams.length - 1}
      OFFSET $${pagedParams.length};
      `,
      pagedParams
    );

    return {
      items: pagedResult.rows.map((row) => mapRowToEvidence(row as Record<string, unknown>)),
      total,
      limit,
      offset
    };
  }

  async getStatsByProject(projectId: string): Promise<EvidenceStats> {
    const stats = emptyStats();
    const result = await this.pool.query(
      `
      SELECT source_type, COUNT(*)::int AS count
      FROM evidence_items
      WHERE project_id = $1
      GROUP BY source_type;
      `,
      [projectId]
    );

    for (const row of result.rows) {
      const sourceType = row.source_type as EvidenceSourceType;
      const count = Number(row.count as number | string);
      if (sourceType in stats.bySourceType) {
        stats.bySourceType[sourceType] = count;
        stats.total += count;
      }
    }

    return stats;
  }

  async getById(evidenceId: string): Promise<Evidence | undefined> {
    const result = await this.pool.query("SELECT * FROM evidence_items WHERE id = $1;", [evidenceId]);
    if (result.rowCount === 0) {
      return undefined;
    }

    return mapRowToEvidence(result.rows[0] as Record<string, unknown>);
  }

  async deleteByProject(projectId: string): Promise<void> {
    await this.pool.query(
      `
      DELETE FROM evidence_items
      WHERE project_id = $1;
      `,
      [projectId]
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export const createEvidenceRepository = async (
  backend: Backend,
  databaseUrl: string
): Promise<EvidenceRepository> => {
  if (backend === "memory") {
    return new InMemoryEvidenceRepository();
  }

  const repository = new PostgresEvidenceRepository(databaseUrl);
  await repository.init();
  return repository;
};

export const parseEvidenceBackend = (raw: string | undefined): Backend => {
  if (raw === "memory") {
    return "memory";
  }

  return "postgres";
};
