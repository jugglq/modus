import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { AgentRuntime, RuntimeProgressEvent } from "@modus/agent-runtime";
import { createProject } from "@modus/domain-core";
import type {
  ConversationMessage,
  Evidence,
  EvidenceMetadataValue,
  EvidenceSourceType,
  WorldEdge,
  WorldEntity,
  WorldValue
} from "@modus/shared-types";

import type { EvidenceRepository } from "./evidence-repository.js";
import { buildHealthPayload } from "./health.js";
import { readJsonBody, sendJson, sendNoContent } from "./http.js";
import type { ProjectRepository } from "./project-repository.js";
import {
  appendConversationMessage,
  createConversation,
  deleteProjectConversations,
  getConversation,
  listConversationMessages
} from "./store.js";
import type { WorldModelRepository } from "./world-model-repository.js";

const parseStringField = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`invalid_${field}`);
  }

  return value.trim();
};

const parseOptionalStringField = (value: unknown, field: string): string | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`invalid_${field}`);
  }

  return value.trim();
};

const parseEvidenceSourceType = (value: unknown): EvidenceSourceType => {
  if (
    value === "user_message" ||
    value === "assistant_message" ||
    value === "tool_result" ||
    value === "mcp_result" ||
    value === "manual"
  ) {
    return value;
  }

  throw new Error("invalid_sourceType");
};

const parseOptionalReliability = (value: unknown): number | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 1) {
    throw new Error("invalid_reliability");
  }

  return value;
};

const parsePositiveInt = (
  value: string,
  field: string,
  options: { allowZero: boolean }
): number => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`invalid_${field}`);
  }

  if (options.allowZero ? parsed < 0 : parsed <= 0) {
    throw new Error(`invalid_${field}`);
  }

  return parsed;
};

const parseOptionalMetadata = (
  value: unknown
): Record<string, EvidenceMetadataValue> | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_metadata");
  }

  const entries = Object.entries(value);
  const metadata: Record<string, EvidenceMetadataValue> = {};

  for (const [key, entryValue] of entries) {
    if (
      typeof entryValue !== "string" &&
      typeof entryValue !== "number" &&
      typeof entryValue !== "boolean"
    ) {
      throw new Error("invalid_metadata_value");
    }

    metadata[key] = entryValue;
  }

  return metadata;
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return value !== null && typeof value === "object" && !Array.isArray(value);
};

const parseWorldValue = (value: unknown, field: string): WorldValue => {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  throw new Error(`invalid_${field}`);
};

const parseOptionalWorldAttributes = (
  value: unknown,
  field: string
): Record<string, WorldValue> | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!isRecord(value)) {
    throw new Error(`invalid_${field}`);
  }

  const attributes: Record<string, WorldValue> = {};
  for (const [key, raw] of Object.entries(value)) {
    attributes[key] = parseWorldValue(raw, field);
  }

  return attributes;
};

const parseWorldEntity = (value: unknown): WorldEntity => {
  if (!isRecord(value)) {
    throw new Error("invalid_entities");
  }

  const entity: WorldEntity = {
    id: parseStringField(value.id, "entity_id"),
    type: parseStringField(value.type, "entity_type"),
    label: parseStringField(value.label, "entity_label")
  };

  const attributes = parseOptionalWorldAttributes(value.attributes, "entity_attributes");
  if (attributes !== undefined) {
    entity.attributes = attributes;
  }

  return entity;
};

const parseWorldEdge = (value: unknown): WorldEdge => {
  if (!isRecord(value)) {
    throw new Error("invalid_edges");
  }

  const edge: WorldEdge = {
    id: parseStringField(value.id, "edge_id"),
    type: parseStringField(value.type, "edge_type"),
    from: parseStringField(value.from, "edge_from"),
    to: parseStringField(value.to, "edge_to")
  };

  const label = parseOptionalStringField(value.label, "edge_label");
  if (label !== undefined) {
    edge.label = label;
  }

  const attributes = parseOptionalWorldAttributes(value.attributes, "edge_attributes");
  if (attributes !== undefined) {
    edge.attributes = attributes;
  }

  return edge;
};

const parseWorldEntities = (value: unknown): WorldEntity[] => {
  if (!Array.isArray(value)) {
    throw new Error("invalid_entities");
  }

  return value.map((item) => parseWorldEntity(item));
};

