import type { z } from "zod";

import {
  type Conversation,
  type CreateConversationInput,
  type CreateProjectInput,
  type CreateWorldSnapshotInput,
  type Evidence,
  type Project,
  type SendMessageInput,
  type UpdateProjectInput,
  type WorldSnapshot,
  conversationMessagesResponseSchema,
  conversationResponseSchema,
  createConversationInputSchema,
  createProjectInputSchema,
  createWorldSnapshotInputSchema,
  evidenceListResponseSchema,
  errorResponseSchema,
  postMessageResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  sendMessageInputSchema,
  updateProjectInputSchema,
  worldSnapshotResponseSchema
} from "@/lib/schemas.js";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";

const withBaseUrl = (path: string) => {
  return `${apiBaseUrl}${path}`;
};

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string) {
    super(code);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const parseErrorCode = (payload: unknown): string => {
  const parsed = errorResponseSchema.safeParse(payload);
  if (!parsed.success) {
    return "request_failed";
  }

  return parsed.data.error;
};

const requestJson = async <TSchema extends z.ZodTypeAny>(
  path: string,
  schema: TSchema,
  init?: RequestInit
): Promise<z.infer<TSchema>> => {
  const response = await fetch(withBaseUrl(path), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init?.headers
    }
  });

  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new ApiError(response.status, parseErrorCode(payload));
  }

  return schema.parse(payload);
};

export const createProject = async (input: CreateProjectInput): Promise<Project> => {
  const validatedInput = createProjectInputSchema.parse(input);
  const payload = await requestJson("/v1/projects", projectResponseSchema, {
    method: "POST",
    body: JSON.stringify(validatedInput)
  });

  return payload.project;
};

export const listProjects = async (): Promise<Project[]> => {
  const payload = await requestJson("/v1/projects", projectListResponseSchema, {
    method: "GET"
  });

  return payload.projects;
};

export const getProject = async (projectId: string): Promise<Project> => {
  const payload = await requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}`,
    projectResponseSchema,
    {
      method: "GET"
    }
  );

  return payload.project;
};

export const updateProject = async (
  projectId: string,
  input: UpdateProjectInput
): Promise<Project> => {
  const validatedInput = updateProjectInputSchema.parse(input);
  const payload = await requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}`,
    projectResponseSchema,
    {
      method: "PUT",
      body: JSON.stringify(validatedInput)
    }
  );

  return payload.project;
};

export const deleteProject = async (projectId: string): Promise<void> => {
  const response = await fetch(withBaseUrl(`/v1/projects/${encodeURIComponent(projectId)}`), {
    method: "DELETE"
  });

  if (response.status === 204) {
    return;
  }

  const payload = (await response.json().catch(() => null)) as unknown;
  throw new ApiError(response.status, parseErrorCode(payload));
};

export const createConversation = async (
  projectId: string,
  input: CreateConversationInput
): Promise<Conversation> => {
  const validatedInput = createConversationInputSchema.parse(input);
  const payload = await requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}/conversations`,
    conversationResponseSchema,
    {
      method: "POST",
      body: JSON.stringify(validatedInput)
    }
  );

  return payload.conversation;
};

export const getConversation = async (projectId: string, conversationId: string) => {
  return requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}`,
    conversationMessagesResponseSchema,
    {
      method: "GET"
    }
  );
};

export const sendMessage = async (
  projectId: string,
  conversationId: string,
  input: SendMessageInput
) => {
  const validatedInput = sendMessageInputSchema.parse(input);
  return requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
    postMessageResponseSchema,
    {
      method: "POST",
      body: JSON.stringify(validatedInput)
    }
  );
};

export type ChatStreamEventName =
  | "chat.start"
  | "runtime.search.start"
  | "runtime.search.complete"
  | "runtime.search.failed"
  | "runtime.search.skip"
  | "runtime.assistant.text_delta"
  | "runtime.assistant.message_completed"
  | "runtime.tool.called"
  | "runtime.tool.output"
  | "chat.runtime_completed"
  | "chat.evidence_persisted"
  | "chat.complete"
  | "chat.error";

