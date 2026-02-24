import assert from "node:assert/strict";
import test from "node:test";

import type { ChangeOperation } from "./index.js";

test("ChangeOperation accepts replace kind", () => {
  const change: ChangeOperation = { kind: "replace", target: "scope", value: "new" };
  assert.equal(change.kind, "replace");
});
