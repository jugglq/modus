import assert from "node:assert/strict";
import test from "node:test";

import { buildSkillInstructionBlock, createSkillManager } from "./skills.js";

test("skill manager auto detects travel project", () => {
  const manager = createSkillManager({
    autoMinScore: 2,
    customProfiles: []
  });
  const profile = manager.selectProfile({
    project: {
      id: "p1",
      prompt: "规划泰国旅行，7天行程，预算控制与酒店位置",
      goal: "规划泰国旅行",
      scope: "7天行程",
      context: "预算控制与酒店位置",
      createdAt: new Date().toISOString()
    }
  });

  assert.equal(profile.id, "travel_planning_cn");
});

test("skill manager auto detects car purchase project", () => {
  const manager = createSkillManager({
    autoMinScore: 2,
    customProfiles: []
  });
  const profile = manager.selectProfile({
    project: {
      id: "p2",
      prompt: "买一辆20万左右新能源SUV，中国市场，重点看轴距和续航",
      goal: "买一辆20万左右新能源SUV",
      scope: "中国市场",
      context: "重点看轴距和续航",
      createdAt: new Date().toISOString()
    }
  });

  assert.equal(profile.id, "car_purchase_cn");
});

test("buildSkillInstructionBlock includes profile name", () => {
  const manager = createSkillManager({
    autoMinScore: 2,
    customProfiles: []
  });
  const profile = manager.selectProfile({
    project: {
      id: "p3",
      prompt: "test",
      goal: "test",
      scope: "test",
      context: "test",
      createdAt: new Date().toISOString()
    }
  });

  const block = buildSkillInstructionBlock(profile);
  assert.match(block, /Skill profile:/);
});
