export type ChangeKind = "move" | "replace" | "remove";

export type ChangeOperation = {
  kind: ChangeKind;
  target: string;
  value?: string;
};

export type ConversationRole = "user" | "assistant";

export type ConversationMessage = {
  id: string;
  role: ConversationRole;
  content: string;
  createdAt: string;
};

export type Conversation = {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  messageCount: number;
};

export type EvidenceSourceType =
  | "user_message"
  | "assistant_message"
  | "tool_result"
  | "mcp_result"
  | "manual";

export type EvidenceMetadataValue = string | number | boolean;

export type Evidence = {
  id: string;
  projectId: string;
  sourceType: EvidenceSourceType;
  title: string;
  content: string;
  createdAt: string;
  conversationId?: string;
  messageId?: string;
  reliability?: number;
  sourceUrl?: string;
  toolName?: string;
  mcpServer?: string;
  metadata?: Record<string, EvidenceMetadataValue>;
};

export type EvidenceDraft = {
  sourceType: "tool_result" | "mcp_result";
  title: string;
  content: string;
  reliability?: number;
  sourceUrl?: string;
  toolName?: string;
  mcpServer?: string;
  metadata?: Record<string, EvidenceMetadataValue>;
};

export type Project = {
  id: string;
  prompt: string;
  goal: string;
  scope: string;
  context: string;
  createdAt: string;
};

export type ProjectSummary = {
  prompt: string;
  versionCount: number;
};

export type WorldValue = string | number | boolean;

export type WorldEntity = {
  id: string;
  type: string;
  label: string;
  attributes?: Record<string, WorldValue>;
};

export type WorldEdge = {
  id: string;
  type: string;
  from: string;
  to: string;
  label?: string;
  attributes?: Record<string, WorldValue>;
};

export type WorldSnapshot = {
  id: string;
  projectId: string;
  version: number;
  createdAt: string;
  summary?: string;
  entities: WorldEntity[];
  edges: WorldEdge[];
  evidenceIds: string[];
};
