import assert from "node:assert/strict";
import test from "node:test";

import { parseChange } from "./index.js";

test("parseChange parses replace command", () => {
  const op = parseChange("replace field=scope value=mvp");
  assert.equal(op.kind, "replace");
  assert.equal(op.target, "scope");
  assert.equal(op.value, "mvp");
});
