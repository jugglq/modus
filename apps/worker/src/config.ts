export type WorkerConfig = {
  runtimeProfile: "local" | "cloud";
  databaseUrl: string;
  redisUrl: string;
};

const runtimeProfile = process.env.RUNTIME_PROFILE === "cloud" ? "cloud" : "local";

export const getWorkerConfig = (): WorkerConfig => {
  return {
    runtimeProfile,
    databaseUrl:
      process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/modus",
    redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379"
  };
};

