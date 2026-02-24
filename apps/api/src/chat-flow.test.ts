import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import type { AgentRuntime } from "@modus/agent-runtime";

import { createApiServer } from "./app.js";
import { createEvidenceRepository } from "./evidence-repository.js";
import { createProjectRepository } from "./project-repository.js";
import { resetStore } from "./store.js";
import { createWorldModelRepository } from "./world-model-repository.js";

const buildRuntimeStub = (): AgentRuntime => {
  return {
    suggestChange: async () => {
      return { kind: "replace", target: "scope", value: "stubbed" };
    },
    respond: async (input) => {
      input.onEvent?.({
        type: "search.start",
        projectId: input.project.id,
        conversationId: input.conversationId,
        provider: "stub-search",
        mode: "agent_tool",
        query: "stub query",
        maxResults: 5
      });
      input.onEvent?.({
        type: "search.complete",
        projectId: input.project.id,
        conversationId: input.conversationId,
        provider: "stub-search",
        mode: "agent_tool",
        status: "ok",
        resultCount: 1,
        topUrls: ["https://example.com"]
      });
      return {
        assistantMessage: {
          id: "assistant_1",
          role: "assistant",
          content: "stubbed-assistant-reply",
          createdAt: new Date().toISOString()
        },
        evidenceDrafts: [
          {
            sourceType: "tool_result",
            title: "Tool evidence",
            content: "tool-produced-fact",
            reliability: 0.9,
            metadata: { tool: "search" }
          }
        ],
        diagnostics: {
          searchAttempts: 1,
          searchResultCount: 1,
          searchNoResultCount: 0,
          searchFailureCount: 0,
          searchModes: ["agent_tool"]
        }
      };
    }
  };
};

const parseSseEvents = (raw: string): Array<{ event: string; data: unknown }> => {
  const events: Array<{ event: string; data: unknown }> = [];
  const blocks = raw.split("\n\n");

  for (const block of blocks) {
    const trimmed = block.trim();
    if (trimmed.length === 0 || trimmed.startsWith(":")) {
      continue;
    }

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
      continue;
    }

    const rawData = dataLines.join("\n");
    let payload: unknown = rawData;
    try {
      payload = JSON.parse(rawData) as unknown;
    } catch {
      payload = rawData;
    }

    events.push({ event: eventName, data: payload });
  }

  return events;
};

const startServer = async (runtime: AgentRuntime) => {
  const projectRepository = await createProjectRepository("memory", "postgresql://unused");
  const evidenceRepository = await createEvidenceRepository("memory", "postgresql://unused");
  const worldModelRepository = await createWorldModelRepository("memory", "postgresql://unused");
  const server = createApiServer(runtime, { projectRepository, evidenceRepository, worldModelRepository });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository };
};

test("project + conversation + message flow works", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const projectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      goal: "Buy NEV SUV",
      scope: "China market",
      context: "Budget around 200k"
    })
  });
  assert.equal(projectRes.status, 201);
  const projectPayload = (await projectRes.json()) as {
    project: { id: string };
  };
  const projectId = projectPayload.project.id;
  assert.ok(projectId.startsWith("prj_"));

  const conversationRes = await fetch(`${baseUrl}/v1/projects/${projectId}/conversations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "connectivity-check" })
  });
  assert.equal(conversationRes.status, 201);
  const conversationPayload = (await conversationRes.json()) as {
    conversation: { id: string };
  };
  const conversationId = conversationPayload.conversation.id;
  assert.ok(conversationId.startsWith("conv_"));

  const messageRes = await fetch(
    `${baseUrl}/v1/projects/${projectId}/conversations/${conversationId}/messages`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "give me 3 candidates" })
    }
  );
  assert.equal(messageRes.status, 200);
  const messagePayload = (await messageRes.json()) as {
    userMessage: { role: string };
    assistantMessage: { role: string; content: string };
    evidence: Array<{ sourceType: string }>;
  };
  assert.equal(messagePayload.userMessage.role, "user");
  assert.equal(messagePayload.assistantMessage.role, "assistant");
  assert.equal(messagePayload.assistantMessage.content, "stubbed-assistant-reply");
  assert.equal(messagePayload.evidence.length, 1);
  assert.equal(messagePayload.evidence[0]?.sourceType, "tool_result");

  const listRes = await fetch(`${baseUrl}/v1/projects/${projectId}/conversations/${conversationId}`);
  assert.equal(listRes.status, 200);
  const listPayload = (await listRes.json()) as {
    messages: Array<{ role: string }>;
  };
  assert.equal(listPayload.messages.length, 2);
  assert.equal(listPayload.messages[0]?.role, "user");
  assert.equal(listPayload.messages[1]?.role, "assistant");

  const evidenceRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence`);
  assert.equal(evidenceRes.status, 200);
  const evidencePayload = (await evidenceRes.json()) as {
    page: { total: number; limit: number; offset: number };
    evidence: Array<{ sourceType: string; content: string; id: string }>;
  };
  assert.equal(evidencePayload.evidence.length, 1);
  assert.equal(evidencePayload.page.total, 1);
  assert.equal(evidencePayload.evidence[0]?.content, "tool-produced-fact");

  const filteredEvidenceRes = await fetch(
    `${baseUrl}/v1/projects/${projectId}/evidence?sourceType=tool_result&limit=10&offset=0`
  );
  assert.equal(filteredEvidenceRes.status, 200);
  const filteredPayload = (await filteredEvidenceRes.json()) as {
    page: { total: number; limit: number; offset: number };
    evidence: Array<{ sourceType: string }>;
  };
  assert.equal(filteredPayload.page.total, 1);
  assert.equal(filteredPayload.evidence.length, 1);
  assert.equal(filteredPayload.evidence[0]?.sourceType, "tool_result");

  const statsRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence/stats`);
  assert.equal(statsRes.status, 200);
  const statsPayload = (await statsRes.json()) as {
    stats: {
      total: number;
      bySourceType: Record<string, number>;
    };
  };
  assert.equal(statsPayload.stats.total, 1);
  assert.equal(statsPayload.stats.bySourceType.user_message, 0);
  assert.equal(statsPayload.stats.bySourceType.assistant_message, 0);
  assert.equal(statsPayload.stats.bySourceType.tool_result, 1);

  const singleEvidenceRes = await fetch(`${baseUrl}/v1/evidence/${evidencePayload.evidence[0]?.id}`);
  assert.equal(singleEvidenceRes.status, 200);
  const singleEvidencePayload = (await singleEvidenceRes.json()) as {
    evidence: { sourceType: string };
  };
  assert.equal(singleEvidencePayload.evidence.sourceType, "tool_result");
});

test("returns 404 for unknown project conversation creation", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const response = await fetch(`${baseUrl}/v1/projects/not-found/conversations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "x" })
  });

  assert.equal(response.status, 404);
  const payload = (await response.json()) as { error: string };
  assert.equal(payload.error, "project_not_found");
});