export type ChatStreamEvent = {
  event: ChatStreamEventName | string;
  data: unknown;
};

const parseSseEventBlock = (block: string): ChatStreamEvent | null => {
  const lines = block.split("\n");
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
      continue;
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const rawData = dataLines.join("\n");
  let payload: unknown = rawData;
  try {
    payload = JSON.parse(rawData) as unknown;
  } catch {
    payload = rawData;
  }

  return { event: eventName, data: payload };
};

const parseStreamErrorCode = (payload: unknown): string => {
  if (payload && typeof payload === "object" && "error" in payload) {
    const code = (payload as { error?: unknown }).error;
    if (typeof code === "string" && code.trim().length > 0) {
      return code;
    }
  }

  return "stream_failed";
};

export const sendMessageStream = async (
  projectId: string,
  conversationId: string,
  input: SendMessageInput,
  handlers?: {
    onEvent?: (event: ChatStreamEvent) => void;
  }
) => {
  const validatedInput = sendMessageInputSchema.parse(input);
  const response = await fetch(
    withBaseUrl(
      `/v1/projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}/messages/stream`
    ),
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(validatedInput)
    }
  );

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as unknown;
    throw new ApiError(response.status, parseErrorCode(payload));
  }

  if (!response.body) {
    throw new ApiError(500, "missing_stream_body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: z.infer<typeof postMessageResponseSchema> | null = null;

  const handleFrame = (frame: string) => {
    const trimmed = frame.trim();
    if (trimmed.length === 0 || trimmed.startsWith(":")) {
      return;
    }

    const parsedEvent = parseSseEventBlock(frame);
    if (!parsedEvent) {
      return;
    }

    handlers?.onEvent?.(parsedEvent);

    if (parsedEvent.event === "chat.error") {
      throw new ApiError(500, parseStreamErrorCode(parsedEvent.data));
    }

    if (parsedEvent.event === "chat.complete") {
      finalPayload = postMessageResponseSchema.parse(parsedEvent.data);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    let delimiterIndex = buffer.indexOf("\n\n");
    while (delimiterIndex >= 0) {
      const frame = buffer.slice(0, delimiterIndex);
      buffer = buffer.slice(delimiterIndex + 2);
      handleFrame(frame);
      delimiterIndex = buffer.indexOf("\n\n");
    }
  }

  const tail = decoder.decode();
  if (tail.length > 0) {
    buffer += tail;
  }
  if (buffer.trim().length > 0) {
    handleFrame(buffer);
  }

  if (!finalPayload) {
    throw new ApiError(500, "missing_chat_complete_event");
  }

  return finalPayload;
};

export const listEvidence = async (projectId: string): Promise<{ evidence: Evidence[] }> => {
  const payload = await requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}/evidence`,
    evidenceListResponseSchema,
    { method: "GET" }
  );
  return { evidence: payload.evidence };
};

export const getLatestWorldSnapshot = async (projectId: string): Promise<WorldSnapshot | null> => {
  try {
    const payload = await requestJson(
      `/v1/projects/${encodeURIComponent(projectId)}/world/latest`,
      worldSnapshotResponseSchema,
      {
        method: "GET"
      }
    );
    return payload.snapshot;
  } catch (error) {
    if (error instanceof ApiError && error.code === "world_snapshot_not_found") {
      return null;
    }
    throw error;
  }
};

export const createWorldSnapshot = async (
  projectId: string,
  input: CreateWorldSnapshotInput
): Promise<WorldSnapshot> => {
  const validatedInput = createWorldSnapshotInputSchema.parse(input);
  const payload = await requestJson(
    `/v1/projects/${encodeURIComponent(projectId)}/world/snapshots`,
    worldSnapshotResponseSchema,
    {
      method: "POST",
      body: JSON.stringify(validatedInput)
    }
  );
  return payload.snapshot;
};
