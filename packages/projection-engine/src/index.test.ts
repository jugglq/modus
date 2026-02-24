import assert from "node:assert/strict";
import test from "node:test";

import { projectSummaryView } from "./index.js";

test("projectSummaryView maps prompt", () => {
  const summary = projectSummaryView({
    id: "p1",
    prompt: "Buy EV SUV in CN market",
    goal: "Buy EV",
    scope: "SUV",
    context: "CN",
    createdAt: new Date().toISOString()
  });

  assert.equal(summary.prompt, "Buy EV SUV in CN market");
  assert.equal(summary.versionCount, 1);
});
