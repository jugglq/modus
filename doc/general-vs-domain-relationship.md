# 通用场景与专用场景关系说明 v0.1

## 1. 结论先行
`Project / Evidence / World Model / Change / View / Policy` 是通用内核概念，不属于旅行专用。

旅行不是“另一个系统”，而是给通用内核加载的一套 `Template`（领域模板包）。

## 2. 三层结构：通用、模板、实例

### Layer A: 通用内核（Constitution Layer）
定义产品不可变的抽象闭环与不变量：
- 闭环：`Project -> Evidence -> World Model -> Change -> World Model -> View`
- 不变量：证据可追溯、变更增量化、视图同源、策略可审计。

### Layer B: 领域模板（Template Layer）
给通用内核注入“某个领域的默认约定”，但不改变内核概念：
- 领域词汇（实体与关系命名）。
- 默认视图组合（先看时间还是先看空间）。
- 默认策略（硬约束/软偏好优先级）。
- 默认证据连接器（常用数据源类型）。

### Layer C: 项目实例（Project Instance Layer）
用户在某个模板上启动具体项目：
- 具体目标、预算、时间、偏好。
- 具体证据流与变更历史。
- 具体可执行世界模型版本。

## 3. 核心新概念：Template
一句话定义：`Template` 是“把通用内核参数化为某个领域默认工作方式”的配置与语义包。

最小职责：
- 不创造新闭环，只绑定领域默认值。
- 不替代 `World Model`，只规定其领域骨架和术语。
- 不替代 `Policy`，只提供可覆写的默认规则。

## 4. 通用到专用的映射表（以旅行为例）

| 通用概念 | 通用语义 | 旅行模板中的具体化 |
|---|---|---|
| `Project` | 目标驱动任务空间 | 一次旅行规划任务（目的地、时长、预算、偏好） |
| `Evidence` | 可追溯事实输入 | 航班/酒店/地图/天气/用户偏好 |
| `World Model` | 可演化结构化世界 | Trip Graph（Trip/Day/Activity/Place/Stay/Transport） |
| `Change` | 增量修改指令 | 挪动行程、替换住宿、删减活动 |
| `View` | 同源模型投影 | 时间轴、地图、预算表 |
| `Policy` | 约束与冲突治理 | 时序不重叠、地理可达、预算上限、偏好排序 |

结论：专用场景不是新概念集合，而是“同一概念集合的领域参数化”。

## 5. 关系图（概念图）

```mermaid
graph TD
    Core["Constitution Core (6 Concepts)"] --> Template["Template Pack (Domain Defaults)"]
    Template --> Instance["Project Instance"]
    Instance --> Project["Project"]
    Instance --> Evidence["Evidence"]
    Instance --> World["World Model"]
    Instance --> Change["Change"]
    Instance --> View["View"]
    Instance --> Policy["Policy"]
    Change --> World
    Evidence --> World
    Policy --> Change
    World --> View
```

## 6. 从“旅行专用”到“通用 OS”的演进路径

1. 单模板阶段（旅行）
- 目标：验证闭环是否成立，不追求跨领域复用。
- 产出：旅行模板 v1（词汇、视图、规则、连接器）。

2. 多模板阶段（旅行 + 会议筹备 + 搬家）
- 目标：验证 6 概念在不同领域保持不变。
- 产出：多个模板共享同一变更引擎与同一模型生命周期。

3. 模板平台阶段
- 目标：模板可安装、可版本化、可组合。
- 产出：Template Registry（模板注册、升级、兼容性声明）。

4. 通用 OS 阶段
- 目标：用户先建世界，再选模板增强，而不是先选固定应用。
- 产出：以世界模型为核心交付物的通用任务操作系统。

## 7. 产品边界判断标准

如果一个新领域可以只通过“新增模板”接入，而不用改 6 概念闭环，则系统在走向通用 OS。

如果每进一个领域都要改核心概念或改闭环，则系统仍是垂直应用，不是通用 OS。

---

一句话总结：
旅行是 `Template`，不是核心；核心是可复用的 6 概念闭环。
