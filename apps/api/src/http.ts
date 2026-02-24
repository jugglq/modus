import type { IncomingMessage, ServerResponse } from "node:http";

type JsonLike = Record<string, unknown>;

export const sendJson = (
  res: ServerResponse,
  statusCode: number,
  payload: JsonLike | JsonLike[]
) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.writeHead(statusCode);
  res.end(JSON.stringify(payload));
};

export const sendNoContent = (res: ServerResponse) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.writeHead(204);
  res.end();
};

export const readJsonBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  const chunks: Buffer[] = [];

  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  if (chunks.length === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString("utf-8");
  return JSON.parse(raw) as Record<string, unknown>;
};

