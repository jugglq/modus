import assert from "node:assert/strict";
import test from "node:test";

import { evaluatePolicy } from "./index.js";

test("evaluatePolicy flags budget violation", () => {
  const result = evaluatePolicy({ budget: 300000 }, { budgetLimit: 200000 });
  assert.equal(result.pass, false);
  assert.deepEqual(result.violations, ["budget_exceeded"]);
});
