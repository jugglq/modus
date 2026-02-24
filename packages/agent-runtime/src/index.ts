import {
  Agent,
  run,
  setDefaultOpenAIClient,
  setOpenAIAPI,
  setTracingDisabled,
  tool
} from "@openai/agents";
import { OpenAI } from "openai";
import { z } from "zod";

import type {
  ChangeOperation,
  ConversationMessage,
  EvidenceDraft,
  Project
} from "@modus/shared-types";
import {
  connectManagedMcpRuntime,
  resolveMcpConfigFromEnv,
  type MCPConfig,
  type ManagedMcpRuntime
} from "./mcp.js";
import {
  createSearchClient,
  resolveSearchConfigFromEnv,
  type SearchConfig,
  type SearchResult
} from "./search.js";
import {
  createSkillManager,
  buildSkillInstructionBlock,
  resolveSkillManagerConfigFromEnv,
  shouldSearchForSkill,
  type SkillManagerConfig,
  type SkillProfile
} from "./skills.js";

export type OpenAIAPIMode = "responses" | "chat_completions";

export type SuggestChangeInput = {
  projectId: string;
  prompt: string;
};

export type ChatInput = {
  project: Project;
  conversationId: string;
  messages: ConversationMessage[];
  onEvent?: (event: RuntimeProgressEvent) => void;
};

export type ChatResponse = {
  assistantMessage: ConversationMessage;
  evidenceDrafts: EvidenceDraft[];
  diagnostics: {
    searchAttempts: number;
    searchResultCount: number;
    searchNoResultCount: number;
    searchFailureCount: number;
    searchModes: string[];
  };
};

export type SearchRunMode = "server_injected" | "agent_tool" | "fallback";

export type RuntimeProgressEvent =
  | {
      type: "search.start";
      projectId: string;
      conversationId: string;
      provider: string;
      mode: SearchRunMode;
      query: string;
      maxResults: number;
    }
  | {
      type: "search.complete";
      projectId: string;
      conversationId: string;
      provider: string;
      mode: SearchRunMode;
      status: "ok" | "no_results";
      resultCount: number;
      topUrls: string[];
    }
  | {
      type: "search.failed";
      projectId: string;
      conversationId: string;
      provider: string;
      mode: SearchRunMode;
      error: string;
    }
  | {
      type: "search.skip";
      projectId: string;
      conversationId: string;
      reason: "provider_disabled" | "agent_tool_mode" | "not_search_intent";
    }
  | {
      type: "assistant.text_delta";
      projectId: string;
      conversationId: string;
      delta: string;
    }
  | {
      type: "assistant.message_completed";
      projectId: string;
      conversationId: string;
      charCount: number;
    }
  | {
      type: "tool.called";
      projectId: string;
      conversationId: string;
      toolName: string;
      toolKind: string;
    }
  | {
      type: "tool.output";
      projectId: string;
      conversationId: string;
      toolName: string;
      outputPreview: string;
    };

type SearchSkipReason = Extract<RuntimeProgressEvent, { type: "search.skip" }>["reason"];

export type AgentRuntimeConfig = {
  apiKey: string;
  model: string;
  baseUrl?: string;
  apiMode: OpenAIAPIMode;
  tracingDisabled: boolean;
  toolsEnabled?: boolean;
  search: SearchConfig;
  mcp?: MCPConfig;
  skillManager?: SkillManagerConfig;
};

