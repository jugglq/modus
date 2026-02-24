import type { Conversation, ConversationMessage } from "@modus/shared-types";

type ConversationRecord = {
  conversation: Conversation;
  messages: ConversationMessage[];
};

const conversationsByProject = new Map<string, Map<string, ConversationRecord>>();

const createConversationId = () => {
  return `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

const createMessageId = () => {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

const nowIso = () => {
  return new Date().toISOString();
};

export const createConversation = (projectId: string, title?: string): Conversation => {
  const projectConversations = conversationsByProject.get(projectId) ?? new Map<string, ConversationRecord>();
  const conversation: Conversation = {
    id: createConversationId(),
    projectId,
    title: title?.trim() || "Untitled conversation",
    createdAt: nowIso(),
    messageCount: 0
  };

  projectConversations.set(conversation.id, {
    conversation,
    messages: []
  });
  conversationsByProject.set(projectId, projectConversations);

  return conversation;
};

export const getConversation = (
  projectId: string,
  conversationId: string
): Conversation | undefined => {
  return conversationsByProject.get(projectId)?.get(conversationId)?.conversation;
};

export const listConversationMessages = (
  projectId: string,
  conversationId: string
): ConversationMessage[] | undefined => {
  const record = conversationsByProject.get(projectId)?.get(conversationId);
  if (!record) {
    return undefined;
  }

  return [...record.messages];
};

export const appendConversationMessage = (
  projectId: string,
  conversationId: string,
  message: Omit<ConversationMessage, "id" | "createdAt">
): ConversationMessage | undefined => {
  const record = conversationsByProject.get(projectId)?.get(conversationId);
  if (!record) {
    return undefined;
  }

  const nextMessage: ConversationMessage = {
    id: createMessageId(),
    role: message.role,
    content: message.content,
    createdAt: nowIso()
  };

  record.messages.push(nextMessage);
  record.conversation.messageCount = record.messages.length;

  return nextMessage;
};

export const deleteProjectConversations = (projectId: string): void => {
  conversationsByProject.delete(projectId);
};

export const resetStore = () => {
  conversationsByProject.clear();
};
