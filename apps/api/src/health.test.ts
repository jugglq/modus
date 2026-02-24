import assert from "node:assert/strict";
import test from "node:test";

import { buildHealthPayload } from "./health.js";

test("buildHealthPayload returns ok status", () => {
  const payload = buildHealthPayload();
  assert.equal(payload.service, "api");
  assert.equal(payload.status, "ok");
  assert.ok(payload.timestamp.length > 10);
});
