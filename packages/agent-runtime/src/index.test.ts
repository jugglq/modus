import assert from "node:assert/strict";
import test from "node:test";

import { OpenAIAgentsRuntime, createAgentRuntimeFromEnv } from "./index.js";

test("createAgentRuntimeFromEnv throws when API key is missing", () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalSearchProvider = process.env.SEARCH_PROVIDER;
  const originalMcpServers = process.env.MCP_SERVERS_JSON;
  const originalAgentSkill = process.env.AGENT_SKILL;
  process.env.OPENAI_API_KEY = "";
  process.env.SEARCH_PROVIDER = "disabled";
  process.env.MCP_SERVERS_JSON = "";
  process.env.AGENT_SKILL = "";

  assert.throws(() => {
    createAgentRuntimeFromEnv();
  }, /missing_openai_api_key/);

  process.env.OPENAI_API_KEY = originalKey;
  process.env.SEARCH_PROVIDER = originalSearchProvider;
  process.env.MCP_SERVERS_JSON = originalMcpServers;
  process.env.AGENT_SKILL = originalAgentSkill;
});

test("createAgentRuntimeFromEnv returns OpenAIAgentsRuntime", () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalSearchProvider = process.env.SEARCH_PROVIDER;
  const originalMcpServers = process.env.MCP_SERVERS_JSON;
  const originalAgentSkill = process.env.AGENT_SKILL;
  process.env.OPENAI_API_KEY = "test-key";
  process.env.SEARCH_PROVIDER = "disabled";
  process.env.MCP_SERVERS_JSON = "";
  process.env.AGENT_SKILL = "";

  const runtime = createAgentRuntimeFromEnv();
  assert.equal(runtime.constructor.name, "OpenAIAgentsRuntime");

  process.env.OPENAI_API_KEY = originalKey;
  process.env.SEARCH_PROVIDER = originalSearchProvider;
  process.env.MCP_SERVERS_JSON = originalMcpServers;
  process.env.AGENT_SKILL = originalAgentSkill;
});

test("suggestChange returns replace operation", async () => {
  const runtime = new OpenAIAgentsRuntime({
    apiKey: "test-key",
    model: "gpt-4.1-mini",
    apiMode: "chat_completions",
    tracingDisabled: true,
    toolsEnabled: false,
    search: {
      provider: "disabled",
      maxResults: 5,
      timeoutMs: 10_000
    }
  });

  const result = await runtime.suggestChange({
    projectId: "prj_1",
    prompt: "narrow down candidate list"
  });

  assert.equal(result.kind, "replace");
  assert.equal(result.target, "scope");
});
