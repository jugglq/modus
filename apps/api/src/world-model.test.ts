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

test("world model snapshot lifecycle works", async (t) => {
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
  const projectPayload = (await projectRes.json()) as { project: { id: string } };
  const projectId = projectPayload.project.id;

  const snapshotOneRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/snapshots`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      summary: "first snapshot",
      entities: [
        {
          id: "car_1",
          type: "Car",
          label: "Li Auto L6",
          attributes: {
            budgetFit: true,
            price: 239800
          }
        }
      ],
      edges: [],
      evidenceIds: ["evd_a"]
    })
  });

  assert.equal(snapshotOneRes.status, 201);
  const snapshotOnePayload = (await snapshotOneRes.json()) as {
    snapshot: { version: number; summary: string; entities: Array<{ id: string }> };
  };
  assert.equal(snapshotOnePayload.snapshot.version, 1);
  assert.equal(snapshotOnePayload.snapshot.summary, "first snapshot");
  assert.equal(snapshotOnePayload.snapshot.entities[0]?.id, "car_1");

  const snapshotTwoRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/snapshots`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      summary: "second snapshot",
      entities: [
        {
          id: "car_1",
          type: "Car",
          label: "Li Auto L6"
        },
        {
          id: "car_2",
          type: "Car",
          label: "AITO M7"
        }
      ],
      edges: [
        {
          id: "edge_1",
          type: "alternative",
          from: "car_1",
          to: "car_2",
          attributes: {
            reason: "same_segment"
          }
        }
      ]
    })
  });

  assert.equal(snapshotTwoRes.status, 201);
  const snapshotTwoPayload = (await snapshotTwoRes.json()) as {
    snapshot: { version: number; edges: Array<{ id: string }> };
  };
  assert.equal(snapshotTwoPayload.snapshot.version, 2);
  assert.equal(snapshotTwoPayload.snapshot.edges[0]?.id, "edge_1");

  const latestRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/latest`);
  assert.equal(latestRes.status, 200);
  const latestPayload = (await latestRes.json()) as {
    snapshot: { version: number; summary: string };
  };
  assert.equal(latestPayload.snapshot.version, 2);
  assert.equal(latestPayload.snapshot.summary, "second snapshot");

  const versionsRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions?limit=10&offset=0`);
  assert.equal(versionsRes.status, 200);
  const versionsPayload = (await versionsRes.json()) as {
    snapshots: Array<{ version: number }>;
    page: { total: number; limit: number; offset: number };
  };
  assert.equal(versionsPayload.page.total, 2);
  assert.equal(versionsPayload.snapshots.length, 2);
  assert.equal(versionsPayload.snapshots[0]?.version, 1);
  assert.equal(versionsPayload.snapshots[1]?.version, 2);

  const versionOneRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions/1`);
  assert.equal(versionOneRes.status, 200);
  const versionOnePayload = (await versionOneRes.json()) as {
    snapshot: { version: number; summary: string };
  };
  assert.equal(versionOnePayload.snapshot.version, 1);
  assert.equal(versionOnePayload.snapshot.summary, "first snapshot");

  const notFoundVersionRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions/99`);
  assert.equal(notFoundVersionRes.status, 404);
  const notFoundPayload = (await notFoundVersionRes.json()) as { error: string };
  assert.equal(notFoundPayload.error, "world_snapshot_not_found");
});

test("world model endpoints validate payload and query params", async (t) => {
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

  const unknownProjectRes = await fetch(`${baseUrl}/v1/projects/not-found/world/snapshots`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entities: [], edges: [] })
  });
  assert.equal(unknownProjectRes.status, 404);

  const projectRes = await fetch(`${baseUrl}/v1/projects`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      goal: "World model validation",
      scope: "test",
      context: "test"
    })
  });
  const projectPayload = (await projectRes.json()) as { project: { id: string } };
  const projectId = projectPayload.project.id;

  const invalidEntitiesRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/snapshots`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entities: {}, edges: [] })
  });
  assert.equal(invalidEntitiesRes.status, 400);
  const invalidEntitiesPayload = (await invalidEntitiesRes.json()) as { error: string };
  assert.equal(invalidEntitiesPayload.error, "invalid_entities");

  const invalidLimitRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions?limit=0`);
  assert.equal(invalidLimitRes.status, 400);
  const invalidLimitPayload = (await invalidLimitRes.json()) as { error: string };
  assert.equal(invalidLimitPayload.error, "invalid_limit");

  const invalidOffsetRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions?offset=-1`);
  assert.equal(invalidOffsetRes.status, 400);
  const invalidOffsetPayload = (await invalidOffsetRes.json()) as { error: string };
  assert.equal(invalidOffsetPayload.error, "invalid_offset");

  const invalidVersionRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/versions/not-number`);
  assert.equal(invalidVersionRes.status, 400);
  const invalidVersionPayload = (await invalidVersionRes.json()) as { error: string };
  assert.equal(invalidVersionPayload.error, "invalid_version");

  const latestNotFoundRes = await fetch(`${baseUrl}/v1/projects/${projectId}/world/latest`);
  assert.equal(latestNotFoundRes.status, 404);
  const latestNotFoundPayload = (await latestNotFoundRes.json()) as { error: string };
  assert.equal(latestNotFoundPayload.error, "world_snapshot_not_found");
});
