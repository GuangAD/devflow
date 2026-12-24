# CONTEXT -- devflow 领域词汇表

本文件只定义当前 v6.0.0 领域术语与边界。工作流入口在 `devflow/core/skills/`，CLI 内核在 `devflow/bin/` 与 `devflow/lib/`，架构决策理由在 `docs/adr/`。

## core 与 adapters

`core` 存放宿主无关的 8 个共享技能（7 个核心开发技能 + 1 个独立诊断技能 `devflow-diagnose`）与能力契约；`adapters` 仅负责宿主上下文读数适配（`adapters/codex/`、`adapters/pi/` 与 `adapters/claude/`），不复制门点、AC、证据或评审规则。

## AC（acceptance criterion）

一条可独立判定的细节评判标准，含验证属性（`确定性-可自动化` / `主观或外部环境-需人工`）、前置、操作、可观察预期与独立判定依据。AC 描述需求行为，不包含内部函数名或文件路径。

## 三道门与零非必要打断

门 1 批需求方案与细节评判标准，门 2 批解决方案、技术架构与代码蓝图，门 3 批代码实现、技术文档与极简待测试文档。用户全程通过自然语言对话推进；除三道确认点与硬熔断例外（不可逆红线、突破边界、3 轮换脑未闭合、主会话上下文 ≥ 65%），门间全程连续自治执行。

## state.json

CLI 独占读写的机器状态真源，承载 `phase`、LF 归一化批准哈希、自动阶段/任务计时、任务验证日志与反作弊结果、代码指纹绑定的评审记录与门内自主裁决。取代旧版手写 `run.md`。

## 代码指纹（code fingerprint）

只读计算当前 `HEAD`、已跟踪文件相对 `HEAD` 差异及未跟踪源码内容的 SHA-256（排除计划目录内的运行时产物）。`verify` 与 `review` 均绑定该指纹，后续任何源码改动都会立即令旧验证与旧评审失效，硬拦截「修后未复审」。

## Seam（测试缝隙）

模块对外暴露的干净公共接口边界。门 2 架构蓝图优先将核心逻辑与 UI/文件/网络/时钟等外部副作用解耦，让调用方与自动化测试穿过同一 Seam，从源头压缩门 3 人工测试项。

## tasks/Tn.md

每个任务的自包含契约文件，顶部 frontmatter（`id` / `title` / `type` / `ac` / `depends_on` / `risk` / `seam` / `verify_cmd`）是唯一元数据真源，供 CLI 推导 DAG 与可开工任务集。

## spec.md

门 2 可选共享接口与数据契约附件：仅在多模块或多任务共同消费同一数据结构/跨模块接口时创建，并在 `plan.md` 中正向引用，随 `plan.md` 与 `tasks/*.md` 一并纳入 `plan_hash` 冻结。

## result.md

门 3 的只读验收结果台账，由 `devflow render` 100% 根据 `state.json`、`manual-test.md` 勾选状态与 `git log` 自动生成，LLM 不可手改。`manual-test.md` 存在未勾选 `- [ ]` 时，关联 AC 强制标为「未验证」。

## implementation.md

门 3 面向审查者的技术实现文档：顶部「0. 机器硬事实」由 CLI 自动生成与刷新，正文由 LLM 编写 4 块高信噪比说明（先看这一条与评审导航、终态架构与核心逻辑路径、相对门 2 蓝图的偏离与取舍、风险自评与仓库长期文档回流检查）。

## manual-test.md

仅在存在机器无法自动化的人工项时生成的极简待测试文档，采用 `- [ ] **M1 ...**（关联：AC-x）` 格式由 CLI 直接解析勾选状态；全自动化覆盖时省略本文件。

## 双轴并行终审（Spec / Standards）

门 3 整特性终审同时派发两个独立新上下文 reviewer subagent 并行执行：Spec 轴查 AC、蓝图、跨任务接线与 scope creep；Standards 轴查项目规范与 12 条 Fowler 代码坏味道基线。分栏呈现、不合并打分。

## 门内自主裁决（Ruling）

门间遇到未突破门 1/门 2 边界的局部小歧义时，controller 以已批准文档为权威做出裁决，经 `devflow ruling` 写入 `state.json` 后继续推进，不打断用户，门 3 汇总呈报。

## 按需直读（Codex context_usage）

Codex 仅在 `SessionStart` 触发一次轻量钩子注入 `session_id` 并写 `session-map.json`（自动清理 7 天前条目）；仅当模型调用 MCP 工具 `context_usage` 时才直接读取对应 rollout 尾部最新 `token_count`，日常工具调用零写盘开销。