const parseWorldEdges = (value: unknown): WorldEdge[] => {
  if (!Array.isArray(value)) {
    throw new Error("invalid_edges");
  }

  return value.map((item) => parseWorldEdge(item));
};

const parseOptionalStringArray = (value: unknown, field: string): string[] | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    throw new Error(`invalid_${field}`);
  }

  return value.map((item) => parseStringField(item, field));
};

const parseProjectPatch = (
  value: unknown
): { prompt?: string; goal?: string; scope?: string; context?: string } => {
  if (!isRecord(value)) {
    throw new Error("invalid_project_patch");
  }

  const prompt = parseOptionalStringField(value.prompt, "prompt");
  const goal = parseOptionalStringField(value.goal, "goal");
  const scope = parseOptionalStringField(value.scope, "scope");
  const context = parseOptionalStringField(value.context, "context");

  if (prompt === undefined && goal === undefined && scope === undefined && context === undefined) {
    throw new Error("invalid_project_patch");
  }

  const patch: { prompt?: string; goal?: string; scope?: string; context?: string } = {};
  if (prompt !== undefined) {
    patch.prompt = prompt;
    patch.goal = prompt;
    patch.scope = prompt;
    patch.context = prompt;
    return patch;
  }

  if (goal !== undefined) {
    patch.goal = goal;
  }
  if (scope !== undefined) {
    patch.scope = scope;
  }
  if (context !== undefined) {
    patch.context = context;
  }

  const fallbackPrompt = goal ?? scope ?? context;
  if (fallbackPrompt !== undefined) {
    patch.prompt = fallbackPrompt;
  }

  return patch;
};

type AppDependencies = {
  projectRepository: ProjectRepository;
  evidenceRepository: EvidenceRepository;
  worldModelRepository: WorldModelRepository;
};

const logApiInfo = (event: string, payload: Record<string, unknown>) => {
  console.log(
    JSON.stringify({
      level: "info",
      event,
      payload,
      ts: new Date().toISOString()
    })
  );
};

type SseWriter = {
  write: (event: string, payload: unknown) => void;
  close: () => void;
  isClosed: () => boolean;
};

const createSseWriter = (req: IncomingMessage, res: ServerResponse): SseWriter => {
  let closed = false;
  const markClosed = () => {
    closed = true;
  };

  req.on("aborted", markClosed);
  req.on("close", markClosed);
  res.on("close", markClosed);

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.writeHead(200);
  res.write(": connected\n\n");

  const write = (event: string, payload: unknown) => {
    if (closed || res.writableEnded) {
      return;
    }

    const serialized = JSON.stringify(payload);
    res.write(`event: ${event}\n`);
    res.write(`data: ${serialized}\n\n`);
  };

  const close = () => {
    if (closed || res.writableEnded) {
      return;
    }
    closed = true;
    res.end();
  };

  return {
    write,
    close,
    isClosed: () => closed || res.writableEnded
  };
};

type ExecuteChatMessageResult = {
  projectId: string;
  conversationId: string;
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
  evidence: Evidence[];
};

type ExecuteChatMessageInput = {
  projectId: string;
  conversationId: string;
  content: string;
  runtime: AgentRuntime;
  dependencies: AppDependencies;
  onRuntimeEvent?: (event: RuntimeProgressEvent) => void;
  onProgress?: (event: string, payload: Record<string, unknown>) => void;
};

