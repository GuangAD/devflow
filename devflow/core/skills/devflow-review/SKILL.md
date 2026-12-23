---
managed_by: devflow
name: devflow-review
description: devflow 独立代码评审。用户说「按 devflow 评审」「/code-review」「独立 code review」或需要单任务评审与门 3 Spec/Standards 双轴终审时使用。
---

# devflow-review -- 独立评审与双轴终审

实施者不得给自己放行。每个任务评审与门 3 整特性终审必须由全新上下文的独立 reviewer subagent 执行；无可用 subagent 时停下报告，禁止自审闭合。

## 1. 防预判放行铁律

controller 派发 reviewer 时只给客观输入指针（diff 评审包、任务契约/AC、CLI 实跑验证摘要），**严禁在提示里预判放行**（不得出现「别报 X」「这最多是 Minor」「这是计划选的」）。让 reviewer 独立指出问题，再按规则处置。

## 2. 单任务评审

- 先通过 `devflow pack <dir> <Tn>` 生成带 `BASE` 祖先校验的隔离 diff 包，按 [references/reviewer-prompt.md](references/reviewer-prompt.md) 派发独立 reviewer。
- reviewer 只读不改代码、不提交、不派子代理；每条发现带 `文件:行号` 与理由；无法从 diff 判断的标 `⚠️` 交 controller 核实。
- 复审优先 resume 原 reviewer，或按 [references/re-review-prompt.md](references/re-review-prompt.md) 做范围收窄复审，只核原发现与修复新增风险。

## 3. 门 3 双轴并行终审

整特性终审同时派发两个互不污染上下文的独立 reviewer subagent 并行执行，分栏汇总、不合并打分：

- **Spec 轴**：核对门 1 AC、门 2 架构蓝图、跨任务接线完整性与范围外夹带（scope creep）。
- **Standards 轴**：核对项目规范与 12 条 Fowler 代码坏味道基线（Mysterious Name、Duplicated Code、Feature Envy、Data Clumps、Primitive Obsession、Repeated Switches、Shotgun Surgery、Divergent Change、Speculative Generality、Message Chains、Middle Man、Refused Bequest）。项目规范优先，跳过 linter 已覆盖项；坏味道标为判断建议而非硬违例。

## 4. 分级与门间自治处置

- **实现层 Critical**（错写、漏写、测试伪造、安全漏洞，且正确行为已在门 1/门 2 明确）与 **Important**：自动进入修复环修掉并强制独立复审，**不中途打断用户**；3 轮（含第 3 轮换脑）仍未闭合再熔断上报。
- **方向 / 边界 / 红线 Blocker**：突破门 1/门 2 承诺或涉及破坏性外部操作，立即停下向用户确认。
- **Minor**：记录汇总，不阻塞推进。
