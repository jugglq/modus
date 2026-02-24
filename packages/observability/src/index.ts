export const logInfo = (event: string, payload: Record<string, unknown>) => {
  console.log(JSON.stringify({ level: "info", event, payload, ts: new Date().toISOString() }));
};