const executeChatMessage = async (
  input: ExecuteChatMessageInput
): Promise<ExecuteChatMessageResult> => {
  const { projectId, conversationId, content, runtime, dependencies } = input;
  const project = await dependencies.projectRepository.getById(projectId);
  if (!project) {
    throw new Error("project_not_found");
  }

  if (!getConversation(projectId, conversationId)) {
    throw new Error("conversation_not_found");
  }

  logApiInfo("api.chat.message_received", {
    projectId,
    conversationId,
    contentLength: content.length,
    contentPreview: content.slice(0, 120)
  });

  const userMessage = appendConversationMessage(projectId, conversationId, {
    role: "user",
    content
  });

  if (!userMessage) {
    throw new Error("conversation_not_found");
  }

  const messages = listConversationMessages(projectId, conversationId) ?? [];
  const runtimeResponse = await runtime.respond({
    project,
    conversationId,
    messages,
    ...(input.onRuntimeEvent ? { onEvent: input.onRuntimeEvent } : {})
  });
  const runtimeCompletedPayload = {
    projectId,
    conversationId,
    assistantChars: runtimeResponse.assistantMessage.content.length,
    evidenceDraftCount: runtimeResponse.evidenceDrafts.length,
    toolResultDraftCount: runtimeResponse.evidenceDrafts.filter(
      (item) => item.sourceType === "tool_result"
    ).length,
    mcpResultDraftCount: runtimeResponse.evidenceDrafts.filter(
      (item) => item.sourceType === "mcp_result"
    ).length,
    searchAttempts: runtimeResponse.diagnostics.searchAttempts,
    searchResultCount: runtimeResponse.diagnostics.searchResultCount,
    searchNoResultCount: runtimeResponse.diagnostics.searchNoResultCount,
    searchFailureCount: runtimeResponse.diagnostics.searchFailureCount,
    searchModes: runtimeResponse.diagnostics.searchModes
  };
  logApiInfo("api.chat.runtime_completed", runtimeCompletedPayload);
  input.onProgress?.("chat.runtime_completed", runtimeCompletedPayload);

  const assistantMessage = appendConversationMessage(projectId, conversationId, {
    role: "assistant",
    content: runtimeResponse.assistantMessage.content
  });

  if (!assistantMessage) {
    throw new Error("assistant_message_write_failed");
  }

  const createdEvidence: Evidence[] = [];
  for (const draft of runtimeResponse.evidenceDrafts) {
    const draftInput: {
      sourceType: "tool_result" | "mcp_result";
      title: string;
      content: string;
      conversationId: string;
      messageId: string;
      reliability?: number;
      sourceUrl?: string;
      toolName?: string;
      mcpServer?: string;
      metadata?: Record<string, EvidenceMetadataValue>;
    } = {
      sourceType: draft.sourceType,
      title: draft.title,
      content: draft.content,
      conversationId,
      messageId: assistantMessage.id
    };

    if (draft.reliability !== undefined) {
      draftInput.reliability = draft.reliability;
    }
    if (draft.sourceUrl !== undefined) {
      draftInput.sourceUrl = draft.sourceUrl;
    }
    if (draft.toolName !== undefined) {
      draftInput.toolName = draft.toolName;
    }
    if (draft.mcpServer !== undefined) {
      draftInput.mcpServer = draft.mcpServer;
    }

    if (draft.metadata !== undefined) {
      draftInput.metadata = draft.metadata;
    }

    const draftEvidence = await dependencies.evidenceRepository.create(projectId, draftInput);
    createdEvidence.push(draftEvidence);
  }

  const evidencePersistedPayload = {
    projectId,
    conversationId,
    evidenceCount: createdEvidence.length,
    toolResultCount: createdEvidence.filter((item) => item.sourceType === "tool_result").length,
    mcpResultCount: createdEvidence.filter((item) => item.sourceType === "mcp_result").length
  };
  logApiInfo("api.chat.evidence_persisted", evidencePersistedPayload);
  input.onProgress?.("chat.evidence_persisted", evidencePersistedPayload);

  return {
    projectId,
    conversationId,
    userMessage,
    assistantMessage,
    evidence: createdEvidence
  };
};

