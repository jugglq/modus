import assert from "node:assert/strict";
import test from "node:test";

import { resolveMcpConfigFromEnv } from "./mcp.js";

const withEnv = async (
  values: Partial<Record<string, string | undefined>>,
  runCase: () => Promise<void> | void
) => {
  const originals = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    originals.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    await runCase();
  } finally {
    for (const [key, value] of originals.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
};

test("resolveMcpConfigFromEnv returns empty config by default", async () => {
  await withEnv(
    {
      MCP_SERVERS_JSON: undefined,
      MCP_CONNECT_TIMEOUT_MS: undefined
    },
    () => {
      const config = resolveMcpConfigFromEnv();
      assert.equal(config.servers.length, 0);
      assert.equal(config.connectTimeoutMs, 15_000);
    }
  );
});

test("resolveMcpConfigFromEnv parses streamable_http config", async () => {
  await withEnv(
    {
      MCP_SERVERS_JSON: JSON.stringify([
        {
          name: "travel-search",
          transport: "streamable_http",
          url: "https://example.com/mcp",
          timeoutMs: 5_000
        }
      ])
    },
    () => {
      const config = resolveMcpConfigFromEnv();
      assert.equal(config.servers.length, 1);
      assert.equal(config.servers[0]?.name, "travel-search");
      assert.equal(config.servers[0]?.transport, "streamable_http");
    }
  );
});

test("resolveMcpConfigFromEnv throws for invalid json", async () => {
  await withEnv(
    {
      MCP_SERVERS_JSON: "{invalid"
    },
    () => {
      assert.throws(() => {
        resolveMcpConfigFromEnv();
      }, /invalid_mcp_servers_json/);
    }
  );
});
