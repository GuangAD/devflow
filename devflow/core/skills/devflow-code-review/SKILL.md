---
managed_by: devflow
name: devflow-code-review
description: devflow 代码评审。用户说“按 devflow 评审”“/code-review”或要求独立 reviewer 做规格符合与代码质量双裁决、门 3 终审时使用。
---

# code-review — 独立评审与风险深度

实施者不得给自己放行。**每个任务评审和门 3 整特性终审都必须由独立 reviewer subagent 执行**；controller 或 implementer 的自审不能闭合评审，不能把自审写成独立评审，也不在流程内自动降级。

## 评审执行与核查深度

所有任务的初审与复审都由独立 reviewer subagent 执行，风险档位只调整核查深度：

| 改动 | 评审执行 | 核查深度 |
|---|---|---|
| 纯文档、样式、局部内部逻辑，且用例覆盖行为 | 独立 reviewer subagent | 常规规格符合与 diff 检查 |
| 一般行为 | 独立 reviewer subagent | 核查行为、边界与受影响测试证据 |
| 公共接口、数据结构、并发、权限、安全、跨模块消费、难回滚、高风险 | 独立 reviewer subagent | 严格规格符合、集成/E2E 与回滚证据核查 |

判不出来按高风险处理。没有可用 subagent 时不得自审替代或自动降级：停下向用户报告，由用户决定暂停或明确授权例外；门 3 不得把自审写成独立终审。

## 初审输入

按 [references/reviewer-prompt.md](references/reviewer-prompt.md) 提供：

- 当前任务包或 plan 的 Tn 节，以及 requirements 中直接相关 AC 与约束；
- plan/spec 中相关接口、数据结构和验证映射；
- `<计划目录>/.review/Tn/change.patch`，范围是 `BASE..工作区` 或 `BASE..HEAD`；
- 实现材料作为未核实主张：implementer 报告；若由 controller 直接实现，则为 controller 的实现说明；
- **controller 亲自运行的验证命令、退出码、条数和日志路径**，这才是测试证据。

diff 和报告按任务隔离，多轮修复放 `round-N/`。首次使用确保 `.gitignore` 含 `**/.review/`。 reviewer 只读，不改工作区、不提交、不派子代理；命令类核查交 controller。

## 裁决

规格符合：缺失、夹带、误解、AC 或技术不变量是否兑现。代码质量：真实行为测试、错误处理、模块边界、兼容性、过度构建。无法从 diff 判断的标 ⚠️，由 controller 核实。

每条发现带 `文件:行号` 和理由。行号先与源码核对，patch 坐标偏移不得直接变成产品改动。

## 分级与处置

- **Critical**：错误行为、数据破坏、安全问题、测试伪造、绕过批准门。立即暂停并询问用户；不得自动修复后继续，不得挂起。
- **Important**：需求缺失、脆弱实现、明显维护风险。修复、重跑受影响验证并范围收窄复审；同一发现两轮未闭合且影响下游或验收时升级用户。
- **Minor**：风格、命名、可选优化。记录，不进修复轮，门 3 汇总。

方案性偏离按 dev 变更分级回门，不由 reviewer 或 controller 私下接受。守卫用例的反向验证按 tdd 留痕，缺失则发现未闭合。

复审优先 resume 原 reviewer；否则用 [references/re-review-prompt.md](references/re-review-prompt.md) 新派，只验证原发现和修复新增问题，不重新漫审。

## 整特性终审

整特性终审必须由独立 reviewer subagent 执行。输入是 AC 追溯矩阵、跨任务接口、完整 diff、controller 最终验证、人工结论、任务评审记录（含 reviewer 与轮次）和未闭合发现。先查 AC 与跨任务接线，对疑点再读对应 diff，不机械重读所有任务材料。

终审同样遵守 Critical / Important / Minor 处置。每个修复必须有对应复审；未闭合 Critical 不进 awaiting-gate-3，未验证项不能写成通过；没有独立 reviewer subagent 评审不得关闭门 3。
