# 0016 - 7 技能收拢、纯对话零非必要打断与双轴终审

日期：2026-12-23 | 状态：已采纳

## 背景

v5 删除 `prompts/` 后将旧命令机械升格为 12 个常驻技能（总计约 105 KB），出现套壳传达室（`devflow-dev-resume`、`devflow-dev-doc`）、命名冲突（`devflow-dev-review` vs `devflow-code-review`）以及 50 处中文文案脆性测试；同时任务间频繁停顿、60% 上下文喊停与单任务 Critical 叫醒用户，破坏了端到端对话工作流体验。

## 决策

1. 将 12 个常驻技能收拢为 **7 个核心开发技能 + 1 个独立诊断技能**（`devflow`、`devflow-tdd`、`devflow-review`、`devflow-grilling`、`devflow-debug`、`devflow-diagnose`、`devflow-inspect`、`devflow-docs`，共 8 个；将工具自身日志诊断独立于业务代码调试 `devflow-debug`），总体积硬预算维持 ≤ 35 KB。
2. 确立「纯对话推进、门间零非必要打断」契约：仅三道预定确认点与 4 类硬熔断（不可逆红线、突破门 1/门 2 边界、3 轮含换脑仍未闭合、上下文 ≥ 85% 无法压缩）允许停下问人；实现层 Critical 与 Important 门内自动修复复审。
3. 门 3 整特性终审升级为 **Spec 轴 + Standards 轴** 双独立子代理并行评审，分栏呈现不互相遮蔽。
4. 废除脆性中文文案 grep 检查，改为 `skill-structure.test.mjs` 纯结构不变量校验。

## 为什么不用 12 技能全拆或只留 1 个巨型技能

12 技能常驻系统提示词负担过重且存在套壳；合并为单一技能又会失去 `/tdd`、`/code-review`、`/grilling`、`/debugging` 等日常独立触发场景。7 技能是常驻体积与独立复用之间的平衡点。

## 后果

- 好处：大幅降低提示词税、消除命名冲突、门间体验连贯不打断、终审质量更高。
- 代价：已安装的旧 12 技能需通过 `devflow install` 更新清理。