const createMessageId = () => {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

const nowIso = () => {
  return new Date().toISOString();
};

const isOpenAIHost = (baseUrl: string | undefined) => {
  if (!baseUrl) {
    return true;
  }

  return baseUrl.includes("api.openai.com");
};

const parseApiMode = (raw: string | undefined): OpenAIAPIMode => {
  if (raw === "responses" || raw === "chat_completions") {
    return raw;
  }

  return "responses";
};

const parseTracingDisabled = (raw: string | undefined, baseUrl: string | undefined): boolean => {
  if (raw === "1" || raw === "true") {
    return true;
  }

  if (raw === "0" || raw === "false") {
    return false;
  }

  return !isOpenAIHost(baseUrl);
};

const parseOptionalBoolean = (raw: string | undefined, fieldName: string): boolean | undefined => {
  if (!raw || raw.trim().length === 0) {
    return undefined;
  }

  if (raw === "1" || raw === "true") {
    return true;
  }

  if (raw === "0" || raw === "false") {
    return false;
  }

  throw new Error(`invalid_${fieldName}`);
};

const resolveConfigFromEnv = (): AgentRuntimeConfig => {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("missing_openai_api_key");
  }

  const baseUrl = process.env.OPENAI_BASE_URL?.trim();
  const apiMode = parseApiMode(process.env.OPENAI_API_MODE?.trim());
  const tracingDisabled = parseTracingDisabled(
    process.env.OPENAI_AGENTS_DISABLE_TRACING?.trim(),
    baseUrl
  );
  const toolsEnabledOverride = parseOptionalBoolean(
    process.env.OPENAI_AGENTS_ENABLE_TOOLS?.trim(),
    "openai_agents_enable_tools"
  );
  const toolsEnabled = toolsEnabledOverride ?? isOpenAIHost(baseUrl);

  const config: AgentRuntimeConfig = {
    apiKey,
    model: process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini",
    apiMode,
    tracingDisabled,
    toolsEnabled,
    search: resolveSearchConfigFromEnv(),
    mcp: resolveMcpConfigFromEnv(),
    skillManager: resolveSkillManagerConfigFromEnv()
  };

  if (baseUrl) {
    config.baseUrl = baseUrl;
  }

  return config;
};

export interface AgentRuntime {
  suggestChange(input: SuggestChangeInput): Promise<ChangeOperation>;
  respond(input: ChatInput): Promise<ChatResponse>;
  listSkills?(): Array<{ id: string; displayName: string }>;
  close?(): Promise<void>;
}

export class OpenAIAgentsRuntime implements AgentRuntime {
  private readonly config: Required<Omit<AgentRuntimeConfig, "baseUrl">> & {
    baseUrl?: string;
  };
  private readonly searchClient;
  private readonly skillManager;
  private mcpRuntimePromise?: ReturnType<typeof connectManagedMcpRuntime>;

  private logInfo = (event: string, payload: Record<string, unknown>) => {
    console.log(
      JSON.stringify({
        level: "info",
        event,
        payload,
        ts: nowIso()
      })
    );
  };

  private logError = (event: string, payload: Record<string, unknown>) => {
    console.error(
      JSON.stringify({
        level: "error",
        event,
        payload,
        ts: nowIso()
      })
    );
  };

