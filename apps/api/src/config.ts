export type AppConfig = {
  runtimeProfile: "local" | "cloud";
  port: number;
  databaseUrl: string;
  redisUrl: string;
  storageEndpoint: string;
  projectBackend: "postgres" | "memory";
  evidenceBackend: "postgres" | "memory";
  worldModelBackend: "postgres" | "memory";
};

const runtimeProfile = process.env.RUNTIME_PROFILE === "cloud" ? "cloud" : "local";

export const getAppConfig = (): AppConfig => {
  return {
    runtimeProfile,
    port: Number(process.env.PORT ?? 3001),
    databaseUrl:
      process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/modus",
    redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    storageEndpoint: process.env.STORAGE_ENDPOINT ?? "http://127.0.0.1:9000",
    projectBackend: process.env.PROJECT_BACKEND === "memory" ? "memory" : "postgres",
    evidenceBackend: process.env.EVIDENCE_BACKEND === "memory" ? "memory" : "postgres",
    worldModelBackend: process.env.WORLD_MODEL_BACKEND === "memory" ? "memory" : "postgres"
  };
};
