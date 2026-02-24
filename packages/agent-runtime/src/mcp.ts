import {
  connectMcpServers,
  MCPServerSSE,
  MCPServerStdio,
  MCPServerStreamableHttp,
  type MCPServers,
  type MCPServer
} from "@openai/agents";

type MCPTransport = "stdio" | "sse" | "streamable_http";

type MCPBaseServerConfig = {
  name: string;
  transport: MCPTransport;
  timeoutMs?: number;
};

type MCPStdioServerConfig = MCPBaseServerConfig & {
  transport: "stdio";
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
};

type MCPSseServerConfig = MCPBaseServerConfig & {
  transport: "sse";
  url: string;
};

type MCPHttpServerConfig = MCPBaseServerConfig & {
  transport: "streamable_http";
  url: string;
};

export type MCPServerConfig = MCPStdioServerConfig | MCPSseServerConfig | MCPHttpServerConfig;

export type MCPConfig = {
  servers: MCPServerConfig[];
  connectTimeoutMs: number;
};

export type ManagedMcpRuntime = {
  activeServers: MCPServer[];
  failedServerNames: string[];
  toolNameToServerName: Map<string, string>;
  close(): Promise<void>;
};

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;

const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  fieldName: string
): number => {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`invalid_${fieldName}`);
  }

  return parsed;
};

const parseStringArray = (value: unknown, fieldName: string): string[] | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    throw new Error(`invalid_${fieldName}`);
  }

  const rows: string[] = [];
  for (const row of value) {
    if (typeof row !== "string" || row.trim().length === 0) {
      throw new Error(`invalid_${fieldName}`);
    }

    rows.push(row);
  }

  return rows;
};

const parseStringRecord = (
  value: unknown,
  fieldName: string
): Record<string, string> | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`invalid_${fieldName}`);
  }

  const entries = Object.entries(value);
  const output: Record<string, string> = {};
  for (const [key, item] of entries) {
    if (typeof item !== "string") {
      throw new Error(`invalid_${fieldName}`);
    }

    output[key] = item;
  }

  return output;
};

const parseServerConfig = (value: unknown, index: number): MCPServerConfig => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`invalid_mcp_server_${index}`);
  }

  const row = value as Record<string, unknown>;
  const name = row.name;
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error(`invalid_mcp_server_name_${index}`);
  }

  const transport = row.transport;
  if (transport !== "stdio" && transport !== "sse" && transport !== "streamable_http") {
    throw new Error(`invalid_mcp_server_transport_${index}`);
  }

  const timeoutMsRaw = row.timeoutMs;
  const timeoutMs =
    typeof timeoutMsRaw === "number" && timeoutMsRaw > 0 ? Math.floor(timeoutMsRaw) : undefined;

  if (transport === "stdio") {
    const command = row.command;
    if (typeof command !== "string" || command.trim().length === 0) {
      throw new Error(`invalid_mcp_server_command_${index}`);
    }

    const config: MCPStdioServerConfig = {
      name: name.trim(),
      transport,
      command: command.trim()
    };

    const args = parseStringArray(row.args, `mcp_server_args_${index}`);
    if (args) {
      config.args = args;
    }

    if (typeof row.cwd === "string" && row.cwd.trim().length > 0) {
      config.cwd = row.cwd.trim();
    }

    const env = parseStringRecord(row.env, `mcp_server_env_${index}`);
    if (env) {
      config.env = env;
    }

    if (timeoutMs !== undefined) {
      config.timeoutMs = timeoutMs;
    }

    return config;
  }

  const url = row.url;
  if (typeof url !== "string" || url.trim().length === 0) {
    throw new Error(`invalid_mcp_server_url_${index}`);
  }

  if (transport === "sse") {
    const config: MCPSseServerConfig = {
      name: name.trim(),
      transport,
      url: url.trim()
    };

    if (timeoutMs !== undefined) {
      config.timeoutMs = timeoutMs;
    }

    return config;
  }

  const config: MCPHttpServerConfig = {
    name: name.trim(),
    transport,
    url: url.trim()
  };
  if (timeoutMs !== undefined) {
    config.timeoutMs = timeoutMs;
  }

  return config;
};

export const resolveMcpConfigFromEnv = (): MCPConfig => {
  const connectTimeoutMs = parsePositiveInt(
    process.env.MCP_CONNECT_TIMEOUT_MS?.trim(),
    DEFAULT_CONNECT_TIMEOUT_MS,
    "mcp_connect_timeout_ms"
  );
  const raw = process.env.MCP_SERVERS_JSON?.trim();
  if (!raw) {
    return {
      servers: [],
      connectTimeoutMs
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("invalid_mcp_servers_json");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("invalid_mcp_servers_json");
  }

  const servers = parsed.map((row, index) => parseServerConfig(row, index));
  return {
    servers,
    connectTimeoutMs
  };
};

const createMcpServer = (config: MCPServerConfig): MCPServer => {
  if (config.transport === "stdio") {
    const options: {
      name: string;
      command: string;
      args?: string[];
      cwd?: string;
      env?: Record<string, string>;
      timeout?: number;
    } = {
      name: config.name,
      command: config.command
    };
    if (config.args) {
      options.args = config.args;
    }
    if (config.cwd) {
      options.cwd = config.cwd;
    }
    if (config.env) {
      options.env = config.env;
    }
    if (typeof config.timeoutMs === "number") {
      options.timeout = config.timeoutMs;
    }

    return new MCPServerStdio(options);
  }

  if (config.transport === "sse") {
    const options: { name: string; url: string; timeout?: number } = {
      name: config.name,
      url: config.url
    };
    if (typeof config.timeoutMs === "number") {
      options.timeout = config.timeoutMs;
    }

    return new MCPServerSSE(options);
  }

  const options: { name: string; url: string; timeout?: number } = {
    name: config.name,
    url: config.url
  };
  if (typeof config.timeoutMs === "number") {
    options.timeout = config.timeoutMs;
  }

  return new MCPServerStreamableHttp(options);
};

const buildToolMap = async (servers: MCPServer[]): Promise<Map<string, string>> => {
  const map = new Map<string, string>();

  for (const server of servers) {
    let tools: Array<{ name?: string }> = [];
    try {
      tools = (await server.listTools()) as Array<{ name?: string }>;
    } catch {
      continue;
    }

    for (const toolRow of tools) {
      const toolName = toolRow.name;
      if (!toolName || typeof toolName !== "string") {
        continue;
      }
      map.set(toolName, server.name);
    }
  }

  return map;
};

export const connectManagedMcpRuntime = async (config: MCPConfig): Promise<ManagedMcpRuntime> => {
  if (config.servers.length === 0) {
    return {
      activeServers: [],
      failedServerNames: [],
      toolNameToServerName: new Map(),
      close: async () => {}
    };
  }

  const servers = config.servers.map((serverConfig) => createMcpServer(serverConfig));
  const manager = (await connectMcpServers(servers, {
    connectTimeoutMs: config.connectTimeoutMs,
    dropFailed: false,
    strict: false,
    connectInParallel: true
  })) as MCPServers;

  const activeServers = manager.active;
  const failedServerNames = manager.failed.map((server) => server.name);
  const toolNameToServerName = await buildToolMap(activeServers);

  return {
    activeServers,
    failedServerNames,
    toolNameToServerName,
    close: async () => {
      await manager.close();
    }
  };
};
