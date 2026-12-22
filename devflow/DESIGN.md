# devflow 设计与维护

## 当前设计

| 决策 | 选择 | 理由 |
|---|---|---|
| 核心驱动 | AC → 任务 → 验证 → 证据 → 验收 | 完成声明必须能独立追溯 |
| 宿主边界 | core 是工作流唯一真源；共享 skills 装到 `~/.agents/skills`，pi 装 context extension，Codex 装 hook + MCP 适配器 | Codex 与 pi 共用同一份 skills，不复制 adapter skills 或 prompts |
| 批准物 | requirements 与 plan 冻结，run 持续更新 | 批准快照不再被进度勾选污染 |
| 文档规模 | 默认四份产物 + 门 3 人工测试与实现说明 + 每任务 `tasks/Tn.md`；`spec.md` 仅多模块/任务共用复杂契约按需并纳入 `plan_hash` | 标准路径任务包确定；共享契约可追溯，单模块不拆 spec |
| 状态 | run.md 显式 phase + 批准哈希 | 恢复不靠文件存在或 checkbox 猜测 |
| 耗时 | run.md 的耗时账记录阶段与任务（实现/验证/评审与修复分列），result.md 只放耗时摘要 | 看时间花在哪；用户等待单列，不混入执行耗时 |
| 大需求 | 薄主计划 + 任务索引 + 每任务自包含契约 + 批准边界内细化 | 计划不内联变长，任务上下文不丢失 |
| 执行 | 风险决定实现通道；所有评审与整特性终审由独立 reviewer subagent 执行 | 低风险实现省成本，但评审不靠自审；风险只调整验证深度 |
| 并行 | 默认串行，独立 worktree 等条件齐备才并行 | 避免共享工作区冲突与分叉历史 |
| 临时产物 | 当前计划 `.review/Tn/`，持久证据 `verification/` | 多需求、多任务、多轮修复互不覆盖 |
| 证据 | controller 新鲜运行与完整日志检查 | implementer 不能自证通过 |

## 唯一事实来源

- 主状态与阶段：`core/skills/devflow-dev/SKILL.md`。
- AC 写法：`core/skills/devflow-dev/references/requirements.md`。
- 切片、风险与滚动计划：`core/skills/devflow-dev/references/planning.md`。
- 实现、验证去重与失败处置：`core/skills/devflow-dev/references/execution.md`。
- 最终验收与人工测试文档：`core/skills/devflow-dev/references/acceptance.md`（模板 `core/skills/devflow-dev/references/templates/manual-test.md`）。
- 实现蓝图与实现说明：`plan.md` 第 3 节在门 2 批准实现蓝图（目标 Mermaid 图、状态归属、关键机制与不变量、取舍与适用前提）；门 3 的 `implementation.md` 面向未参与实现的审查者，以最终代码为准说明改动总览、模块关系、场景逻辑路径、类型/类与数据结构、函数/方法实现、数据状态与机制、决策与风险自评、验证可信度与判断点（模板 `core/skills/devflow-dev/references/templates/implementation.md`）。
- TDD、评审、证据分别只由同名技能定义；其他文档引用，不另写相反口径。
- 可机械检查的不变量由 `src/workflow-check.mjs` 执行，不在多份自查清单里重复维护。

## 维护边界

- `core/skills/devflow-dev/SKILL.md` 保持 20,000 字节以内，细节进 references。
- pi 扩展只报上下文读数，不注入策略；阈值归 core execution。Codex hook 只写快照、MCP 只报数，口径为原始 `tokens / context_window`。
- 新增宿主只写能力与入口说明；不得复制 core 的门点、AC、证据与评审规则。
- 检查器保持零运行时依赖，只读检查，不擅自改状态或提交。
- 批准哈希只证明文件未变，不证明用户真实理解了内容；门点呈报仍需突出决策。
- 快速路径用于局部低风险改动，不适用于数据、权限、安全、并发和公共契约。
- 修改主流程后更新 `analysis/18-acceptance-driven-workflow.md`、CONTEXT 术语和相关 ADR；历史分析不当作当前契约。
- 每次改动跑 `npm run check`；影响流程行为时用真实项目实跑并记录 ROADMAP。

## 有意不做

不做通用项目管理平台，不默认并行，不为所有任务强制派 implementer，不增加更多文档档位，不用静态 PASS 代替真实验收。
