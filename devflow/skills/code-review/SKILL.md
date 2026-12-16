---
name: code-review
description: 风险分级的代码评审：规格符合与代码质量双裁决，Critical 暂停问用户，Important 修复复审，Minor 记录。用于 dev 任务完成和门 3 前整特性终审。
---

# code-review — 独立性与风险匹配

实施者不得给自己做独立放行。低风险局部任务允许自审，但必须标「非独立」；公共契约、数据、并发、权限、安全、跨模块消费和高风险改动必须由独立 reviewer 裁决。

## 评审分级

| 改动 | 方式 |
|---|---|
| 纯文档、样式、局部内部逻辑，且用例覆盖行为 | 自审 + controller 验证证据 |
| 一般行为，不被其他任务或模块消费 | 按风险自审或 reviewer |
| 公共接口、数据结构、并发、权限、安全、跨模块消费、难回滚 | 独立 reviewer，不可省略 |

判不出来按高风险处理。无 reviewer 时允许知情降级，但高风险必须向用户披露并让用户选择继续、补独立评审或暂停；门 3 不得把自审写成独立终审。

## 初审输入

按 [references/reviewer-prompt.md](references/reviewer-prompt.md) 提供：

- 当前任务包或 plan 的 Tn 节，以及 requirements 中直接相关 AC 与约束；
- plan/spec 中相关接口、数据结构和验证映射；
- `<计划目录>/.review/Tn/change.patch`，范围是 `BASE..工作区` 或 `BASE..HEAD`；
- implementer 报告作为未核实主张；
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

输入是 AC 追溯矩阵、跨任务接口、完整 diff、controller 最终验证、人工结论、自审清单和未闭合发现。先查 AC 与跨任务接线，对疑点再读对应 diff，不机械重读所有任务材料。

终审同样遵守 Critical / Important / Minor 处置。每个修复必须有对应复审；未闭合 Critical 不进 awaiting-gate-3，未验证项不能写成通过。