  constructor(config: AgentRuntimeConfig) {
    this.config = {
      ...config,
      toolsEnabled: config.toolsEnabled ?? true,
      mcp: config.mcp ?? { servers: [], connectTimeoutMs: 15_000 },
      skillManager: config.skillManager ?? {
        autoMinScore: 2,
        customProfiles: []
      }
    };
    this.searchClient = createSearchClient(config.search);
    this.skillManager = createSkillManager(this.config.skillManager);

    const client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl
    });

    const typedSetDefaultClient = setDefaultOpenAIClient as (client: unknown) => void;
    typedSetDefaultClient(client);
    setOpenAIAPI(config.apiMode);
    setTracingDisabled(config.tracingDisabled);
  }

  async close(): Promise<void> {
    if (!this.mcpRuntimePromise) {
      return;
    }

    const runtime = await this.mcpRuntimePromise.catch(() => null);
    if (!runtime) {
      return;
    }

    await runtime.close();
  }

  listSkills(): Array<{ id: string; displayName: string }> {
    return this.skillManager.listProfiles().map((profile) => ({
      id: profile.id,
      displayName: profile.displayName
    }));
  }

  private buildSearchEvidenceDrafts = (
    query: string,
    results: Awaited<ReturnType<typeof this.searchClient.search>>
  ): EvidenceDraft[] => {
    const drafts: EvidenceDraft[] = [];

    for (const [index, result] of results.entries()) {
      const evidenceDraft: EvidenceDraft = {
        sourceType: "tool_result",
        title: result.title,
        content: result.snippet,
        sourceUrl: result.url,
        toolName: "search_web",
        metadata: {
          provider: result.provider,
          query,
          rank: index + 1
        }
      };

      if (typeof result.score === "number") {
        evidenceDraft.reliability = Math.min(Math.max(result.score, 0), 1);
      }

      drafts.push(evidenceDraft);
    }

    return drafts;
  };

  private buildSearchContext = (
    results: Awaited<ReturnType<typeof this.searchClient.search>>
  ): string => {
    if (results.length === 0) {
      return "No external search results found.";
    }

    return results
      .map((result, index) => {
        return `[${index + 1}] ${result.title}\nURL: ${result.url}\nSnippet: ${result.snippet}`;
      })
      .join("\n\n");
  };

  private shouldFallbackForToolCompatibility = (error: unknown): boolean => {
    if (!(error instanceof Error)) {
      return false;
    }

    const message = error.message.toLowerCase();
    return message.includes("400 status code") || message.includes("tool");
  };

  private shouldCollectSearchEvidence = (message: string, skillProfile: SkillProfile): boolean => {
    if (shouldSearchForSkill(skillProfile, message)) {
      return true;
    }

    const normalized = message.trim();
    if (normalized.length < 4) {
      return false;
    }

    return /(search|搜|最新|对比|价格|评测|新闻|行情|weather|stock|官网|来源)/i.test(normalized);
  };

  private runSearchWithLogging = async (input: {
    query: string;
    mode: SearchRunMode;
    projectId: string;
    conversationId: string;
    maxResults?: number;
    onEvent?: (event: RuntimeProgressEvent) => void;
  }): Promise<{ results: SearchResult[]; failed: boolean }> => {
    const searchStartEvent: RuntimeProgressEvent = {
      type: "search.start",
      projectId: input.projectId,
      conversationId: input.conversationId,
      provider: this.searchClient.provider,
      mode: input.mode,
      query: input.query.slice(0, 200),
      maxResults: input.maxResults ?? this.searchClient.maxResults
    };
    this.logInfo("runtime.search.start", {
      projectId: input.projectId,
      conversationId: input.conversationId,
      provider: this.searchClient.provider,
      mode: input.mode,
      query: input.query.slice(0, 200),
      maxResults: input.maxResults ?? this.searchClient.maxResults
    });
    input.onEvent?.(searchStartEvent);

    try {
      const results = await this.searchClient.search(input.query, input.maxResults);
      const searchCompleteEvent: RuntimeProgressEvent = {
        type: "search.complete",
        projectId: input.projectId,
        conversationId: input.conversationId,
        provider: this.searchClient.provider,
        mode: input.mode,
        status: results.length > 0 ? "ok" : "no_results",
        resultCount: results.length,
        topUrls: results.slice(0, 3).map((row) => row.url)
      };
      this.logInfo("runtime.search.complete", {
        projectId: input.projectId,
        conversationId: input.conversationId,
        provider: this.searchClient.provider,
        mode: input.mode,
        status: results.length > 0 ? "ok" : "no_results",
        resultCount: results.length,
        topUrls: results.slice(0, 3).map((row) => row.url)
      });
      input.onEvent?.(searchCompleteEvent);
      return { results, failed: false };
    } catch (error) {
      const searchErrorMessage = error instanceof Error ? error.message : "search_failed";
      const searchFailedEvent: RuntimeProgressEvent = {
        type: "search.failed",
        projectId: input.projectId,
        conversationId: input.conversationId,
        provider: this.searchClient.provider,
        mode: input.mode,
        error: searchErrorMessage
      };
      this.logError("runtime.search.failed", {
        projectId: input.projectId,
        conversationId: input.conversationId,
        provider: this.searchClient.provider,
        mode: input.mode,
        error: searchErrorMessage
      });
      input.onEvent?.(searchFailedEvent);
      return { results: [], failed: true };
    }
  };

  private normalizeEvidenceContent = (value: unknown): string => {
    if (typeof value === "string") {
      return value;
    }

    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };

  private extractTextDeltaFromStreamEvent = (event: unknown): string | null => {
    if (!event || typeof event !== "object") {
      return null;
    }

    const typed = event as { type?: unknown; delta?: unknown };
    if (typeof typed.delta !== "string" || typed.delta.length === 0) {
      return null;
    }

    if (typed.type === "output_text_delta" || typed.type === "response.output_text.delta") {
      return typed.delta;
    }

    return null;
  };

  private inferToolInfoFromRunItem = (
    item: unknown
  ): { toolName: string; toolKind: string; outputPreview?: string } | null => {
    if (!item || typeof item !== "object") {
      return null;
    }

    const rawItem = (item as { rawItem?: unknown }).rawItem;
    if (!rawItem || typeof rawItem !== "object") {
      return null;
    }

    const typedRaw = rawItem as {
      type?: unknown;
      name?: unknown;
      callId?: unknown;
      output?: unknown;
      action?: unknown;
    };

    const toolKind = typeof typedRaw.type === "string" ? typedRaw.type : "unknown_tool";
    const byName = typeof typedRaw.name === "string" ? typedRaw.name : undefined;
    const byCallId = typeof typedRaw.callId === "string" ? typedRaw.callId : undefined;
    const toolName = byName ?? byCallId ?? toolKind;

    let outputPreview: string | undefined;
    if ("output" in typedRaw && typedRaw.output !== undefined) {
      outputPreview = this.normalizeEvidenceContent(typedRaw.output).slice(0, 180);
    } else if ("action" in typedRaw && typedRaw.action !== undefined) {
      outputPreview = this.normalizeEvidenceContent(typedRaw.action).slice(0, 180);
    }

    return outputPreview !== undefined
      ? { toolName, toolKind, outputPreview }
      : { toolName, toolKind };
  };

  private shouldFallbackToNonStreamRun = (error: unknown): boolean => {
    if (!(error instanceof Error)) {
      return false;
    }

    const message = error.message.toLowerCase();
    return (
      message.includes("stream") ||
      message.includes("unsupported") ||
      message.includes("not support") ||
      message.includes("does not support")
    );
  };

  private chunkTextForPlayback = (value: string, chunkSize = 24): string[] => {
    if (value.length <= chunkSize) {
      return [value];
    }

    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += chunkSize) {
      chunks.push(value.slice(i, i + chunkSize));
    }

    return chunks;
  };

  private runAgentWithStreaming = async (input: {
    agent: Agent;
    prompt: string;
    maxTurns: number;
    projectId: string;
    conversationId: string;
    onEvent?: (event: RuntimeProgressEvent) => void;
  }): Promise<{ finalOutput: unknown; newItems?: unknown[] }> => {
    try {
      const streamResult = await run(input.agent, input.prompt, {
        maxTurns: input.maxTurns,
        stream: true
      });
      let sawTextDelta = false;

      for await (const streamEvent of streamResult) {
        if (streamEvent.type === "raw_model_stream_event") {
          const delta = this.extractTextDeltaFromStreamEvent(streamEvent.data);
          if (delta) {
            sawTextDelta = true;
            input.onEvent?.({
              type: "assistant.text_delta",
              projectId: input.projectId,
              conversationId: input.conversationId,
              delta
            });
          }
          continue;
        }

        if (streamEvent.type === "run_item_stream_event") {
          const toolInfo = this.inferToolInfoFromRunItem(streamEvent.item);
          if (!toolInfo) {
            continue;
          }

          if (streamEvent.name === "tool_called") {
            input.onEvent?.({
              type: "tool.called",
              projectId: input.projectId,
              conversationId: input.conversationId,
              toolName: toolInfo.toolName,
              toolKind: toolInfo.toolKind
            });
            continue;
          }

          if (streamEvent.name === "tool_output") {
            input.onEvent?.({
              type: "tool.output",
              projectId: input.projectId,
              conversationId: input.conversationId,
              toolName: toolInfo.toolName,
              outputPreview: toolInfo.outputPreview ?? ""
            });
          }
        }
      }

      await streamResult.completed;
      const finalOutputText =
        typeof streamResult.finalOutput === "string"
          ? streamResult.finalOutput
          : JSON.stringify(streamResult.finalOutput);
      if (!sawTextDelta) {
        for (const chunk of this.chunkTextForPlayback(finalOutputText)) {
          if (chunk.length === 0) {
            continue;
          }
          input.onEvent?.({
            type: "assistant.text_delta",
            projectId: input.projectId,
            conversationId: input.conversationId,
            delta: chunk
          });
        }
      }
      input.onEvent?.({
        type: "assistant.message_completed",
        projectId: input.projectId,
        conversationId: input.conversationId,
        charCount: finalOutputText.length
      });

      return streamResult as unknown as { finalOutput: unknown; newItems?: unknown[] };
    } catch (error) {
      if (!this.shouldFallbackToNonStreamRun(error)) {
        throw error;
      }

      this.logInfo("runtime.chat.stream_fallback_non_stream", {
        projectId: input.projectId,
        conversationId: input.conversationId,
        reason: error instanceof Error ? error.message : "stream_failed"
      });

      const nonStreamResult = await run(input.agent, input.prompt, {
        maxTurns: input.maxTurns
      });

      const finalOutputText =
        typeof nonStreamResult.finalOutput === "string"
          ? nonStreamResult.finalOutput
          : JSON.stringify(nonStreamResult.finalOutput);
      for (const chunk of this.chunkTextForPlayback(finalOutputText)) {
        if (chunk.length === 0) {
          continue;
        }
        input.onEvent?.({
          type: "assistant.text_delta",
          projectId: input.projectId,
          conversationId: input.conversationId,
          delta: chunk
        });
      }
      input.onEvent?.({
        type: "assistant.message_completed",
        projectId: input.projectId,
        conversationId: input.conversationId,
        charCount: finalOutputText.length
      });

      return nonStreamResult as unknown as { finalOutput: unknown; newItems?: unknown[] };
    }
  };

  private collectMcpEvidenceDrafts = (
    runResult: unknown,
    toolToServerMap: Map<string, string>,
    evidenceDrafts: EvidenceDraft[]
  ) => {
    if (toolToServerMap.size === 0) {
      return;
    }

    const result = runResult as {
      newItems?: Array<{ rawItem?: { type?: string; name?: string; output?: unknown } }>;
    };
    const rows = result.newItems ?? [];

    for (const row of rows) {
      const rawItem = row.rawItem;
      if (!rawItem || rawItem.type !== "function_call_result") {
        continue;
      }

      const toolName = rawItem.name;
      if (!toolName) {
        continue;
      }

      const mcpServer = toolToServerMap.get(toolName);
      if (!mcpServer) {
        continue;
      }

      evidenceDrafts.push({
        sourceType: "mcp_result",
        title: `${mcpServer}:${toolName}`,
        content: this.normalizeEvidenceContent(rawItem.output).slice(0, 4_000),
        toolName,
        mcpServer,
        metadata: {
          server: mcpServer
        }
      });
    }
  };

  private ensureMcpRuntime = async () => {
    if (this.config.mcp.servers.length === 0) {
      return null;
    }

    if (!this.mcpRuntimePromise) {
      this.mcpRuntimePromise = connectManagedMcpRuntime(this.config.mcp);
    }

    return this.mcpRuntimePromise;
  };

  async suggestChange(input: SuggestChangeInput): Promise<ChangeOperation> {
    return {
      kind: "replace",
      target: "scope",
      value: `from_prompt:${input.prompt.slice(0, 32)}`
    };
  }

  async respond(input: ChatInput): Promise<ChatResponse> {
    const evidenceDrafts: EvidenceDraft[] = [];
    const latestUserMessage = [...input.messages].reverse().find((message) => message.role === "user");
    const skillSelectionInput: { project: Project; latestUserMessage?: string } = {
      project: input.project
    };
    if (latestUserMessage?.content) {
      skillSelectionInput.latestUserMessage = latestUserMessage.content;
    }
    const skillProfile = this.skillManager.selectProfile(skillSelectionInput);
    const skillInstruction = buildSkillInstructionBlock(skillProfile);
    this.logInfo("runtime.chat.start", {
      projectId: input.project.id,
      conversationId: input.conversationId,
      messageCount: input.messages.length,
      selectedSkillId: skillProfile.id,
      searchProvider: this.searchClient.provider,
      toolsEnabled: this.config.toolsEnabled
    });

    const history = input.messages
      .map((message) => `${message.role.toUpperCase()}: ${message.content}`)
      .join("\n");
    const projectPrompt = input.project.prompt?.trim().length
      ? input.project.prompt.trim()
      : `${input.project.goal} ${input.project.scope} ${input.project.context}`.trim();
    const searchModes = new Set<string>();
    let searchAttempts = 0;
    let searchResultCount = 0;
    let searchNoResultCount = 0;
    let searchFailureCount = 0;

    const trackedSearch = async (params: {
      query: string;
      mode: SearchRunMode;
      projectId: string;
      conversationId: string;
      maxResults?: number;
    }) => {
      searchAttempts += 1;
      searchModes.add(params.mode);
      const outcome = await this.runSearchWithLogging({
        ...params,
        ...(input.onEvent ? { onEvent: input.onEvent } : {})
      });
      searchResultCount += outcome.results.length;
      if (outcome.results.length === 0) {
        searchNoResultCount += 1;
      }
      if (outcome.failed) {
        searchFailureCount += 1;
      }
      return outcome.results;
    };
    const searchProviderEnabled = this.searchClient.provider !== "disabled";
    let mcpRuntime: ManagedMcpRuntime | null = null;
    if (this.config.toolsEnabled && this.config.mcp.servers.length > 0) {
      try {
        mcpRuntime = await this.ensureMcpRuntime();
      } catch (error) {
        this.logError("runtime.mcp_connect_failed", {
          error: error instanceof Error ? error.message : "mcp_connect_failed"
        });
      }
    }

    const hasMcpTools = Boolean(mcpRuntime && mcpRuntime.activeServers.length > 0);
    const canUseAgentTools = this.config.toolsEnabled && (searchProviderEnabled || hasMcpTools);
    let injectedSearchContext = "";

    if (
      searchProviderEnabled &&
      !canUseAgentTools &&
      latestUserMessage &&
      this.shouldCollectSearchEvidence(latestUserMessage.content, skillProfile)
    ) {
      const searchResults = await trackedSearch({
        query: latestUserMessage.content,
        mode: "server_injected",
        projectId: input.project.id,
        conversationId: input.conversationId
      });
      evidenceDrafts.push(...this.buildSearchEvidenceDrafts(latestUserMessage.content, searchResults));
      injectedSearchContext = this.buildSearchContext(searchResults);
    } else {
      const searchSkipReason: SearchSkipReason = !searchProviderEnabled
        ? "provider_disabled"
        : canUseAgentTools
          ? "agent_tool_mode"
          : "not_search_intent";
      this.logInfo("runtime.search.skip", {
        projectId: input.project.id,
        conversationId: input.conversationId,
        reason: searchSkipReason
      });
      input.onEvent?.({
        type: "search.skip",
        projectId: input.project.id,
        conversationId: input.conversationId,
        reason: searchSkipReason
      });
    }

    const searchTool = tool({
      name: "search_web",
      description:
        "Search public web pages for fresh, externally verifiable information and return sources.",
      parameters: z.object({
        query: z.string().min(1),
        maxResults: z.number().int().positive().max(10).optional()
      }),
      execute: async (toolInput) => {
        const searchInput: {
          query: string;
          mode: "agent_tool";
          projectId: string;
          conversationId: string;
          maxResults?: number;
        } = {
          query: toolInput.query,
          mode: "agent_tool",
          projectId: input.project.id,
          conversationId: input.conversationId
        };
        if (toolInput.maxResults !== undefined) {
          searchInput.maxResults = toolInput.maxResults;
        }

        const searchResults = await trackedSearch(searchInput);
        evidenceDrafts.push(...this.buildSearchEvidenceDrafts(toolInput.query, searchResults));

        return {
          provider: this.searchClient.provider,
          query: toolInput.query,
          count: searchResults.length,
          results: searchResults.map((result, index) => ({
            rank: index + 1,
            title: result.title,
            url: result.url,
            snippet: result.snippet
          }))
        };
      }
    });

    const agent = new Agent({
      name: "Project Chat Agent",
      model: this.config.model,
      tools: canUseAgentTools && searchProviderEnabled ? [searchTool] : [],
      mcpServers: canUseAgentTools && mcpRuntime ? mcpRuntime.activeServers : [],
      instructions: [
        "You are an assistant for a structured Project workspace.",
        "Reply concisely and stay aligned with the Project prompt.",
        skillInstruction,
        canUseAgentTools
          ? "When the user asks for factual, current, comparative, or market information, use search_web first before concluding."
          : "If external search evidence is provided in context, rely on it and cite source URLs in your reply.",
        "Cite source URLs whenever external evidence is available.",
        `Project prompt: ${projectPrompt}`
      ].join("\n")
    });

    const prompt = [
      `Conversation ID: ${input.conversationId}`,
      `Conversation so far:\n${history}`,
      injectedSearchContext.length > 0
        ? `External search evidence (server collected):\n${injectedSearchContext}`
        : undefined,
      "Reply to the latest user message."
    ]
      .filter((line): line is string => typeof line === "string")
      .join("\n\n");

    let result: { finalOutput: unknown; newItems?: unknown[] };
    try {
      result = await this.runAgentWithStreaming({
        agent,
        prompt,
        maxTurns: canUseAgentTools ? 8 : 4,
        projectId: input.project.id,
        conversationId: input.conversationId,
        ...(input.onEvent ? { onEvent: input.onEvent } : {})
      });
      if (mcpRuntime) {
        this.collectMcpEvidenceDrafts(result, mcpRuntime.toolNameToServerName, evidenceDrafts);
      }
    } catch (error) {
      if (!(canUseAgentTools && searchProviderEnabled && latestUserMessage)) {
        throw error;
      }

      if (!this.shouldFallbackForToolCompatibility(error)) {
        throw error;
      }

      const fallbackSearchResults = this.shouldCollectSearchEvidence(
        latestUserMessage.content,
        skillProfile
      )
        ? await trackedSearch({
            query: latestUserMessage.content,
            mode: "fallback",
            projectId: input.project.id,
            conversationId: input.conversationId
          })
        : [];
      if (fallbackSearchResults.length > 0) {
        evidenceDrafts.push(
          ...this.buildSearchEvidenceDrafts(latestUserMessage.content, fallbackSearchResults)
        );
      }
      const fallbackSearchContext = this.buildSearchContext(fallbackSearchResults);

      const fallbackAgent = new Agent({
        name: "Project Chat Agent",
        model: this.config.model,
        instructions: [
          "You are an assistant for a structured Project workspace.",
          "Reply concisely and stay aligned with the Project prompt.",
          skillInstruction,
          "External search evidence is provided in context by the server.",
          "Cite source URLs whenever evidence is used.",
          `Project prompt: ${projectPrompt}`
        ].join("\n")
      });

      result = await this.runAgentWithStreaming({
        agent: fallbackAgent,
        prompt: [
          `Conversation ID: ${input.conversationId}`,
          `Conversation so far:\n${history}`,
          `External search evidence (server collected):\n${fallbackSearchContext}`,
          "Reply to the latest user message."
        ].join("\n\n"),
        maxTurns: 4,
        projectId: input.project.id,
        conversationId: input.conversationId,
        ...(input.onEvent ? { onEvent: input.onEvent } : {})
      });
      if (mcpRuntime) {
        this.collectMcpEvidenceDrafts(result, mcpRuntime.toolNameToServerName, evidenceDrafts);
      }
    }

    const finalOutput =
      typeof result.finalOutput === "string"
        ? result.finalOutput
        : JSON.stringify(result.finalOutput);

    const sourceBreakdown = evidenceDrafts.reduce(
      (acc, item) => {
        if (item.sourceType === "tool_result") {
          acc.toolResult += 1;
        }
        if (item.sourceType === "mcp_result") {
          acc.mcpResult += 1;
        }
        return acc;
      },
      { toolResult: 0, mcpResult: 0 }
    );
    this.logInfo("runtime.chat.complete", {
      projectId: input.project.id,
      conversationId: input.conversationId,
      assistantChars: finalOutput.length,
      evidenceDraftCount: evidenceDrafts.length,
      sourceBreakdown,
      search: {
        searchAttempts,
        searchResultCount,
        searchNoResultCount,
        searchFailureCount,
        searchModes: [...searchModes]
      }
    });

    return {
      assistantMessage: {
        id: createMessageId(),
        role: "assistant",
        content: finalOutput,
        createdAt: nowIso()
      },
      evidenceDrafts,
      diagnostics: {
        searchAttempts,
        searchResultCount,
        searchNoResultCount,
        searchFailureCount,
        searchModes: [...searchModes]
      }
    };
  }
}

export const createAgentRuntimeFromEnv = (): AgentRuntime => {
  const config = resolveConfigFromEnv();
  return new OpenAIAgentsRuntime(config);
};
