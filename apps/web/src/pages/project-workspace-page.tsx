import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  CheckCircle2,
  CircleDashed,
  Loader2,
  MessageSquareText,
  RefreshCcw,
  Search,
  Send,
  Wrench,
  XCircle
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Navigate, useNavigate, useParams } from "react-router-dom";

import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.js";
import { Input } from "@/components/ui/input.js";
import { Textarea } from "@/components/ui/textarea.js";
import {
  ApiError,
  createConversation,
  createWorldSnapshot,
  type ChatStreamEvent,
  getConversation,
  getLatestWorldSnapshot,
  getProject,
  listEvidence,
  sendMessageStream
} from "@/lib/api.js";
import {
  createWorldSnapshotInputSchema,
  sendMessageInputSchema,
  type Evidence,
  type WorldSnapshot
} from "@/lib/schemas.js";
import { useUiStore } from "@/store/ui-store.js";

type WorldViewMode = "canvas" | "table";

type Point = {
  x: number;
  y: number;
};

type AgentStepStatus = "running" | "done" | "error";
type AgentStepKind = "chat" | "search" | "tool" | "assistant" | "persist";

type AgentStep = {
  id: string;
  key: string;
  kind: AgentStepKind;
  status: AgentStepStatus;
  title: string;
  detail?: string | undefined;
  startedAt: string;
  finishedAt?: string;
};

type AgentStepInput = {
  key: string;
  kind: AgentStepKind;
  status?: AgentStepStatus;
  title: string;
  detail?: string | undefined;
};

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
};

const createStepId = () => {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

const isoNow = () => {
  return new Date().toISOString();
};

const formatStepDuration = (startedAt: string, finishedAt?: string): string | null => {
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return null;
  }
  const end = finishedAt ? Date.parse(finishedAt) : Date.now();
  if (Number.isNaN(end)) {
    return null;
  }

  const durationMs = Math.max(0, end - start);
  if (durationMs < 1000) {
    return `${durationMs}ms`;
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
};

const buildEntityPositions = (snapshot: WorldSnapshot | null): Map<string, Point> => {
  const positions = new Map<string, Point>();
  const entities = snapshot?.entities ?? [];
  const count = entities.length;
  if (count === 0) {
    return positions;
  }

  const centerX = 660;
  const centerY = 250;
  const radius = Math.min(140, 70 + count * 10);

  entities.forEach((entity, index) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    positions.set(entity.id, {
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle)
    });
  });

  return positions;
};

const buildEvidencePositions = (evidence: Evidence[]): Map<string, Point> => {
  const positions = new Map<string, Point>();
  const startX = 190;
  const gap = 72;
  const startY = 90;

  evidence.forEach((item, index) => {
    positions.set(item.id, {
      x: startX,
      y: startY + index * gap
    });
  });

  return positions;
};

const isEvidenceSource = (sourceType: Evidence["sourceType"]) => {
  return sourceType === "tool_result" || sourceType === "mcp_result" || sourceType === "manual";
};

const logWebInfo = (event: string, payload: Record<string, unknown>) => {
  if (!import.meta.env.DEV) {
    return;
  }

  console.info(`[web] ${event}`, payload);
};

const markdownClassName =
  "break-words leading-7 [&_p]:my-2 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-1 [&_a]:text-orange-600 [&_a]:underline [&_code]:rounded [&_code]:bg-orange-100/80 [&_code]:px-1 [&_pre]:my-2 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-orange-100 [&_pre]:p-3 [&_pre]:text-orange-950 [&_pre_code]:bg-transparent [&_pre_code]:p-0";

