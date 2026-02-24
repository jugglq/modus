# 产品宪法（Product Constitution）v0.1

## 0. 宪法目的
本宪法只定义产品的概念边界与依赖关系，不讨论技术实现、数据库和具体交互细节。

## 1. 概念定义与最小属性

### Concept 1: Project
一句话定义：`Project` 是一个由目标驱动的任务工作空间，用来承载问题、过程与交付物。

最小属性：
- `Goal`：要达成的目标与完成标准。
- `Scope`：问题边界与不做什么。
- `Context`：背景信息、偏好、约束前提。
- `World Anchor`：当前绑定的世界模型对象。
- `History Anchor`：该项目的关键演化轨迹入口。

### Concept 2: Evidence
一句话定义：`Evidence` 是系统或 Agent 通过工具与用户输入获得的、可追溯的事实证据。

最小属性：
- `Source`：证据来源与采集渠道。
- `Timestamp`：证据出现或采集时间。
- `Trace`：采集方式与处理链路。
- `Claim`：证据表达的事实片段。
- `Reliability`：可信度或质量评级。

### Concept 3: World Model (Graph)
一句话定义：`World Model` 是由证据铸造的、可持续演化的结构化任务世界，是产品的核心交付物。

最小属性：
- `Entities`：世界中的对象集合。
- `Relations`：对象之间的语义关系。
- `State`：当前可行动的真相快照。
- `Provenance`：状态到证据的回溯链路。
- `Version`：可比较的演化版本标识。

### Concept 4: Change
一句话定义：`Change` 是用户或 Agent 对世界模型发起的增量修改，而不是整段重写。

最小属性：
- `Intent`：修改意图与目标。
- `Delta`：新增、修订、合并、删除等增量内容。
- `Impact`：受影响的实体、关系与约束范围。
- `Decision`：冲突取舍与理由记录。
- `Commit`：变更应用结果与版本落点。

### Concept 5: View
一句话定义：`View` 是同一世界模型在不同任务语境下的投影视图，不是独立真相源。

最小属性：
- `Projection`：从模型到视图的投影规则。
- `Lens`：关注维度，如时间、空间、资源、依赖。
- `Interaction`：允许的查看与编辑动作边界。
- `Sync`：与模型状态的同步策略。
- `Audience`：面向的使用角色或决策场景。

### Concept 6: Policy
一句话定义：`Policy` 是系统用于发现冲突与约束变更质量的一组治理原则。

最小属性：
- `Constraint`：必须满足的硬约束。
- `Preference`：可权衡的软偏好。
- `Conflict Rule`：冲突识别与升级条件。
- `Resolution Rule`：冲突处理与决策归档原则。
- `Audit Rule`：可追责与可解释要求。

## 2. 概念依赖关系图（Concept Graph）

```mermaid
graph TD
    Goal["Goal / Scope / Context"] --> Project["Project"]
    Project --> Evidence["Evidence"]
    Evidence --> World["World Model (Graph)"]
    World --> Change["Change"]
    Change --> World
    Policy["Policy"] --> Change
    Policy --> World
    World --> View["View"]
    Project --> View
    Project --> History["History"]
    Change --> History
    Evidence --> History
```

## 3. 依赖关系解读（非实现）
- `Project` 定义问题边界，驱动 `Evidence` 采集。
- `Evidence` 是 `World Model` 的唯一铸造材料。
- `Change` 只修改 `World Model`，不直接修改 `View`。
- `View` 只投影 `World Model`，不拥有独立真相。
- `Policy` 约束 `Change` 质量并保障模型一致性。
- `History` 记录项目、证据、变更的演化轨迹。

## 4. 宪法级不变量
- 不变量 1：没有 `Evidence` 支撑的结论不得进入 `World Model`。
- 不变量 2：任何用户修改都必须被表达为 `Change`。
- 不变量 3：任何 `View` 的显示结果都必须可回溯到同一 `World Model`。
- 不变量 4：任何冲突处理都必须遵循 `Policy` 并保留决策理由。
- 不变量 5：`History` 必须可复盘“证据 -> 变更 -> 状态”的链路。
