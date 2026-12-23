# 0017 - Codex 上下文适配器改为按需直读 rollout

日期：2026-12-23 | 状态：已采纳

## 背景

v5 的 Codex 适配器在 `~/.codex/hooks.json` 挂载了 `SessionStart`、`UserPromptSubmit`、`PostToolUse`、`Stop` 四个钩子，导致每次工具调用都要冷启动 Node 进程扫描 256 KB rollout 并重写两份 JSON，在 Windows 上既拖慢交互又存在 `renameSync` 并发 `EPERM` 风险和 `sessions/` 文件无限堆积。

## 决策

1. 砍掉 `UserPromptSubmit`、`PostToolUse`、`Stop` 三个高频写盘钩子，仅保留每会话触发一次的 `SessionStart` 钩子（`adapters/codex/session-hook.mjs`），注入 `devflow session_id` 并将路径映射写入 `session-map.json`（顺手清理 7 天前过期条目）。
2. `adapters/codex/context-mcp.mjs` 在模型实际调用 `context_usage(session_id?)` 时才按需直接从 rollout 文件尾部读取最新 `token_count`。
3. `devflow install` 自动清理旧版 devflow 残留的 4 钩子条目，并保留用户自定义钩子。

## 为什么不用继续保留快照写入

`context_usage` 仅在任务提交边界偶发调用，而 MCP 进程本身与 rollout 同机运行、可直接读文件，高频写盘快照既无必要又引入延迟和并发锁问题。

## 后果

- 好处：日常工具调用附加开销降至 0 ms、读数始终为最新 rollout 状态、消除 Windows 并发写盘冲突。
- 代价：重新安装后用户需在 Codex `/hooks` 信任新的 `session-hook.mjs` 一次。
