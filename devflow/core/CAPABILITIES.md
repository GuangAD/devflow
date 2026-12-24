# devflow 宿主能力契约

devflow 核心工作流只依赖以下能力，不绑定具体宿主的命令或工具名。

## 必需能力

- **文件与命令执行**：可读写工作区文件，并在后台运行零依赖 Node CLI（`devflow`）与项目测试命令。
- **三道门对话确认**：可在门 1、门 2、门 3 停下等待用户自然语言确认；门之间连续自治推进，不打断用户。
- **独立子代理（fresh context）**：可为普通/高风险任务的 implementer 与所有独立 reviewer 派发新上下文窗口；无可用子代理时停下报告，禁止自审闭合。

## 可选能力

- **上下文读数（`context_usage`）**：pi 由 `adapters/pi/context-meter.ts` 提供；Codex 由 `SessionStart` 轻钩子 + `adapters/codex/context-mcp.mjs` 按需直读 rollout 提供；Claude Code 由 `adapters/claude/` 原生 Mod 通过 `$.tool.register` + `$.session.usage()` 在进程内提供（零外部子进程、不改 `settings.json`）。主会话上下文 ≥ 65% 时（无论宿主是否支持自动压缩），在当前任务提交边界交接，不中途打断。
- **跨会话恢复**：以计划目录 `state.json` 为唯一状态真源，新会话通过 `devflow status` 精确续跑，不依赖会话记忆。