test("message stream endpoint emits progress events and final payload", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const projectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      goal: "Plan a trip",
      scope: "Thailand",
      context: "7 days and 2 people"
    })
  });
  assert.equal(projectRes.status, 201);
  const projectPayload = (await projectRes.json()) as {
    project: { id: string };
  };
  const projectId = projectPayload.project.id;

  const conversationRes = await fetch(`${baseUrl}/v1/projects/${projectId}/conversations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "stream-test" })
  });
  assert.equal(conversationRes.status, 201);
  const conversationPayload = (await conversationRes.json()) as {
    conversation: { id: string };
  };
  const conversationId = conversationPayload.conversation.id;

  const streamRes = await fetch(
    `${baseUrl}/v1/projects/${projectId}/conversations/${conversationId}/messages/stream`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "search latest sources" })
    }
  );
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get("content-type") ?? "", /text\/event-stream/);

  const rawStream = await streamRes.text();
  const events = parseSseEvents(rawStream);

  assert.ok(events.some((event) => event.event === "chat.start"));
  assert.ok(events.some((event) => event.event === "runtime.search.start"));
  assert.ok(events.some((event) => event.event === "runtime.search.complete"));
  assert.ok(events.some((event) => event.event === "chat.runtime_completed"));
  assert.ok(events.some((event) => event.event === "chat.evidence_persisted"));
  assert.ok(events.some((event) => event.event === "chat.complete"));

  const completeEvent = events.find((event) => event.event === "chat.complete");
  const completePayload = completeEvent?.data as {
    assistantMessage: { content: string };
    evidence: unknown[];
  };
  assert.equal(completePayload.assistantMessage.content, "stubbed-assistant-reply");
  assert.equal(completePayload.evidence.length, 1);
});

test("skills endpoint returns available skill profiles", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const response = await fetch(`${baseUrl}/v1/skills`);
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    skills: Array<{ id: string; displayName: string }>;
  };
  assert.ok(payload.skills.length >= 1);
  assert.equal(payload.skills[0]?.id, "general");
});

test("manual evidence endpoint creates evidence", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const projectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      goal: "Manual evidence project",
      scope: "evidence",
      context: "test"
    })
  });
  const projectPayload = (await projectRes.json()) as {
    project: { id: string };
  };

  const projectId = projectPayload.project.id;

  const createEvidenceRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sourceType: "manual",
      title: "Manual note",
      content: "This is an operator note",
      reliability: 0.7,
      metadata: { operator: "tester" }
    })
  });

  assert.equal(createEvidenceRes.status, 201);
  const createEvidencePayload = (await createEvidenceRes.json()) as {
    evidence: { sourceType: string; reliability: number };
  };
  assert.equal(createEvidencePayload.evidence.sourceType, "manual");
  assert.equal(createEvidencePayload.evidence.reliability, 0.7);
});

test("evidence list validates limit and offset query params", async (t) => {
  resetStore();
  const { server, baseUrl, projectRepository, evidenceRepository, worldModelRepository } = await startServer(
    buildRuntimeStub()
  );

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    await projectRepository.close();
    await evidenceRepository.close();
    await worldModelRepository.close();
  });

  const projectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      goal: "Query validation project",
      scope: "evidence",
      context: "test"
    })
  });
  const projectPayload = (await projectRes.json()) as {
    project: { id: string };
  };
  const projectId = projectPayload.project.id;

  const invalidLimitRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence?limit=0`);
  assert.equal(invalidLimitRes.status, 400);
  const invalidLimitPayload = (await invalidLimitRes.json()) as { error: string };
  assert.equal(invalidLimitPayload.error, "invalid_limit");

  const invalidOffsetRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence?offset=-1`);
  assert.equal(invalidOffsetRes.status, 400);
  const invalidOffsetPayload = (await invalidOffsetRes.json()) as { error: string };
  assert.equal(invalidOffsetPayload.error, "invalid_offset");
});