export const ProjectWorkspacePage = () => {
  const params = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const projectId = params.projectId;
  const setProjectContext = useUiStore((state) => state.setProjectContext);
  const selectedConversationId = useUiStore((state) => state.selectedConversationId);
  const setSelectedConversationId = useUiStore((state) => state.setSelectedConversationId);

  const [worldViewMode, setWorldViewMode] = useState<WorldViewMode>("canvas");
  const [messageInput, setMessageInput] = useState("");
  const [messageError, setMessageError] = useState<string | null>(null);
  const [worldError, setWorldError] = useState<string | null>(null);
  const [agentSteps, setAgentSteps] = useState<AgentStep[]>([]);
  const [streamingAssistantText, setStreamingAssistantText] = useState("");

  const [snapshotSummary, setSnapshotSummary] = useState("world model update");
  const [entityId, setEntityId] = useState("car_1");
  const [entityType, setEntityType] = useState("Car");
  const [entityLabel, setEntityLabel] = useState("Li Auto L6");

  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);

  useEffect(() => {
    if (projectId) {
      setProjectContext(projectId);
    }
  }, [projectId, setProjectContext]);

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    enabled: Boolean(projectId),
    queryFn: async () => {
      if (!projectId) {
        throw new Error("project_not_found");
      }
      return getProject(projectId);
    }
  });

  const ensureConversationMutation = useMutation({
    mutationFn: async () => {
      if (!projectId) {
        throw new Error("project_not_found");
      }
      return createConversation(projectId, { title: "default" });
    },
    onSuccess: (conversation) => {
      setSelectedConversationId(conversation.id);
    }
  });

  useEffect(() => {
    if (!projectId) {
      return;
    }

    if (!selectedConversationId && !ensureConversationMutation.isPending) {
      ensureConversationMutation.mutate();
    }
  }, [projectId, selectedConversationId, ensureConversationMutation]);

  const conversationQuery = useQuery({
    queryKey: ["conversation", projectId, selectedConversationId],
    enabled: Boolean(projectId && selectedConversationId),
    queryFn: async () => {
      if (!projectId || !selectedConversationId) {
        throw new Error("conversation_not_selected");
      }

      return getConversation(projectId, selectedConversationId);
    }
  });

  useEffect(() => {
    const error = conversationQuery.error;
    if (error instanceof ApiError && error.code === "conversation_not_found") {
      setSelectedConversationId(null);
    }
  }, [conversationQuery.error, setSelectedConversationId]);

  const evidenceQuery = useQuery({
    queryKey: ["evidence", projectId],
    enabled: Boolean(projectId),
    queryFn: async () => {
      if (!projectId) {
        throw new Error("project_not_found");
      }

      return listEvidence(projectId);
    }
  });

  const latestWorldSnapshotQuery = useQuery({
    queryKey: ["world", projectId, "latest"],
    enabled: Boolean(projectId),
    queryFn: async () => {
      if (!projectId) {
        throw new Error("project_not_found");
      }
      return getLatestWorldSnapshot(projectId);
    }
  });

  const sendMessageMutation = useMutation<Awaited<ReturnType<typeof sendMessageStream>>, Error, string>({
    mutationFn: async (content: string) => {
      if (!projectId || !selectedConversationId) {
        throw new Error("conversation_not_selected");
      }

      logWebInfo("chat.send.start", {
        projectId,
        conversationId: selectedConversationId,
        contentLength: content.length,
        contentPreview: content.slice(0, 120)
      });

      setAgentSteps([]);
      setStreamingAssistantText("");
      const appendStep = (entry: AgentStepInput) => {
        setAgentSteps((current) => {
          const stepBase: AgentStep = {
            id: createStepId(),
            key: entry.key,
            kind: entry.kind,
            status: entry.status ?? "running",
            title: entry.title,
            startedAt: isoNow()
          };
          const step = entry.detail !== undefined ? { ...stepBase, detail: entry.detail } : stepBase;
          return [...current, step].slice(-40);
        });
      };

      const finishLatestRunningStep = (input: {
        match: (step: AgentStep) => boolean;
        status: "done" | "error";
        title?: string;
        detail?: string | undefined;
        fallback: { key: string; kind: AgentStepKind; title: string };
      }) => {
        setAgentSteps((current) => {
          const next = [...current];
          let targetIndex = -1;
          for (let index = next.length - 1; index >= 0; index -= 1) {
            const row = next[index];
            if (row && row.status === "running" && input.match(row)) {
              targetIndex = index;
              break;
            }
          }

          const finishedAt = isoNow();
          if (targetIndex < 0) {
            const fallbackBase: AgentStep = {
              id: createStepId(),
              key: input.fallback.key,
              kind: input.fallback.kind,
              status: input.status,
              title: input.title ?? input.fallback.title,
              startedAt: finishedAt,
              finishedAt
            };
            const fallbackStep =
              input.detail !== undefined ? { ...fallbackBase, detail: input.detail } : fallbackBase;
            return [...next, fallbackStep].slice(-40);
          }

          const currentTarget = next[targetIndex];
          if (!currentTarget) {
            return next.slice(-40);
          }
          let updated: AgentStep = {
            ...currentTarget,
            status: input.status,
            finishedAt
          };
          if (input.title !== undefined) {
            updated = { ...updated, title: input.title };
          }
          if (input.detail !== undefined) {
            updated = { ...updated, detail: input.detail };
          }
          next[targetIndex] = updated;
          return next.slice(-40);
        });
      };

      const handleStreamEvent = (event: ChatStreamEvent) => {
        logWebInfo("chat.stream.event", {
          projectId,
          conversationId: selectedConversationId,
          event: event.event
        });

        const payload = asRecord(event.data);
        if (event.event === "chat.start") {
          appendStep({
            key: "chat:sent",
            kind: "chat",
            status: "done",
            title: "已发送消息，开始执行",
            detail:
              typeof payload?.contentLength === "number"
                ? `contentLength=${payload.contentLength}`
                : undefined
          });
          return;
        }

        if (event.event === "runtime.search.start") {
          const mode = typeof payload?.mode === "string" ? payload.mode : "default";
          appendStep({
            key: `search:${mode}:${Date.now()}`,
            kind: "search",
            title: "搜索中",
            detail:
              typeof payload?.query === "string"
                ? payload.query.slice(0, 120)
                : typeof payload?.provider === "string"
                  ? `provider=${payload.provider}`
                  : undefined
          });
          return;
        }

        if (event.event === "runtime.tool.called") {
          const toolName =
            typeof payload?.toolName === "string"
              ? payload.toolName
              : typeof payload?.toolKind === "string"
                ? payload.toolKind
                : "unknown_tool";
          appendStep({
            key: `tool:${toolName}`,
            kind: "tool",
            title: `调用工具 ${toolName}`,
            detail:
              typeof payload?.toolKind === "string" ? `kind=${payload.toolKind}` : undefined
          });
          return;
        }

        if (event.event === "runtime.tool.output") {
          const toolName = typeof payload?.toolName === "string" ? payload.toolName : "unknown_tool";
          finishLatestRunningStep({
            match: (step) => step.kind === "tool" && step.key === `tool:${toolName}`,
            status: "done",
            title: `工具返回 ${toolName}`,
            detail:
              typeof payload?.outputPreview === "string" && payload.outputPreview.length > 0
                ? payload.outputPreview
                : undefined,
            fallback: {
              key: `tool:${toolName}`,
              kind: "tool",
              title: `工具返回 ${toolName}`
            }
          });
          return;
        }

        if (event.event === "runtime.search.complete") {
          const resultCount =
            typeof payload?.resultCount === "number" ? payload.resultCount : undefined;
          finishLatestRunningStep({
            match: (step) => step.kind === "search",
            status: "done",
            title: "搜索完成",
            detail: resultCount !== undefined ? `resultCount=${resultCount}` : undefined,
            fallback: {
              key: "search:fallback",
              kind: "search",
              title: "搜索完成"
            }
          });
          return;
        }

        if (event.event === "runtime.search.failed") {
          finishLatestRunningStep({
            match: (step) => step.kind === "search",
            status: "error",
            title: "搜索失败",
            detail: typeof payload?.error === "string" ? payload.error : undefined,
            fallback: {
              key: "search:fallback",
              kind: "search",
              title: "搜索失败"
            }
          });
          return;
        }

        if (event.event === "runtime.search.skip") {
          appendStep({
            key: `search:skip:${Date.now()}`,
            kind: "search",
            status: "done",
            title: "跳过搜索",
            detail: typeof payload?.reason === "string" ? payload.reason : undefined
          });
          return;
        }

        if (event.event === "chat.runtime_completed") {
          const assistantChars =
            typeof payload?.assistantChars === "number" ? payload.assistantChars : undefined;
          appendStep({
            key: `assistant:model_completed:${Date.now()}`,
            kind: "assistant",
            status: "done",
            title: "模型回复已生成",
            detail: assistantChars !== undefined ? `assistantChars=${assistantChars}` : undefined
          });
          return;
        }

        if (event.event === "runtime.assistant.text_delta") {
          const delta = typeof payload?.delta === "string" ? payload.delta : "";
          if (delta.length > 0) {
            setStreamingAssistantText((current) => `${current}${delta}`);
          }
          return;
        }

        if (event.event === "runtime.assistant.message_completed") {
          const charCount = typeof payload?.charCount === "number" ? payload.charCount : undefined;
          appendStep({
            key: `assistant:message_completed:${Date.now()}`,
            kind: "assistant",
            status: "done",
            title: "assistant 输出完成",
            detail: charCount !== undefined ? `charCount=${charCount}` : undefined
          });
          return;
        }

        if (event.event === "chat.evidence_persisted") {
          const evidenceCount =
            typeof payload?.evidenceCount === "number" ? payload.evidenceCount : undefined;
          appendStep({
            key: `persist:evidence:${Date.now()}`,
            kind: "persist",
            status: "done",
            title: "Evidence 持久化完成",
            detail: evidenceCount !== undefined ? `evidenceCount=${evidenceCount}` : undefined
          });
          return;
        }

        if (event.event === "chat.complete") {
          appendStep({
            key: `chat:complete:${Date.now()}`,
            kind: "chat",
            status: "done",
            title: "流程完成"
          });
          return;
        }

        if (event.event === "chat.error") {
          appendStep({
            key: `chat:error:${Date.now()}`,
            kind: "chat",
            status: "error",
            title: "流程失败",
            detail: typeof payload?.error === "string" ? payload.error : undefined
          });
        }
      };

      return sendMessageStream(projectId, selectedConversationId, { content }, { onEvent: handleStreamEvent });
    },
    onSuccess: async () => {
      setMessageError(null);
      setMessageInput("");
      logWebInfo("chat.send.success", {
        projectId,
        conversationId: selectedConversationId
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversation", projectId, selectedConversationId] }),
        queryClient.invalidateQueries({ queryKey: ["evidence", projectId] })
      ]);
      setStreamingAssistantText("");
    },
    onError: (error) => {
      setMessageError(error instanceof Error ? error.message : "send_message_failed");
      setStreamingAssistantText("");
      logWebInfo("chat.send.error", {
        projectId,
        conversationId: selectedConversationId,
        error: error instanceof Error ? error.message : "send_message_failed"
      });
    }
  });

  const createWorldSnapshotMutation = useMutation({
    mutationFn: async () => {
      if (!projectId) {
        throw new Error("project_not_found");
      }

      const currentSnapshot = latestWorldSnapshotQuery.data;
      const currentEntities = currentSnapshot?.entities ?? [];
      const currentEdges = currentSnapshot?.edges ?? [];

      const nextEntity = {
        id: entityId,
        type: entityType,
        label: entityLabel
      };

      const entitiesWithoutTarget = currentEntities.filter((entity) => entity.id !== nextEntity.id);
      const nextEntities = [...entitiesWithoutTarget, nextEntity];

      const payload: {
        summary?: string;
        entities: Array<{ id: string; type: string; label: string }>;
        edges: typeof currentEdges;
        evidenceIds?: string[];
      } = {
        entities: nextEntities,
        edges: currentEdges
      };

      if (snapshotSummary.trim().length > 0) {
        payload.summary = snapshotSummary.trim();
      }

      if (selectedEvidenceIds.length > 0) {
        payload.evidenceIds = selectedEvidenceIds;
      }

      const parsed = createWorldSnapshotInputSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? "invalid_snapshot_input");
      }

      return createWorldSnapshot(projectId, parsed.data);
    },
    onSuccess: async () => {
      setWorldError(null);
      await queryClient.invalidateQueries({ queryKey: ["world", projectId, "latest"] });
    },
    onError: (error) => {
      setWorldError(error instanceof Error ? error.message : "world_snapshot_create_failed");
    }
  });

  const messages = conversationQuery.data?.messages ?? [];
  const latestSnapshot = latestWorldSnapshotQuery.data;

  const evidenceItems = useMemo(() => {
    return (evidenceQuery.data?.evidence ?? []).filter((item) => isEvidenceSource(item.sourceType));
  }, [evidenceQuery.data?.evidence]);

  useEffect(() => {
    if (!projectId || !evidenceQuery.data) {
      return;
    }

    const rows = evidenceQuery.data.evidence;
    logWebInfo("evidence.list.loaded", {
      projectId,
      total: rows.length,
      toolResultCount: rows.filter((item) => item.sourceType === "tool_result").length,
      mcpResultCount: rows.filter((item) => item.sourceType === "mcp_result").length,
      manualCount: rows.filter((item) => item.sourceType === "manual").length
    });
  }, [projectId, evidenceQuery.data]);

  useEffect(() => {
    if (!latestSnapshot) {
      return;
    }

    setSelectedEvidenceIds(latestSnapshot.evidenceIds);
  }, [latestSnapshot]);

  const entityPositions = useMemo(() => {
    return buildEntityPositions(latestSnapshot ?? null);
  }, [latestSnapshot]);

  const evidencePositions = useMemo(() => {
    return buildEvidencePositions(evidenceItems);
  }, [evidenceItems]);

  if (!projectId) {
    return <Navigate to="/projects" replace />;
  }

  const handleSendMessage = () => {
    const parsed = sendMessageInputSchema.safeParse({ content: messageInput });
    if (!parsed.success) {
      setMessageError(parsed.error.issues[0]?.message ?? "invalid_message_input");
      return;
    }

    sendMessageMutation.mutate(parsed.data.content);
  };

  const toggleEvidence = (evidenceId: string) => {
    setSelectedEvidenceIds((current) => {
      if (current.includes(evidenceId)) {
        return current.filter((id) => id !== evidenceId);
      }

      return [...current, evidenceId];
    });
  };

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Project Workspace</h1>
          <p className="text-sm text-muted-foreground">Project ID: {projectId}</p>
          {projectQuery.data ? (
            <p className="text-sm text-muted-foreground">Prompt: {projectQuery.data.prompt}</p>
          ) : null}
        </div>
        <Button variant="outline" onClick={() => void navigate("/projects")}>
          Back to Projects
        </Button>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="min-h-[720px]">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Evidence Map / World Model</CardTitle>
                <CardDescription>左侧以 canvas 为基础：Evidence 驱动 World Model。</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={worldViewMode === "canvas" ? "default" : "secondary"}
                  onClick={() => setWorldViewMode("canvas")}
                >
                  Canvas
                </Button>
                <Button
                  size="sm"
                  variant={worldViewMode === "table" ? "default" : "secondary"}
                  onClick={() => setWorldViewMode("table")}
                >
                  Table
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void Promise.all([
                      queryClient.invalidateQueries({ queryKey: ["world", projectId, "latest"] }),
                      queryClient.invalidateQueries({ queryKey: ["evidence", projectId] })
                    ])
                  }
                  disabled={latestWorldSnapshotQuery.isLoading || evidenceQuery.isLoading}
                >
                  <RefreshCcw className="mr-1 h-4 w-4" />
                  Refresh
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            {worldViewMode === "canvas" ? (
              <div className="rounded-lg border border-border bg-white p-3">
                {latestWorldSnapshotQuery.isLoading || evidenceQuery.isLoading ? (
                  <p className="mb-2 text-sm text-muted-foreground">Loading world/evidence graph...</p>
                ) : null}

                <svg viewBox="0 0 920 500" className="h-[500px] w-full rounded-md bg-slate-50">
                  <title>Evidence map canvas</title>

                  <rect x={380} y={214} width={160} height={72} rx={12} fill="rgb(14 116 144)" opacity={0.92} />
                  <text x={460} y={244} textAnchor="middle" fontSize="14" fill="white" fontWeight={700}>
                    World Snapshot
                  </text>
                  <text x={460} y={262} textAnchor="middle" fontSize="11" fill="white">
                    {latestSnapshot ? `v${latestSnapshot.version}` : "none"}
                  </text>

                  {selectedEvidenceIds.map((evidenceId) => {
                    const source = evidencePositions.get(evidenceId);
                    if (!source) {
                      return null;
                    }

                    return (
                      <line
                        key={`link-${evidenceId}`}
                        x1={source.x + 74}
                        y1={source.y + 24}
                        x2={380}
                        y2={250}
                        stroke="rgb(14 165 233)"
                        strokeWidth="2"
                        strokeDasharray="6 4"
                      />
                    );
                  })}

                  {latestSnapshot?.entities.map((entity) => {
                    const target = entityPositions.get(entity.id);
                    if (!target) {
                      return null;
                    }

                    return (
                      <line
                        key={`anchor-entity-${entity.id}`}
                        x1={540}
                        y1={250}
                        x2={target.x - 36}
                        y2={target.y}
                        stroke="rgb(59 130 246)"
                        strokeWidth="2"
                      />
                    );
                  })}

                  {(latestSnapshot?.edges ?? []).map((edge) => {
                    const from = entityPositions.get(edge.from);
                    const to = entityPositions.get(edge.to);
                    if (!from || !to) {
                      return null;
                    }

                    return (
                      <g key={edge.id}>
                        <line
                          x1={from.x}
                          y1={from.y}
                          x2={to.x}
                          y2={to.y}
                          stroke="rgb(71 85 105)"
                          strokeWidth="2"
                        />
                        <text
                          x={(from.x + to.x) / 2}
                          y={(from.y + to.y) / 2 - 6}
                          fontSize="11"
                          textAnchor="middle"
                          fill="rgb(51 65 85)"
                        >
                          {edge.type}
                        </text>
                      </g>
                    );
                  })}

                  {evidenceItems.map((evidence) => {
                    const position = evidencePositions.get(evidence.id);
                    if (!position) {
                      return null;
                    }

                    const isSelected = selectedEvidenceIds.includes(evidence.id);

                    return (
                      <g key={evidence.id}>
                        <rect
                          x={position.x - 74}
                          y={position.y}
                          width={148}
                          height={48}
                          rx={10}
                          fill={isSelected ? "rgb(14 165 233)" : "rgb(148 163 184)"}
                          opacity={0.9}
                        />
                        <text x={position.x} y={position.y + 17} textAnchor="middle" fontSize="11" fill="white" fontWeight={700}>
                          {evidence.sourceType}
                        </text>
                        <text x={position.x} y={position.y + 34} textAnchor="middle" fontSize="10" fill="white">
                          {evidence.title.slice(0, 18)}
                        </text>
                      </g>
                    );
                  })}

                  {(latestSnapshot?.entities ?? []).map((entity) => {
                    const position = entityPositions.get(entity.id);
                    if (!position) {
                      return null;
                    }

                    return (
                      <g key={entity.id}>
                        <circle cx={position.x} cy={position.y} r={34} fill="rgb(37 99 235)" opacity={0.93} />
                        <text
                          x={position.x}
                          y={position.y - 4}
                          textAnchor="middle"
                          fontSize="11"
                          fill="white"
                          fontWeight={700}
                        >
                          {entity.type}
                        </text>
                        <text x={position.x} y={position.y + 12} textAnchor="middle" fontSize="10" fill="white">
                          {entity.label.slice(0, 14)}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {evidenceItems.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    目前没有 evidence。后续由 search/mcp/api 工具写入 evidence 后，会在这里显示节点。
                  </p>
                ) : null}
              </div>
            ) : null}

            {worldViewMode === "table" ? (
              <div className="grid gap-3">
                <div className="overflow-auto rounded-lg border border-border bg-white">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Entity ID</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Label</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(latestSnapshot?.entities ?? []).map((entity) => (
                        <tr key={entity.id} className="border-t border-border">
                          <td className="px-3 py-2 font-mono text-xs">{entity.id}</td>
                          <td className="px-3 py-2">{entity.type}</td>
                          <td className="px-3 py-2">{entity.label}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {latestSnapshot && latestSnapshot.entities.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">当前 snapshot 没有实体。</p>
                  ) : null}
                </div>

                <div className="overflow-auto rounded-lg border border-border bg-white">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Evidence ID</th>
                        <th className="px-3 py-2">Source</th>
                        <th className="px-3 py-2">Title</th>
                      </tr>
                    </thead>
                    <tbody>
                      {evidenceItems.map((item) => (
                        <tr key={item.id} className="border-t border-border">
                          <td className="px-3 py-2 font-mono text-xs">{item.id}</td>
                          <td className="px-3 py-2">{item.sourceType}</td>
                          <td className="px-3 py-2">{item.title}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {evidenceItems.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">当前没有 evidence。</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="rounded-lg border border-border bg-white p-3">
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                Update World (Entity + Evidence Binding)
              </p>
              <div className="grid gap-2 lg:grid-cols-2">
                <Input
                  value={snapshotSummary}
                  onChange={(event) => setSnapshotSummary(event.target.value)}
                  placeholder="Snapshot summary"
                />
                <Input value={entityId} onChange={(event) => setEntityId(event.target.value)} placeholder="Entity ID" />
                <Input value={entityType} onChange={(event) => setEntityType(event.target.value)} placeholder="Entity Type" />
                <Input
                  value={entityLabel}
                  onChange={(event) => setEntityLabel(event.target.value)}
                  placeholder="Entity Label"
                />
              </div>

              <div className="mt-3 rounded-md border border-border p-2">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Select supporting evidence ({selectedEvidenceIds.length})
                </p>
                <div className="grid max-h-36 gap-1 overflow-auto">
                  {evidenceItems.map((evidence) => (
                    <label key={evidence.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedEvidenceIds.includes(evidence.id)}
                        onChange={() => toggleEvidence(evidence.id)}
                      />
                      <span className="font-mono text-xs">{evidence.id}</span>
                      <span className="text-xs text-muted-foreground">{evidence.title}</span>
                    </label>
                  ))}
                  {evidenceItems.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No evidence available</p>
                  ) : null}
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <Button onClick={() => createWorldSnapshotMutation.mutate()} disabled={createWorldSnapshotMutation.isPending}>
                  {createWorldSnapshotMutation.isPending ? "Saving..." : "Save World Snapshot"}
                </Button>
                {worldError ? <p className="text-xs text-red-600">{worldError}</p> : null}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="min-h-[720px]">
          <CardHeader>
            <CardTitle>Chat (Requirement)</CardTitle>
            <CardDescription>右侧对话用于需求澄清；Evidence 由工具调用产出并沉淀到左侧地图。</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {!selectedConversationId || ensureConversationMutation.isPending ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-white p-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在准备默认 conversation...
              </div>
            ) : (
              <>
                <div className="max-h-[540px] space-y-3 overflow-auto rounded-lg border border-border bg-white p-3">
                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`rounded-lg p-3 text-sm ${message.role === "user" ? "bg-amber-100/80" : "bg-sky-100/80"}`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <Badge variant="secondary">{message.role}</Badge>
                        <span className="text-xs text-muted-foreground">{message.createdAt}</span>
                      </div>
                      <div className={markdownClassName}>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                      </div>
                    </div>
                  ))}
                  {messages.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <MessageSquareText className="h-4 w-4" />
                      发第一条消息开始需求澄清。
                    </div>
                  ) : null}
                  {sendMessageMutation.isPending ? (
                    <div className="rounded-lg bg-sky-100/80 p-3 text-sm">
                      <div className="mb-1 flex items-center gap-2">
                        <Badge variant="secondary">assistant</Badge>
                        <span className="text-xs text-muted-foreground">streaming...</span>
                      </div>
                      <div className={markdownClassName}>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {streamingAssistantText.length > 0 ? streamingAssistantText : "思考中..."}
                        </ReactMarkdown>
                      </div>
                      <div className="mt-3 space-y-1 border-t border-slate-400/40 pt-2">
                        {agentSteps.map((step) => {
                          const duration = formatStepDuration(step.startedAt, step.finishedAt);
                          const StatusIcon =
                            step.status === "running"
                              ? CircleDashed
                              : step.status === "done"
                                ? CheckCircle2
                                : XCircle;
                          const KindIcon =
                            step.kind === "tool"
                              ? Wrench
                              : step.kind === "search"
                                ? Search
                                : step.kind === "assistant"
                                  ? Bot
                                  : step.kind === "persist"
                                    ? CheckCircle2
                                    : MessageSquareText;

                          return (
                            <div key={step.id} className="text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <StatusIcon
                                  className={`h-3.5 w-3.5 ${
                                    step.status === "running"
                                      ? "animate-spin text-slate-500"
                                      : step.status === "done"
                                        ? "text-emerald-700"
                                        : "text-red-700"
                                  }`}
                                />
                                <KindIcon className="h-3.5 w-3.5 text-slate-600" />
                                <span
                                  className={
                                    step.status === "error"
                                      ? "text-red-700"
                                      : step.status === "done"
                                        ? "text-slate-800"
                                        : "text-slate-700"
                                  }
                                >
                                  {step.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                {duration ? <span>{duration}</span> : null}
                                <span>
                                  {new Date(step.startedAt).toLocaleTimeString("zh-CN", {
                                    hour12: false
                                  })}
                                </span>
                              </div>
                            </div>
                            {step.detail ? <p className="text-[11px] text-slate-600">{step.detail}</p> : null}
                          </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                  {sendMessageMutation.isPending ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Agent 正在处理，请稍候...
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-2">
                  <Textarea
                    value={messageInput}
                    onChange={(event) => setMessageInput(event.target.value)}
                    placeholder="输入需求、约束、偏好..."
                  />
                  <div className="flex items-center gap-2">
                    <Button onClick={handleSendMessage} disabled={sendMessageMutation.isPending}>
                      <Send className="mr-2 h-4 w-4" />
                      {sendMessageMutation.isPending ? "Sending..." : "Send"}
                    </Button>
                    {messageError ? <p className="text-xs text-red-600">{messageError}</p> : null}
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
};
