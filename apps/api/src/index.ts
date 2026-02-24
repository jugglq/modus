import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createAgentRuntimeFromEnv } from "@modus/agent-runtime";
import { logInfo } from "@modus/observability";
import { config as loadDotenv } from "dotenv";

import { createApiServer } from "./app.js";
import { createEvidenceRepository } from "./evidence-repository.js";
import { getAppConfig } from "./config.js";
import { createProjectRepository } from "./project-repository.js";
import { createWorldModelRepository } from "./world-model-repository.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(currentDir, "../../../.env") });

const config = getAppConfig();
const runtime = createAgentRuntimeFromEnv();
const projectRepository = await createProjectRepository(config.projectBackend, config.databaseUrl);
const evidenceRepository = await createEvidenceRepository(config.evidenceBackend, config.databaseUrl);
const worldModelRepository = await createWorldModelRepository(
  config.worldModelBackend,
  config.databaseUrl
);
const server = createApiServer(runtime, { projectRepository, evidenceRepository, worldModelRepository });

const shutdown = async () => {
  if (typeof runtime.close === "function") {
    await runtime.close();
  }
  server.close();
  await projectRepository.close();
  await evidenceRepository.close();
  await worldModelRepository.close();
  process.exit(0);
};

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});

server.listen(config.port, () => {
  logInfo("api.started", {
    port: config.port,
    runtimeProfile: config.runtimeProfile,
    databaseUrl: config.databaseUrl,
    redisUrl: config.redisUrl,
    storageEndpoint: config.storageEndpoint,
    projectBackend: config.projectBackend,
    evidenceBackend: config.evidenceBackend,
    worldModelBackend: config.worldModelBackend,
    runtimeClass: runtime.constructor.name
  });
});
