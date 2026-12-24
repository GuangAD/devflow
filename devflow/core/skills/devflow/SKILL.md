---
managed_by: devflow
name: devflow
description: 验收驱动的对话式开发主工作流（含状态恢复）。用户说「用 devflow 开发」「继续 devflow」「恢复计划」「/dev」「/dev-resume」或需要三道门与自动化验收时使用。
---

# devflow -- 对话驱动、CLI 护航的验收工作流

用户全程通过自然语言对话推进直到结束；零依赖 CLI（`devflow`）完全由 Agent 在后台静默调用，绝不把 CLI 命令丢给用户手敲。

## CLI 寻址

优先运行 `devflow`；本仓库开发用 `node devflow/bin/devflow.mjs`；用户级安装后用 `node ~/.agents/devflow/bin/devflow.mjs`。需要参数详情时运行 `--help`，不凭记忆猜测。

## 零非必要打断铁律

**唯一允许停下打断用户的白名单**：

1. **三道预定确认点**：门 1（需求澄清与方案/评判标准确认）、门 2（解决方案、架构与代码蓝图确认）、门 3（最终代码实现、技术文档与待测试清单验收）。
2. **门间硬熔断例外**：触碰破坏性或外部不可逆红线；新发现突破门 1/门 2 已定边界；同一根因经 3 轮修复（含换脑）仍未闭合；主会话上下文 ≥ 65%。

除此之外**无缝连续执行到底**：门 1 批准后直接产出并呈报门 2；门 2 批准后一口气跑完所有任务、全量/E2E 黑盒验证、双轴终审与三件套交付直达门 3，绝不在单任务后请示「是否继续」。

## 0. 进入与恢复

先运行 `devflow status` 检查是否存在未完成计划。恢复已有计划时运行 `devflow check <dir>`，严格按 `state.json` 的 `phase` 回到对应阶段继续，不凭记忆重做已批准门。旧版 v5/v4 计划目录按 CLI 提示处理，不混用状态。

单模块、无公共接口/数据结构/权限/安全/并发变动且无需人工验收的极小改动，可走快速路径（简短 AC + TDD + 实跑验证 + 诚实汇报）；其余一律走标准三道门。

## 1. 门 1 -- 需求方案与细节评判标准

读 [references/gate1-requirements.md](references/gate1-requirements.md)。先读相关代码现状，后台运行 `devflow init <slug>`，仅对影响方向、行为、验收口径或成本量级的缺口用 `devflow-grilling` 整轮澄清。

写完 `requirements.md`（每条 AC 明确可断言预期与验证属性）后，后台运行 `devflow gate 1 request <dir>`，只呈报目标/非目标、关键决策、AC 与剩余风险，停下等用户确认。

用户确认后，后台运行 `devflow gate 1 approve <dir>`，**立即无缝进入门 2**。

## 2. 门 2 -- 解决方案、技术架构与代码蓝图

读 [references/gate2-plan.md](references/gate2-plan.md)。基于代码现状设计深度模块与测试缝隙（Seam），写 `plan.md`、每个任务的 `tasks/Tn.md`（顶部 frontmatter 为元数据单一真源）及按需 `spec.md`。

后台运行 `devflow gate 2 request <dir>` 校验 DAG 与 AC 100% 映射，只呈报技术路线、架构与测试缝隙、任务切分与人工测试举证，停下等用户确认。

用户确认后，后台运行 `devflow gate 2 approve <dir>`，按项目授权提交批准物，**立即无缝进入开发闭环直达门 3**。若开发期突破已批准边界，运行 `devflow gate <1|2> reopen <dir>` 后必须停下呈报变更点并等用户再次确认，严禁自行连续 `reopen` -> `request` -> `approve`。

## 3. 门间自治 -- 逐任务实现、验证与评审

读 [references/execution.md](references/execution.md)。**同一工作区严格逐任务串行**：一次只推进一个任务直到 `task done`，严禁并行派发多个 implementer 或在上一任务评审未结束时提前开工下一任务（仅门 3 双轴只读终审允许并行）。循环运行 `devflow next <dir>` 取单个可开工任务：

1. `devflow task start <dir> <Tn>` 记录基准提交。
2. 低风险局部任务由 controller 直接实现；普通/高风险任务派发新上下文 implementer subagent（读取 [references/templates/implementer-prompt.md](references/templates/implementer-prompt.md)）。高风险任务先跑 `devflow verify <dir> <Tn> --red -- <cmd>` 留红测证据，再按 `devflow-tdd` 实现。
3. 提交改动后，controller 亲自跑 `devflow verify <dir> <Tn> -- <cmd>` 落盘真实日志与反作弊检查。
4. 运行 `devflow pack <dir> <Tn>` 生成精确 diff 包，派发独立 reviewer subagent 按 `devflow-review` 评审，用 `devflow review` 登记裁决。实现层 Critical 与 Important 自动进修复环并复审，不中途打断用户。
5. 运行 `devflow task done <dir> <Tn>` 通过硬门禁后，调用 `context_usage` 检查占比（≥ 65% 即在当前边界停下交接），否则直接进入下一个任务。

## 4. 门 3 -- 代码实现、技术文档与待测试文档

读 [references/gate3-delivery.md](references/gate3-delivery.md)。全部任务 `done` 后：

1. 运行 `devflow verify <dir> final -- <全量命令>` 与 `devflow verify <dir> final --e2e -- <黑盒命令>`（或 `--e2e-na "<理由>"`）。
2. 运行 `devflow pack <dir> final`，并行派发 **Spec 轴**与 **Standards 轴**两个独立 reviewer subagent 做双轴终审，并用 `devflow review` 分别登记。
3. 运行 `devflow render <dir>` 自动生成只读 `result.md` 与 `implementation.md` 硬事实骨架，由你补齐 `implementation.md` 的 4 块审查导读；仅存在不可自动化项时按模板写极简 `manual-test.md`。
4. 运行 `devflow gate 3 request <dir>`，向用户一次性呈报：代码实现与自动验收结论（`result.md`）、技术文档路径与「先看这一条」（`implementation.md`）、以及极简待测试清单（如有）。

用户反馈微调时在对话内直接修复、复验、复审并重渲染；用户确认验收后后台运行 `devflow gate 3 approve <dir>` 自动清理 `.review/`，工作流结束。
