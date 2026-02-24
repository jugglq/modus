# 技术实现文档 v0.3（MVP 任务拆解版）

## 0. 本版要回答的问题
1. 既然不使用 `Pi Agent` 和 `Claude SDK`，MVP 的 Agent 编排怎么定？
2. OpenAI Agents SDK 里是否有我们要的 `Project` 概念？
3. 产品是否支持本地运行，边界如何划分？
4. 最小可行 MVP 怎么拆成可执行工程任务？

## 1. 决策结论（当前生效）

### 1.1 Agent 编排
- MVP 只用：`OpenAI Agents SDK (TypeScript)`。
- 原则：业务层不直接依赖 SDK，统一走 `AgentRuntime` 适配接口。

### 1.2 Project 概念归属
- `Project` 由我们自己定义并存储在业务数据库。
- OpenAI Agents SDK 提供的是 `Agent / Session / Tools / Handoffs / Tracing` 能力，不是业务域 `Project` 聚合。

### 1.3 本地运行策略
- 采用 `Cloud-first + Local-dev`，不是 `Local-first`。
- 支持本地开发单机模式（便于调试与演示）。
- 不支持本地生产多租户模式（MVP 阶段不做）。

### 1.4 架构形态
- `Monorepo + 前后端分离部署`。
- 后端负责 Project/Evidence/World/Change/Policy 真正闭环。
- 前端只读模型并提交变更意图。

## 2. 关于 OpenAI SDK 的关键澄清

## 2.1 SDK 里有什么
- 会话与状态能力（Session/Conversation state）。
- 工具调用、Agent 编排、Tracing。
- 可用 `Session` 或会话状态参数管理连续交互。

## 2.2 SDK 里没有什么
- 没有你业务语义下的一等 `Project` 对象。
- 没有现成的“世界模型版本管理”。
- 没有你定义的 `Change DSL` 和 `Policy` 规则系统。

## 2.3 OpenAI 的 “Projects API” 是什么
- OpenAI 平台有 `Projects`，但它是组织/权限/资源管理对象，不是你的业务 Project。
- 因此我们不能把平台 `Projects` 当产品核心模型使用。

## 2.4 结论
- OpenAI SDK 负责“智能编排能力”。
- 你的系统负责“业务世界模型与版本治理”。

## 3. 本地运行：要不要做，以及怎么做

## 3.1 为什么要有本地模式
- 你这套系统有“像 coding 一样的变更与版本”特征，本地调试效率非常关键。
- 本地模式能降低早期迭代成本，便于快速验证 Template、Policy、Change 语义。

## 3.2 本地模式边界（MVP）
- 支持：
  - 单用户、单租户。
  - 本地 Postgres + Redis + MinIO。
  - 本地 Web + API + Worker 一键启动。
- 不支持：
  - 多租户隔离合规能力。
  - 云端审计与企业安全能力。
  - 高可用与弹性扩缩容。

## 3.3 统一运行模型
- `npm run dev` 直接在本机运行应用。
- 代码同一套，通过环境变量切换 local/cloud 配置。
- 禁止出现“本地一套逻辑、云上一套逻辑”。

## 4. MVP 技术骨架（最小集）

## 4.1 服务组件
- `web-app`: 前端应用（列表视图 + 对比视图）。
- `api-service`: REST/GraphQL API、鉴权、Project 管理。
- `agent-worker`: 调用 OpenAI Agents SDK，生成 Evidence/Change 建议。
- `change-engine`: 串行应用 Change，产出 diff/version。
- `policy-engine`: 硬约束校验与冲突记录。
- `projection-service`: World Model -> Views。

## 4.2 数据组件
- `PostgreSQL`: 业务主存储。
- `Redis`: Project 串行锁 + 异步任务队列。
- `Object Storage`: Evidence 原文与附件。

## 4.3 最小数据表（MVP）
- `projects`
- `evidence_items`
- `world_entities`
- `world_edges`
- `changes`
- `change_diffs`
- `world_versions`
- `policy_events`

## 5. MVP 工程任务拆解（6 周）

## Week 1：仓库与基础设施
目标：仓库可跑、服务可起、环境可切换。
- Task 1：创建 monorepo 结构（`apps/web`、`apps/api`、`apps/worker`、`packages/core`）。
- Task 2：落地本地/云环境变量模板（数据库、缓存、对象存储地址）。
- Task 3：统一配置系统（env schema + dev/prod profile）。
- Task 4：CI 基线（lint/test/typecheck）。

完成标准：
- 新人 15 分钟内可本地启动。
- CI 对主分支强制生效。

