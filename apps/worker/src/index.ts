import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { logInfo } from "@modus/observability";
import { config as loadDotenv } from "dotenv";

import { getWorkerConfig } from "./config.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(currentDir, "../../../.env") });

const config = getWorkerConfig();

const tick = async () => {
  logInfo("worker.heartbeat", {
    runtimeProfile: config.runtimeProfile,
    databaseUrl: config.databaseUrl,
    redisUrl: config.redisUrl,
    status: "alive"
  });
};

await tick();
setInterval(() => {
  void tick();
}, 15_000);
