import assert from "node:assert/strict";
import test from "node:test";

import { OpenAIAgentsRuntime } from "@modus/agent-runtime";

test("worker runtime returns a suggestion", async () => {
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
  const result = await runtime.suggestChange({ projectId: "p1", prompt: "replace something" });
  assert.equal(result.kind, "replace");
});
