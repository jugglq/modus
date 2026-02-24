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
    respond: async () => {
      return {
        assistantMessage: {
          id: "assistant_1",
          role: "assistant",
          content: "stubbed-assistant-reply",
          createdAt: new Date().toISOString()
        },
        evidenceDrafts: [],
        diagnostics: {
          searchAttempts: 0,
          searchResultCount: 0,
          searchNoResultCount: 0,
          searchFailureCount: 0,
          searchModes: []
        }
      };
    }
  };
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

test("project CRUD works and delete cascades evidence/world data", async (t) => {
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

  const createProjectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prompt: "Buy NEV SUV in China market with budget around 200k"
    })
  });
  assert.equal(createProjectRes.status, 201);
  const createProjectPayload = (await createProjectRes.json()) as {
    project: { id: string; prompt: string };
  };
  const projectId = createProjectPayload.project.id;

  const listProjectsRes = await fetch(`${baseUrl}/v1/projects`);
  assert.equal(listProjectsRes.status, 200);
  const listProjectsPayload = (await listProjectsRes.json()) as {
    projects: Array<{ id: string }>;
  };
  assert.equal(listProjectsPayload.projects.length, 1);
  assert.equal(listProjectsPayload.projects[0]?.id, projectId);

  const getProjectRes = await fetch(`${baseUrl}/v1/projects/${projectId}`);
  assert.equal(getProjectRes.status, 200);
  const getProjectPayload = (await getProjectRes.json()) as {
    project: { prompt: string };
  };
  assert.equal(getProjectPayload.project.prompt, "Buy NEV SUV in China market with budget around 200k");

  const updateProjectRes = await fetch(`${baseUrl}/v1/projects/${projectId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Buy NEV SUV in China + HK market" })
  });
  assert.equal(updateProjectRes.status, 200);
  const updateProjectPayload = (await updateProjectRes.json()) as {
    project: { prompt: string };
  };
  assert.equal(updateProjectPayload.project.prompt, "Buy NEV SUV in China + HK market");

  const createConversationRes = await fetch(`${baseUrl}/v1/projects/${projectId}/conversations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "chat" })
  });
  assert.equal(createConversationRes.status, 201);
  const createConversationPayload = (await createConversationRes.json()) as {
    conversation: { id: string };
  };
  const conversationId = createConversationPayload.conversation.id;

  const postMessageRes = await fetch(
    `${baseUrl}/v1/projects/${projectId}/conversations/${conversationId}/messages`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "first question" })
    }
  );
  assert.equal(postMessageRes.status, 200);

  const createWorldSnapshotRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/snapshots`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      entities: [{ id: "car_1", type: "Car", label: "Li Auto L6" }],
      edges: []
    })
  });
  assert.equal(createWorldSnapshotRes.status, 201);

  const evidenceBeforeDeleteRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence`);
  assert.equal(evidenceBeforeDeleteRes.status, 200);
  const evidenceBeforeDeletePayload = (await evidenceBeforeDeleteRes.json()) as {
    page: { total: number };
  };
  assert.equal(evidenceBeforeDeletePayload.page.total, 0);

  const latestBeforeDeleteRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/latest`);
  assert.equal(latestBeforeDeleteRes.status, 200);

  const deleteProjectRes = await fetch(`${baseUrl}/v1/projects/${projectId}`, {
    method: "DELETE"
  });
  assert.equal(deleteProjectRes.status, 204);

  const getDeletedProjectRes = await fetch(`${baseUrl}/v1/projects/${projectId}`);
  assert.equal(getDeletedProjectRes.status, 404);

  const listAfterDeleteRes = await fetch(`${baseUrl}/v1/projects`);
  assert.equal(listAfterDeleteRes.status, 200);
  const listAfterDeletePayload = (await listAfterDeleteRes.json()) as {
    projects: Array<{ id: string }>;
  };
  assert.equal(listAfterDeletePayload.projects.length, 0);

  const evidenceAfterDeleteRes = await fetch(`${baseUrl}/v1/projects/${projectId}/evidence`);
  assert.equal(evidenceAfterDeleteRes.status, 200);
  const evidenceAfterDeletePayload = (await evidenceAfterDeleteRes.json()) as {
    page: { total: number };
  };
  assert.equal(evidenceAfterDeletePayload.page.total, 0);

  const latestAfterDeleteRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/latest`);
  assert.equal(latestAfterDeleteRes.status, 404);
  const latestAfterDeletePayload = (await latestAfterDeleteRes.json()) as { error: string };
  assert.equal(latestAfterDeletePayload.error, "world_snapshot_not_found");
});

test("project update validates patch payload", async (t) => {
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

  const createProjectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ goal: "g", scope: "s", context: "c" })
  });
  const createProjectPayload = (await createProjectRes.json()) as { project: { id: string } };
  const projectId = createProjectPayload.project.id;

  const invalidPatchRes = await fetch(`${baseUrl}/v1/projects/${projectId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({})
  });
  assert.equal(invalidPatchRes.status, 400);
  const invalidPatchPayload = (await invalidPatchRes.json()) as { error: string };
  assert.equal(invalidPatchPayload.error, "invalid_project_patch");
});
