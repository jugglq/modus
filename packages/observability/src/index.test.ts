import assert from "node:assert/strict";
import test from "node:test";

import { logInfo } from "./index.js";

test("logInfo is callable", () => {
  const originalLog = console.log;
  let called = false;

  console.log = () => {
    called = true;
  };

  logInfo("test.event", { ok: true });
  console.log = originalLog;

  assert.equal(called, true);
});
