export const buildHealthPayload = () => {
  return {
    service: "api",
    status: "ok",
    timestamp: new Date().toISOString()
  };
};
