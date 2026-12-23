---
managed_by: devflow
name: devflow-diagnose
description: devflow 工作流自身诊断与日志排查（与业务代码调试解耦）。用户说「查 devflow 日志」「排查 devflow 报错」「devflow 诊断」「/devflow-diagnose」「devflow logs」或遇到 devflow CLI 报错、门禁拦截、状态机异常、Codex 钩子/MCP 故障时使用。
---

# devflow-diagnose -- devflow 诊断与日志排查

本技能专门排查 `devflow` 工具本身（CLI、硬门禁、状态机与宿主适配器），与业务代码调试（`devflow-debug`）解耦，兼容任意支持 `~/.agents/skills` 的 Agent（Codex、pi、Claude Code 等）。

**红线：诊断阶段默认只读，严禁手工篡改 `state.json` 或绕过硬门禁。**

## 1. 取证顺序

按统一 CLI 寻址顺序（`devflow` -> 本仓库 `node devflow/bin/devflow.mjs` -> 用户级 `node ~/.agents/devflow/bin/devflow.mjs`）优先读取结构化日志与安装健康状态：

```bash
devflow logs --tail 20 --json
devflow logs --channel codex-adapter --tail 20 --json
devflow install --verify
```

若 CLI 本身无法启动（如 Node 版本过低、安装损坏或语法报错），直接只读查阅 `~/.agents/devflow/logs/` 下的 `cli.jsonl`、`codex-adapter.jsonl`（含轮转备份 `.1.jsonl`--`.3.jsonl`）；若环境设置了 `DEVFLOW_LOG_DIR`，则读对应目录。

## 2. 三类故障精准分诊

- **`gate-fail`（退出码 1，门禁拦截）**：先核对 `planDir`、`phase`、完整 `errors` 列表与 `details.verifyLog`。
  - 批准文档哈希漂移 -> 确认是否确需改需求/方案，走 `devflow gate <1|2> reopen <planDir>` 正式回门。
  - 代码指纹失效 -> 提交改动后补跑 `devflow verify` 与独立 `devflow review`。
  - 缺红测 / 0 条测试 / 反作弊拦截 -> 读 `details.verifyLog` 核实真实输出与测试 diff，补齐有效红绿验证。
  - 人工清单未勾 -> 核对 `manual-test.md` 待勾项，由用户确认勾选（不得私自代勾）。
- **`runtime-error`（退出码 2，运行期异常）**：结合 `argv`、`message` 与 `stack` 前 3 帧区分：
  - 参数拼写/缺值或状态阶段不匹配 -> 对照 `devflow --help` 与 `devflow status <planDir>` 修正调用。
  - 确属 `devflow` 源码缺陷或跨平台边界 bug -> 转入 `devflow-debug` 四步闭环修根因并补回归测试。
- **`adapter-error`（`codex-adapter` 通道，静默异常）**：按 `source`（`session-hook` / `context-mcp`）与 `stage`（`parse-stdin-json`、`upsert-session-map`、`read-rollout`、`handle-message`）定位，并核对 `devflow install --verify` 结果。

## 3. 诊断汇报格式

只读取证完毕后按四块简洁输出，待确认或按已有授权再执行恢复/修复：

1. **日志证据**：时间、通道、命令 / 来源模块与关键报错原文。
2. **根因定位**：精确到文件、阶段或门禁约束（区分调用误用与源码缺陷）。
3. **影响范围**：受影响的计划目录、任务或宿主适配器。
4. **最小恢复或修复动作**：下一步可验证的单一明确方案。