const handleRequest = async (
  req: IncomingMessage,
  res: ServerResponse,
  runtime: AgentRuntime,
  dependencies: AppDependencies
) => {
  const method = req.method ?? "GET";
  const parsedUrl = new URL(req.url ?? "/", "http://localhost");
  const pathname = parsedUrl.pathname;

  if (method === "OPTIONS") {
    sendNoContent(res);
    return;
  }

  if (method === "GET" && pathname === "/health") {
    sendJson(res, 200, buildHealthPayload());
    return;
  }

  if (method === "GET" && pathname === "/v1/skills") {
    const skills =
      typeof runtime.listSkills === "function"
        ? runtime.listSkills()
        : [{ id: "general", displayName: "General Assistant" }];
    sendJson(res, 200, { skills });
    return;
  }

  if (method === "POST" && pathname === "/v1/projects") {
    const body = await readJsonBody(req);
    const prompt =
      parseOptionalStringField(isRecord(body) ? body.prompt : undefined, "prompt") ??
      [
        parseOptionalStringField(isRecord(body) ? body.goal : undefined, "goal"),
        parseOptionalStringField(isRecord(body) ? body.scope : undefined, "scope"),
        parseOptionalStringField(isRecord(body) ? body.context : undefined, "context")
      ]
        .filter((item): item is string => typeof item === "string")
        .join(" | ");

    if (prompt.length === 0) {
      throw new Error("invalid_prompt");
    }

    const project = createProject({ prompt });
    const savedProject = await dependencies.projectRepository.create(project);
    sendJson(res, 201, { project: savedProject });
    return;
  }

  if (method === "GET" && pathname === "/v1/projects") {
    const projects = await dependencies.projectRepository.list();
    sendJson(res, 200, { projects });
    return;
  }

  const projectByIdMatch = pathname.match(/^\/v1\/projects\/([^/]+)$/);
  if (method === "GET" && projectByIdMatch) {
    const projectId = projectByIdMatch[1] ?? "";
    const project = await dependencies.projectRepository.getById(projectId);
    if (!project) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    sendJson(res, 200, { project });
    return;
  }

  if (method === "PUT" && projectByIdMatch) {
    const projectId = projectByIdMatch[1] ?? "";
    const body = await readJsonBody(req);
    const patch = parseProjectPatch(body);
    const project = await dependencies.projectRepository.update(projectId, patch);

    if (!project) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    sendJson(res, 200, { project });
    return;
  }

  if (method === "DELETE" && projectByIdMatch) {
    const projectId = projectByIdMatch[1] ?? "";
    const deleted = await dependencies.projectRepository.deleteById(projectId);
    if (!deleted) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    deleteProjectConversations(projectId);
    await dependencies.evidenceRepository.deleteByProject(projectId);
    await dependencies.worldModelRepository.deleteByProject(projectId);
    sendNoContent(res);
    return;
  }

  const createEvidenceMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/evidence$/);
  if (method === "POST" && createEvidenceMatch) {
    const projectId = createEvidenceMatch[1] ?? "";
    const project = await dependencies.projectRepository.getById(projectId);
    if (!project) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    const body = await readJsonBody(req);
    const sourceType = parseEvidenceSourceType(body.sourceType);
    const title = parseStringField(body.title, "title");
    const content = parseStringField(body.content, "content");
    const conversationId = parseOptionalStringField(body.conversationId, "conversationId");
    const messageId = parseOptionalStringField(body.messageId, "messageId");
    const reliability = parseOptionalReliability(body.reliability);
    const sourceUrl = parseOptionalStringField(body.sourceUrl, "sourceUrl");
    const toolName = parseOptionalStringField(body.toolName, "toolName");
    const mcpServer = parseOptionalStringField(body.mcpServer, "mcpServer");
    const metadata = parseOptionalMetadata(body.metadata);

    const evidenceInput: {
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
    } = {
      sourceType,
      title,
      content
    };

    if (conversationId !== undefined) {
      evidenceInput.conversationId = conversationId;
    }

    if (messageId !== undefined) {
      evidenceInput.messageId = messageId;
    }

    if (reliability !== undefined) {
      evidenceInput.reliability = reliability;
    }
    if (sourceUrl !== undefined) {
      evidenceInput.sourceUrl = sourceUrl;
    }
    if (toolName !== undefined) {
      evidenceInput.toolName = toolName;
    }
    if (mcpServer !== undefined) {
      evidenceInput.mcpServer = mcpServer;
    }

    if (metadata !== undefined) {
      evidenceInput.metadata = metadata;
    }

    const evidence = await dependencies.evidenceRepository.create(projectId, evidenceInput);

    sendJson(res, 201, { evidence });
    return;
  }

  const listEvidenceMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/evidence$/);
  if (method === "GET" && listEvidenceMatch) {
    const projectId = listEvidenceMatch[1] ?? "";

    const sourceTypeRaw = parsedUrl.searchParams.get("sourceType");
    const conversationId = parseOptionalStringField(
      parsedUrl.searchParams.get("conversationId") ?? undefined,
      "conversationId"
    );
    const limitRaw = parsedUrl.searchParams.get("limit");
    const offsetRaw = parsedUrl.searchParams.get("offset");

    const limit =
      limitRaw === null ? undefined : parsePositiveInt(limitRaw, "limit", { allowZero: false });
    const offset =
      offsetRaw === null ? undefined : parsePositiveInt(offsetRaw, "offset", { allowZero: true });

    const query: {
      sourceType?: EvidenceSourceType;
      conversationId?: string;
      limit?: number;
      offset?: number;
    } = {};

    if (sourceTypeRaw !== null) {
      query.sourceType = parseEvidenceSourceType(sourceTypeRaw);
    }
    if (conversationId !== undefined) {
      query.conversationId = conversationId;
    }
    if (limit !== undefined) {
      query.limit = limit;
    }
    if (offset !== undefined) {
      query.offset = offset;
    }

    const result = await dependencies.evidenceRepository.listByProject(projectId, query);
    sendJson(res, 200, {
      evidence: result.items,
      page: {
        total: result.total,
        limit: result.limit,
        offset: result.offset
      }
    });
    return;
  }

  const evidenceStatsMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/evidence\/stats$/);
  if (method === "GET" && evidenceStatsMatch) {
    const projectId = evidenceStatsMatch[1] ?? "";

    const stats = await dependencies.evidenceRepository.getStatsByProject(projectId);
    sendJson(res, 200, { stats });
    return;
  }

  const getEvidenceMatch = pathname.match(/^\/v1\/evidence\/([^/]+)$/);
  if (method === "GET" && getEvidenceMatch) {
    const evidenceId = getEvidenceMatch[1] ?? "";
    const evidence = await dependencies.evidenceRepository.getById(evidenceId);
    if (!evidence) {
      sendJson(res, 404, { error: "evidence_not_found" });
      return;
    }

    sendJson(res, 200, { evidence });
    return;
  }

  const createWorldSnapshotMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/world\/snapshots$/);
  if (method === "POST" && createWorldSnapshotMatch) {
    const projectId = createWorldSnapshotMatch[1] ?? "";
    const project = await dependencies.projectRepository.getById(projectId);
    if (!project) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    const body = await readJsonBody(req);
    const summary = parseOptionalStringField(body.summary, "summary");
    const entities = parseWorldEntities(body.entities);
    const edges = parseWorldEdges(body.edges);
    const evidenceIds = parseOptionalStringArray(body.evidenceIds, "evidenceIds");

    const snapshotInput: {
      summary?: string;
      entities: WorldEntity[];
      edges: WorldEdge[];
      evidenceIds?: string[];
    } = {
      entities,
      edges
    };

    if (summary !== undefined) {
      snapshotInput.summary = summary;
    }

    if (evidenceIds !== undefined) {
      snapshotInput.evidenceIds = evidenceIds;
    }

    const snapshot = await dependencies.worldModelRepository.createSnapshot(projectId, snapshotInput);
    sendJson(res, 201, { snapshot });
    return;
  }

  const getLatestWorldSnapshotMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/world\/latest$/);
  if (method === "GET" && getLatestWorldSnapshotMatch) {
    const projectId = getLatestWorldSnapshotMatch[1] ?? "";
    const snapshot = await dependencies.worldModelRepository.getLatestSnapshot(projectId);
    if (!snapshot) {
      sendJson(res, 404, { error: "world_snapshot_not_found" });
      return;
    }

    sendJson(res, 200, { snapshot });
    return;
  }

  const listWorldSnapshotMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/world\/versions$/);
  if (method === "GET" && listWorldSnapshotMatch) {
    const projectId = listWorldSnapshotMatch[1] ?? "";
    const limitRaw = parsedUrl.searchParams.get("limit");
    const offsetRaw = parsedUrl.searchParams.get("offset");

    const limit =
      limitRaw === null ? undefined : parsePositiveInt(limitRaw, "limit", { allowZero: false });
    const offset =
      offsetRaw === null ? undefined : parsePositiveInt(offsetRaw, "offset", { allowZero: true });

    const result = await dependencies.worldModelRepository.listSnapshots(projectId, limit, offset);
    sendJson(res, 200, {
      snapshots: result.items,
      page: {
        total: result.total,
        limit: result.limit,
        offset: result.offset
      }
    });
    return;
  }

  const getWorldSnapshotByVersionMatch = pathname.match(
    /^\/v1\/projects\/([^/]+)\/world\/versions\/([^/]+)$/
  );
  if (method === "GET" && getWorldSnapshotByVersionMatch) {
    const projectId = getWorldSnapshotByVersionMatch[1] ?? "";
    const versionRaw = getWorldSnapshotByVersionMatch[2] ?? "";
    const version = parsePositiveInt(versionRaw, "version", { allowZero: false });

    const snapshot = await dependencies.worldModelRepository.getSnapshotByVersion(projectId, version);
    if (!snapshot) {
      sendJson(res, 404, { error: "world_snapshot_not_found" });
      return;
    }

    sendJson(res, 200, { snapshot });
    return;
  }

  const createConversationMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/conversations$/);
  if (method === "POST" && createConversationMatch) {
    const projectId = createConversationMatch[1] ?? "";
    const project = await dependencies.projectRepository.getById(projectId);
    if (!project) {
      sendJson(res, 404, { error: "project_not_found" });
      return;
    }

    const body = await readJsonBody(req);
    const title = typeof body.title === "string" ? body.title : undefined;
    const conversation = createConversation(projectId, title);

    sendJson(res, 201, { conversation });
    return;
  }

  const postMessageMatch = pathname.match(
    /^\/v1\/projects\/([^/]+)\/conversations\/([^/]+)\/messages$/
  );
  const postMessageStreamMatch = pathname.match(
    /^\/v1\/projects\/([^/]+)\/conversations\/([^/]+)\/messages\/stream$/
  );
  if (method === "POST" && postMessageStreamMatch) {
    const projectId = postMessageStreamMatch[1] ?? "";
    const conversationId = postMessageStreamMatch[2] ?? "";
    const body = await readJsonBody(req);
    const content = parseStringField(body.content, "content");

    const stream = createSseWriter(req, res);
    stream.write("chat.start", {
      projectId,
      conversationId,
      contentLength: content.length,
      contentPreview: content.slice(0, 120)
    });

    try {
      const response = await executeChatMessage({
        projectId,
        conversationId,
        content,
        runtime,
        dependencies,
        onRuntimeEvent: (event) => {
          stream.write(`runtime.${event.type}`, event);
        },
        onProgress: (event, payload) => {
          stream.write(event, payload);
        }
      });

      stream.write("chat.complete", response);
      stream.close();
    } catch (error) {
      const code = error instanceof Error ? error.message : "internal_error";
      stream.write("chat.error", { error: code });
      stream.close();
    }
    return;
  }

  if (method === "POST" && postMessageMatch) {
    const projectId = postMessageMatch[1] ?? "";
    const conversationId = postMessageMatch[2] ?? "";

    const body = await readJsonBody(req);
    const content = parseStringField(body.content, "content");

    const response = await executeChatMessage({
      projectId,
      conversationId,
      content,
      runtime,
      dependencies
    });

    sendJson(res, 200, response);
    return;
  }

  const listMessageMatch = pathname.match(/^\/v1\/projects\/([^/]+)\/conversations\/([^/]+)$/);
  if (method === "GET" && listMessageMatch) {
    const projectId = listMessageMatch[1] ?? "";
    const conversationId = listMessageMatch[2] ?? "";

    const conversation = getConversation(projectId, conversationId);
    if (!conversation) {
      sendJson(res, 404, { error: "conversation_not_found" });
      return;
    }

    const messages = listConversationMessages(projectId, conversationId) ?? [];
    sendJson(res, 200, { conversation, messages });
    return;
  }

  sendJson(res, 404, { error: "not_found" });
};

export const createApiServer = (runtime: AgentRuntime, dependencies: AppDependencies) => {
  return createServer((req, res) => {
    void handleRequest(req, res, runtime, dependencies).catch((error: unknown) => {
      const code = error instanceof Error ? error.message : "internal_error";
      const statusCode = code.startsWith("invalid_") ? 400 : 500;
      const method = req.method ?? "GET";
      const url = req.url ?? "/";

      console.error(
        JSON.stringify({
          level: "error",
          event: "api.request_failed",
          payload: {
            method,
            url,
            statusCode,
            error: code
          },
          ts: new Date().toISOString()
        })
      );

      sendJson(res, statusCode, { error: code });
    });
  });
};
