---
managed_by: devflow
name: devflow-dev
description: 验收驱动的主开发工作流。用户说“用 devflow 开发”“按验收驱动流程开发”“启动 dev 工作流”“/dev”或要求 requirements/plan/run/result 与三道门时使用。
---

# dev — 验收驱动开发工作流

命令启动，人守三道门，agent 在门之间自治。核心链条是：

`AC → 任务 → 验证 → 证据 → commit → 验收结果`。

按需读取底层纪律：`devflow-grilling`（需求不清）、`devflow-debugging`（需要复现）、`devflow-tdd`（行为实现）、`devflow-code-review`（评审）、`devflow-verification`（任何完成声称）、`devflow-domain-docs`（真实长期知识变化）。

## 0. 进入与恢复

读 [references/intake.md](references/intake.md)，先读需求、相关代码、项目约定和已有计划，再决定快速路径或标准路径。

已有 `docs/plans/<...>/run.md` 时，不重新开始：读取 phase，运行包内 `src/workflow-check.mjs <计划目录>`，核对批准哈希、工作区与 git 后回到对应阶段。`/dev-resume` 也只走这条路径，不复制主流程。

标准路径在 `docs/plans/<YYYY-MM-DD>-<slug>/` 建以下产物：

- `requirements.md`：门 1 批准的需求与 AC，批准后冻结。
- `plan.md`：门 2 批准的技术路径与任务索引，批准后冻结。
- `run.md`：执行状态、批准哈希、任务记录与偏离、耗时账（阶段 + 任务实现/验证/评审与修复），持续更新。
- `manual-test.md`：门 3 前按模板生成的人工测试文档（无人工验收项时在 result 标注不适用，不要求本文件）。
- `implementation.md`：门 3 前的实现说明（实际结构与数据流对照批准蓝图、机制落点与证据、实际偏离与新增判断点；不重复 plan 已批准的设计/取舍；标准路径必需，快速路径省略）。
- `result.md`：门 3 前的逐项验收结果。

标准路径每个任务写 `<计划目录>/tasks/Tn.md`（模板 `references/templates/task.md`）；`plan.md` 第 4 节只放任务索引，不内联任务详情；同一数据结构/跨模块接口契约被多个模块或任务共同消费且 plan 第 2 节无法唯一承载时，才创建 `spec.md`（模板 `references/templates/spec.md`）并纳入门 2 批准。临时评审产物放 `<计划目录>/.review/<任务号>/`，长期证据放 `<计划目录>/verification/`。仓库 `.gitignore` 必须包含 `**/.review/`。

包内检查器定位：`devflow-dev/SKILL.md` 向上三级即包根，检查器为 `<包根>/src/workflow-check.mjs`。本仓库开发时运行 `node devflow/src/workflow-check.mjs <计划目录>`；用户级安装后使用安装脚本打印的检查器绝对路径。

## 1. requirements.md 与门 1

接到需求时记录 `耗时账` 的 `需求与门 1` 开始时间；门 1 批准后回填结束、总耗时、用户等待与执行耗时。

按 [references/requirements.md](references/requirements.md) 和模板写需求，并用模板创建 `run.md`，phase 为 `draft-requirements`。

每条 AC 必须有稳定 ID、前置、操作、可观察预期和独立判定依据；高风险行为补失败、边界、兼容与回滚。需求不写函数名、文件路径和任务号。

完成后把 phase 改为 `awaiting-gate-1`，只呈报：目标与非目标、AC、用户必须拍板的取舍、未定项与风险。**停下等明确批准。**

批准后：

1. 在 run.md 写 `requirements_approval: approved` 与 requirements 文件 SHA-256。
2. 把 phase 改为 `draft-plan`，运行检查器。
3. 只有真实长期判断才登记 `DECISIONS.md`；够 ADR 三关的决策才新增 ADR。
4. 用户已要求完整流程执行时，按项目授权提交需求与长期决策；未授权提交则保留工作区并明确说明。

此门前不写实现代码、不装依赖、不搭架子。批准后的 requirements 改动会使哈希失效，必须回门 1。

## 2. plan.md 与门 2

进入计划阶段时记录 `耗时账` 的 `计划与门 2` 开始时间；门 2 批准后回填结束、总耗时、用户等待与执行耗时。

按 [references/planning.md](references/planning.md) 从 AC 和风险出发，读代码求证后写计划。

计划至少包含：技术方案、实现蓝图与关键机制（目标 Mermaid 图或单点说明、状态所有权、机制不变量、取舍与适用前提）、模块影响、人工验收草案、任务索引、`depends_on`、AC 追溯矩阵、风险与验证档位、回滚。每条 AC 都有任务和验证方式；支撑任务写技术不变量，不伪造 AC。

实现蓝图与关键取舍在门 2 确认，方案是否合适在此拍板；门 3 的 `implementation.md` 只写实际落地、证据与差异，不首次讨论方案。

标准路径在门 2 前为每个任务写完整 `tasks/Tn.md`，`plan.md` 第 4 节只放任务索引。大需求在门 2 批准整体边界、实现蓝图与里程碑；后续可按里程碑在批准边界内细化任务文件并记录 run。突破需求或用户行为回门 1；改变实现蓝图、关键机制、公共接口、数据结构、依赖或成本量级回门 2。

完成后把 phase 改为 `awaiting-gate-2`，运行检查器，只呈报：路线与代价、实现蓝图与关键机制（目标图、状态所有权、机制不变量、取舍与适用前提）、人工验收草案、任务和依赖、AC 覆盖、风险与验证方案。**停下等明确批准。**

批准后在 run.md 写 `plan_approval: approved` 与 plan 文件（存在 `spec.md` 时含 `spec.md`）的 SHA-256，phase 改为 `developing`，再运行检查器。需要提交时，需求与计划批准物分开提交，执行记录不混入批准快照。

