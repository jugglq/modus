# Project vs Conversation 与项目结构草案 v0.1

## 1. 结论先行
`Project` 和 `Conversation` 在“承载上下文”上有相似性，但它们不是同一概念层级。

- `Conversation`：交互过程容器（时间轴、消息、会话状态）。
- `Project`：业务任务容器（目标、证据、世界模型、变更、版本、规则）。

一句话：
`Conversation` 是“如何交流”，`Project` 是“要交付什么”。

## 2. 相似点与差异

## 2.1 相似点
- 都承载上下文。
- 都会跨多轮持续。
- 都需要可追踪历史。

## 2.2 差异点
- 时间维度：
  - `Conversation` 以消息时间线为核心。
  - `Project` 以任务状态演化为核心。
- 数据中心：
  - `Conversation` 中心是消息和会话状态。
  - `Project` 中心是 World Model 与版本。
- 可替代性：
  - `Conversation` 可更换或并行多个。
  - `Project` 是主聚合根，不可被对话替代。
- 系统动作来源：
  - 没有用户对话时，系统也可能基于证据或策略推进 `Project`。

## 3. 推荐关系建模

关系建议：
- `1 Project : N Conversations`
- `1 Project : N Evidence`
- `1 Project : N Changes`
- `1 Project : N WorldVersions`

约束建议：
- 任何会改变业务结论的动作，都必须落为 `Change` 并绑定 `project_id`。
- `Conversation` 只提供意图输入，不直接写 World Model。

## 4. 概念关系图

```mermaid
graph TD
    Project["Project (业务主容器)"] --> World["World Model"]
    Project --> Evidence["Evidence"]
    Project --> Change["Change"]
    Project --> Policy["Policy"]
    Project --> Conv["Conversations (1..N)"]
    Conv --> Intent["User/Agent Intent"]
    Intent --> Change
    Change --> World
    Evidence --> World
    Policy --> Change
```

## 5. 项目结构（Monorepo 草案）

```text
modus/
  apps/
    web/                    # 前端应用：视图与交互
    api/                    # 对外 API：Project/Evidence/World/Change/Policy
    worker/                 # Agent 编排与异步任务执行
  packages/
    domain-core/            # 6 概念领域模型与业务规则接口
    shared-types/           # DTO、事件、schema、类型定义
    agent-runtime/          # OpenAI Agents SDK 适配层（统一接口）
    change-dsl/             # Change 语义定义与解析器
    policy-rules/           # 可插拔规则集（硬约束/软偏好）
    projection-engine/      # World -> Views 投影逻辑
    observability/          # 日志、trace、metrics 封装
  infra/
    db/
      migrations/           # 数据库迁移脚本
      seeds/                # 本地示例数据
    ci/                     # CI 配置（lint/test/typecheck）
  env/
    .env.local.example      # 本地数据库/缓存地址模板
    .env.cloud.example      # 云服务地址模板
  doc/
    *.md
```

## 6. 最小边界说明（避免过度设计）
- `apps/api` 不直接依赖 OpenAI SDK。
- `apps/worker` 通过 `packages/agent-runtime` 访问模型能力。
- `packages/domain-core` 不依赖具体数据库与具体模型厂商。
- `Conversation` 相关模型放在 `apps/api` 的应用层，不进入领域核心。

## 7. 后续开发前需要先定的 3 件事
1. `Project` 的最小字段（Goal/Scope/Context 到什么粒度）。
2. `Conversation` 与 `Change` 的绑定策略（每条消息都产出 Change 还是显式确认后产出）。
3. MVP 首个模板（旅行或购车）固定后再定义首版 schema。
