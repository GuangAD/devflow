# devflow 宿主能力契约

devflow 主工作流只依赖这里定义的能力，不依赖具体宿主的命令、扩展或工具名。宿主适配层负责把自己的能力映射到本契约，并如实声明缺失。

## 必需能力

- **文件读写**：可在当前工作区创建、读取、更新 `docs/plans/<date>-<slug>/` 下的产物；不满足时不能使用本工作流。
- **门点等待**：可在门 1、门 2、门 3 停下并等待用户明确回答；不能把用户沉默当批准。
- **验证执行**：可运行项目检查命令并记录退出码与完整日志；不能执行时只能报告未验证，不能声称通过。
- **独立评审**：可为 implementer 与 reviewer 启动 fresh-context 子代理；不可用时必须停下，不得由 controller 或 implementer 自审替代。

## 可选能力

- **上下文读数**：宿主提供当前会话 token 用量或等价读数时，adapter 映射为只读工具 `context_usage`（pi 由扩展提供，Codex 由 hook 快照 + MCP 工具提供）；口径为原始 `tokens / context_window` 占比。没有读数时走 `devflow-dev/references/execution.md` 的三条可数信号降级。
- **会话恢复**：宿主提供跨会话恢复时用于定位 `run.md`；没有时由用户给出计划路径，核心仍从 `run.md` 的 phase 恢复。

## 适配原则

- core 不复述宿主工具名；adapter 不复述门点、AC、证据或评审规则。
- 能力缺失必须显式声明，不允许静默降级到自审或未验证通过。
- 同一份计划目录必须能被同一个 `workflow-check.mjs` 检查，结果不因宿主变化。