## 3. 逐任务实现

进入实现阶段时记录 `耗时账` 的 `实现` 开始时间；每个任务完成时在「任务耗时」写一行（实现 / 验证 / 评审与修复 / 合计），不估算；最后任务提交后回填 `实现` 的结束、总耗时与执行耗时。

读 [references/execution.md](references/execution.md)。T1 前先确认 BASE、工作区、测试命令和基线结果；既有失败单独记录，不得算成本次回归。

每轮从 `depends_on` 计算可开工任务，不手工维护「挡谁」。每个任务走：

1. **准备**：记录 BASE，确认任务包、AC 或技术不变量、涉及文件、风险和验证档位。
2. **实现**：低风险、单模块局部任务由 controller 直接实现；普通和高风险任务派一个 implementer subagent（新上下文窗口，只传填好的提示与文件指针；高风险同时严格 TDD）。实现通道只看风险，不看上下文；用户要求按 dev 流程执行即按流程派发，不再索要子代理授权。implementer 不提交、不改批准物、不派子代理。
3. **任务验证**：controller 亲自跑目标与受影响测试，以及该风险档位需要的静态检查。慢速全量、构建和 E2E 只在受影响、里程碑或最终阶段运行。
4. **评审**：所有任务完成后必须派独立 reviewer subagent（新上下文窗口）执行评审；按 `devflow-code-review` 核查深度分级。Critical 立即停下问用户；Important 修复并复审；Minor 记录，不阻塞。没有可用 subagent 时停下报告，不能自审闭合。
5. **证据与提交**：核对 git status 和任务边界，把验证命令、完整日志摘要、评审、偏离、提交信息与下游结论写入 run.md，并在耗时账追加本任务行（实现 / 验证 / 评审与修复，口径见 execution.md）；实际哈希由 git log 关联，不在任务提交内记录其自身哈希。证据文件存在且可读后才能标记完成。
6. **推进**：更新 current_task 和任务状态，运行检查器，重算可开工任务；最后一个任务提交后回填耗时账 `实现` 的结束、总耗时与执行耗时。提交后读取宿主提供的上下文读数，达到 60% 时在任务边界建议换会话恢复；没有读数时按 `references/execution.md` 的可数信号降级。

同一根因连续两轮没有进展就停下报告。环境问题、既有失败、flaky test、实现错误和 reviewer 误判分开处理，不靠重复重跑制造绿色。

## 4. result.md 与门 3

按 [references/acceptance.md](references/acceptance.md) 执行：

1. 记录 `耗时账` 的 `最终验证与终审` 开始时间；跑最终全量测试、typecheck、lint、构建和计划要求的 E2E；不适用项写理由。
2. 生成或更新 `<计划目录>/manual-test.md`：按模板收齐所有自动化不可行的人工验收项，写清准备、步骤、预期、`- [ ]` 勾选项、回填区与不能自动化的原因；能提前给用户的里程碑项提前交付。
3. 派独立 reviewer subagent（新上下文窗口）做整特性终审，重点看跨任务接线、AC 覆盖与全部任务评审记录（含 reviewer 与轮次）。
4. 生成或更新 `<计划目录>/implementation.md`：以最终 diff 与 run.md 为准，对照 `plan.md` 第 3 节批准蓝图，写实际结构与数据流差异、关键机制的实际代码落点与证据、实际新增限制/代价与偏离、新增判断点和未验证项；与蓝图一致时引用 plan 图并注明无差异，有变化时重画 Mermaid 主图，涉及时序/失败分支时补时序图并配图注；不重复已批准的设计/取舍；≤ 2 屏。
5. 汇总人工测试结果：已勾选为通过，未勾选且未执行标「未验证」，不可达写「本机不可达」。更新 `manual-test.md` 的结果汇总，把需要归档的日志放入 `verification/`，生成引用 `implementation.md` 的 `result.md`，并写「耗时摘要」（阶段有效耗时；实现阶段拆成任务实现 / 任务验证 / 评审与修复；明细指向 `run.md` 耗时账）。每条 AC 只能是通过 / 失败 / 未验证 / 本机不可达；带人工验收项的 AC 在人工项未执行或未通过时不得标「通过」。
6. 回填耗时账 `最终验证与终审` 的结束、总耗时与执行耗时，并记 `人工验收与门 3` 开始时间（等待从发出验收请求起算）；phase 改为 `awaiting-gate-3`，运行检查器，呈报结论、证据路径、`implementation.md` 路径与「先看这一条」、`manual-test.md` 路径与未执行项数量、`耗时摘要`，**停下等用户验收**。

门 3 可以分别接受、退回或保留未验证项；接受的是实际状态，不强行写「全部通过」，也不把保留项改成「通过」。用户验收后回填耗时账 `人工验收与门 3` 的结束、总耗时、用户等待与执行耗时，phase 改为 `accepted`，再清理当前计划的 `.review/`。result、run、manual-test 与 implementation 引用的 `verification/` 证据不得删除。

## 5. 变更与恢复

| 新事实 | 处置 |
|---|---|
| 改用户行为、范围或 AC | 修改 requirements，作废旧批准，回门 1 |
| 改模块边界、公共接口、数据结构、依赖或成本量级 | 修改 plan，作废旧批准，回门 2 |
| 批准边界内的局部实现与任务细化 | 在 run.md 登记，继续 |
| 与当前需求无关的问题 | 记 backlog，不顺手扩大范围 |

恢复时只信 run.md、批准文件、证据和 git，不信会话记忆。检查器失败先修状态，不带着错误进入开发。任何阶段发现设计缺陷都停下报告，不在计划外绕过。
