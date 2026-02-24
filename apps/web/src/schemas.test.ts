import assert from "node:assert/strict";
import test from "node:test";

import { createProjectInputSchema, projectResponseSchema } from "./lib/schemas.js";

test("createProjectInputSchema validates required fields", () => {
  const parsed = createProjectInputSchema.safeParse({
    prompt: "Buy NEV SUV in China market, budget around 200k"
  });

  assert.equal(parsed.success, true);
});

test("projectResponseSchema parses project payload", () => {
  const payload = {
    project: {
      id: "prj_1",
      prompt: "Buy NEV SUV in China market, budget around 200k",
      goal: "Buy NEV SUV",
      scope: "China market",
      context: "Budget around 200k",
      createdAt: new Date().toISOString()
    }
  };

  const parsed = projectResponseSchema.parse(payload);
  assert.equal(parsed.project.id, "prj_1");
});
