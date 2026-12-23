# ADR-0014：宿主无关 core 与薄 adapter

日期：2026-12-18 | 状态：已采纳；技能清单部分被 ADR-0016 收拢为 8 个共享技能（7 核心开发 + 1 独立诊断），Codex 适配器部分被 ADR-0017 取代（改为仅 SessionStart 单钩子 + 按需直读 rollout）

## 背景

devflow v5 把工作流、pi 命令、pi 扩展和技能文件放在同一层。要支持 Codex 及后续宿主时，直接复制技能会产生多份门点、AC、证据和评审规则，很快漂移；把 pi 能力写进 core 又会让其他宿主无法照做。

## 决策

将工作流契约集中到 `devflow/core/`，共享 skills 安装到 `~/.agents/skills` 并由 Codex 与 pi 共同发现；pi 只保留 context extension。不再维护 prompts 与 adapter skills。

必需能力（文件读写、门点等待、验证执行、独立评审）不能满足时不能使用完整流程；上下文读数与会话恢复是可选能力，缺失按 core 已定义策略降级。

## 理由

- 状态机、模板与检查器只有一份真源，避免跨宿主规则漂移。
- 共享 skills 只维护一份，避免 pi/Codex 两份入口漂移。
- 独立评审与证据纪律不因“宿主不支持”而被默默降级。

## 后果

- pi 命令入口改为 skill description 触发；`/dev` 等短名写在 description 中。
- Codex 与 pi 都通过用户级 `.agents/skills/` 发现 skills。
- 包结构变化不兼容旧版本，发版按 v6.0.0 处理。
