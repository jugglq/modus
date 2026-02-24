import { z } from "zod";

const isoTimestampSchema = z.string().min(1);
const idSchema = z.string().min(1);
const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative()
});

export const worldValueSchema = z.union([z.string(), z.number(), z.boolean()]);

export const conversationMessageSchema = z.object({
  id: idSchema,
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: isoTimestampSchema
});

export const conversationSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  title: z.string(),
  createdAt: isoTimestampSchema,
  messageCount: z.number().int().nonnegative()
});

export const projectSchema = z.object({
  id: idSchema,
  prompt: z.string(),
  goal: z.string(),
  scope: z.string(),
  context: z.string(),
  createdAt: isoTimestampSchema
});

export const evidenceSourceTypeSchema = z.enum([
  "user_message",
  "assistant_message",
  "tool_result",
  "mcp_result",
  "manual"
]);

export const evidenceSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  sourceType: evidenceSourceTypeSchema,
  title: z.string(),
  content: z.string(),
  createdAt: isoTimestampSchema,
  conversationId: idSchema.optional(),
  messageId: idSchema.optional(),
  reliability: z.number().min(0).max(1).optional(),
  sourceUrl: z.string().url().optional(),
  toolName: z.string().optional(),
  mcpServer: z.string().optional(),
  metadata: z.record(z.union([z.string(), z.number(), z.boolean()])).optional()
});

export const worldEntitySchema = z.object({
  id: idSchema,
  type: z.string().min(1),
  label: z.string().min(1),
  attributes: z.record(worldValueSchema).optional()
});

export const worldEdgeSchema = z.object({
  id: idSchema,
  type: z.string().min(1),
  from: idSchema,
  to: idSchema,
  label: z.string().optional(),
  attributes: z.record(worldValueSchema).optional()
});

export const worldSnapshotSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  version: z.number().int().positive(),
  createdAt: isoTimestampSchema,
  summary: z.string().optional(),
  entities: z.array(worldEntitySchema),
  edges: z.array(worldEdgeSchema),
  evidenceIds: z.array(idSchema)
});

export const projectResponseSchema = z.object({
  project: projectSchema
});

export const projectListResponseSchema = z.object({
  projects: z.array(projectSchema)
});

export const conversationResponseSchema = z.object({
  conversation: conversationSchema
});

export const conversationMessagesResponseSchema = z.object({
  conversation: conversationSchema,
  messages: z.array(conversationMessageSchema)
});

export const postMessageResponseSchema = z.object({
  projectId: idSchema,
  conversationId: idSchema,
  userMessage: conversationMessageSchema,
  assistantMessage: conversationMessageSchema,
  evidence: z.array(evidenceSchema)
});

export const evidenceListResponseSchema = z.object({
  evidence: z.array(evidenceSchema),
  page: pageSchema
});

export const worldSnapshotResponseSchema = z.object({
  snapshot: worldSnapshotSchema
});

export const errorResponseSchema = z.object({
  error: z.string()
});

export const createProjectInputSchema = z.object({
  prompt: z.string().trim().min(1).max(1_000)
});

export const updateProjectInputSchema = z
  .object({
    prompt: z.string().trim().min(1).max(1_000).optional()
  })
  .refine((value) => value.prompt !== undefined, {
    message: "At least one field is required"
  });

export const createConversationInputSchema = z.object({
  title: z.string().trim().min(1).max(120)
});

export const sendMessageInputSchema = z.object({
  content: z.string().trim().min(1).max(4_000)
});

export const createWorldSnapshotInputSchema = z.object({
  summary: z.string().trim().min(1).max(240).optional(),
  entities: z.array(worldEntitySchema),
  edges: z.array(worldEdgeSchema),
  evidenceIds: z.array(idSchema).optional()
});

export type Project = z.infer<typeof projectSchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type WorldSnapshot = z.infer<typeof worldSnapshotSchema>;

export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;
export type CreateConversationInput = z.infer<typeof createConversationInputSchema>;
export type SendMessageInput = z.infer<typeof sendMessageInputSchema>;
export type CreateWorldSnapshotInput = z.infer<typeof createWorldSnapshotInputSchema>;