## Week 2：Project + Evidence 基础链路
目标：Project 与 Evidence 可创建、可查询、可追溯。
- Task 5：`projects` 与 `evidence_items` 表及迁移脚本。
- Task 6：Project API（创建、更新目标、读取详情）。
- Task 7：Evidence API（手工录入 + 来源元信息）。
- Task 8：Object Storage 接入 Evidence 原文。

完成标准：
- 任一 Evidence 均可追溯 source/time/project_id。

## Week 3：World Model + Versioning
目标：世界模型可落库并具备版本能力。
- Task 9：`world_entities`/`world_edges` 数据层实现。
- Task 10：`world_versions` 快照索引机制。
- Task 11：读取指定版本 World 的查询接口。
- Task 12：版本回滚 API（基础版）。

完成标准：
- 同一 Project 至少可稳定回滚 3 个版本。

## Week 4：Change Engine + Policy
目标：变更可串行应用并受规则约束。
- Task 13：定义 `Change` 最小 DSL（`move|replace|remove`）。
- Task 14：`changes` + `change_diffs` 持久化。
- Task 15：Project 级串行锁（Redis lock + queue）。
- Task 16：最小 Policy（3 硬约束 + 2 软偏好）。
- Task 17：冲突事件写入 `policy_events`。

完成标准：
- 并发提交变更时，不出现版本分叉与脏写。

## Week 5：Agent Worker 接入 OpenAI SDK
目标：Agent 能从 Evidence 生成结构化建议，并走 Change 流程。
- Task 18：`AgentRuntime` 接口定义（屏蔽 SDK 细节）。
- Task 19：OpenAI Agents SDK 适配器实现。
- Task 20：结构化输出约束（JSON schema + server 校验）。
- Task 21：Agent 提议变更 -> 人工确认 -> apply。

完成标准：
- Agent 输出不能直接写 World，必须先形成 Change 提案。

## Week 6：Views + 审计页 + 上线准备
目标：用户可看结果、看证据、看变更路径。
- Task 22：主视图（候选列表或时间线）。
- Task 23：对比视图（成本/地图/风险三选一）。
- Task 24：审计页（Evidence -> Change -> Version）。
- Task 25：基础观测（日志、指标、trace id）。
- Task 26：灰度发布与回滚脚本。

完成标准：
- 任一推荐项可在 UI 中追溯到其证据与变更链。

## 6. MVP 非功能要求（最低）
- 鉴权：最小账号体系（邮箱登录或 magic link）。
- 安全：所有写操作记录操作者与时间戳。
- 性能：单 Project 变更应用 P95 < 2s（不含外部采集）。
- 可靠性：Worker 失败可重试，不重复提交同一 Change。

## 7. 当前风险与应对
- 风险 1：LLM 输出不稳定。
  - 应对：强 schema 校验 + 失败回退到人工确认模式。
- 风险 2：并发变更冲突。
  - 应对：Project 级串行锁 + 幂等 change_id。
- 风险 3：证据质量参差。
  - 应对：Evidence 置信度字段 + 最低证据阈值。

## 8. 决策记录（更新）
- DR-01：MVP 编排引擎固定为 `OpenAI Agents SDK (TS)`。
- DR-02：MVP 不采用 `Pi Agent` 与 `Claude Agent SDK` 作为核心链路。
- DR-03：`Project` 为业务域对象，自建于业务数据库。
- DR-04：`Cloud-first + Local-dev`，不做 local-first 产品路线。
- DR-05：MVP 周期按 6 周任务计划推进。

## 9. 参考资料（官方）
- OpenAI Agents SDK (JS): <https://github.com/openai/openai-agents-js>
- OpenAI Agents JS Sessions: <https://openai.github.io/openai-agents-js/guides/sessions/>
- OpenAI Agents JS State: <https://openai.github.io/openai-agents-js/guides/state/>
- OpenAI Responses Conversation State: <https://platform.openai.com/docs/guides/conversation-state?api-mode=responses>
- OpenAI Projects API: <https://platform.openai.com/docs/api-reference/projects>

## 10. OpenClaw 参考（已吸收）
- 采用 `Skill-first`：先固化场景技能（旅行/购车），而不是先堆工具。
- 采用 `Config-first tools`：搜索与 MCP 都走配置注入，避免与模型供应商强绑定。
- 采用 `Evidence-first`：无论是 `search_web` 还是 MCP 工具，都统一沉淀为 Evidence（`tool_result` / `mcp_result`）。
- 采用 `Runtime adapter`：业务仍通过 `AgentRuntime` 接口调用，SDK/MCP 细节不泄漏到 API 层。
