import assert from "node:assert/strict";
import test from "node:test";

import { createProject } from "./index.js";

test("createProject returns a project with an id", () => {
  const project = createProject({ prompt: "g s c" });
  assert.ok(project.id.startsWith("prj_"));
  assert.equal(project.prompt, "g s c");
  assert.equal(project.goal, "g s c");
});
