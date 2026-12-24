# devflow -- 轻量 CLI 驱动的对话式验收开发工作流

用户全程通过自然语言与 LLM 对话推进开发直到结束，零依赖 Node CLI（`devflow`）在后台自动负责状态机、哈希冻结、计时、真跑取证、静态反作弊、代码指纹防漂移评审与只读结果渲染。

v6.0.0 将常驻共享技能从 12 个（~105 KB）收拢为 **8 个高内聚技能（≤ 35 KB，含 7 个核心开发技能与 1 个独立诊断技能 `devflow-diagnose`）**，统一跨平台安装器取代 Windows 专用 `install.ps1`，并将 Codex 上下文适配器重构为「仅 `SessionStart` 单钩子 + MCP 按需直读 rollout」，日常工具调用零写盘开销。

## 安装与加载（Windows / macOS / Linux）

```bash
node devflow/bin/devflow.mjs install --targets codex,pi,claude
```

安装内容：

- **8 个共享技能**：`~/.agents/skills/devflow*`（`devflow`、`devflow-tdd`、`devflow-review`、`devflow-grilling`、`devflow-debug`、`devflow-diagnose`、`devflow-inspect`、`devflow-docs`），Codex 与 pi 均可发现。
- **CLI 运行时**：`~/.agents/devflow/`（完整拷贝 `bin/` 与 `lib/`），彻底解决用户级安装后找不到检查器的问题。
- **pi 扩展**：`~/.pi/agent/extensions/devflow-context-meter.ts`（只读 `context_usage` 工具，零事件钩子）。
- **Codex 适配器**：`~/.codex/devflow/`；在 `~/.codex/hooks.json` 仅注册 `SessionStart` 单钩子（自动清理旧版高频钩子并保留用户既有钩子），并注册只读 MCP `devflow-context`。首次使用需在 Codex `/hooks` 审阅并信任新钩子。
- **Claude Code 适配**：将 8 个技能与原生上下文 Mod（`devflow-context`，基于 `$.tool.register` + `$.session.usage()` 进程内直读实时窗口，无需 MCP 子进程、不修改 `~/.claude/settings.json`）安装到 `~/.claude/skills/`，下个会话自动加载（需 Claude Code ≥ v2.1.287）。
- 支持 `--verify` 校验安装、`--uninstall` 干净卸载、`--force` 覆盖非托管文件。

## 纯对话三道门主流程

```text
一句话提出需求
  → 门 1（需求方案 + 可断言评判标准 requirements.md）→ 用户确认
  → 门 2（解决方案 + 可测试架构 Seam + 代码蓝图 plan.md & tasks/Tn.md）→ 用户确认
  → 门间零打断自治（T1..Tn 实现 / CLI 真跑验证与反作弊 / 独立评审 / 修复换脑 / 全量+E2E / 双轴终审）
  → 门 3（代码实现 + CLI 只读 result.md + 精简 implementation.md + 极简 manual-test.md）→ 用户验收
```

- **CLI 幕后护航**：用户无需手敲任何 `devflow` 命令，所有状态流转与硬门禁均由 Agent 在后台自动执行。
- **硬门禁防跑偏**：LF 归一化 SHA-256 冻结批准物；高风险任务强校验 `--red` 先红后绿；`verify` 扫描 diff 新增 `.skip` / `#[ignore]` 并拦截 0 条测试；`review` 绑定代码指纹，改代码即失效强制复审；`manual-test.md` 未勾选 `- [ ]` 强阻断关联 AC 标「通过」。
- **门间零非必要打断**：除三道确认点及硬熔断例外（不可逆红线、突破边界、3 轮换脑仍未闭合、主会话上下文 ≥ 65%），全程连续自治执行到底。

## 自检与测试

```bash
npm test
npm run check
node devflow/bin/devflow.mjs --help
```

## 文档

- 使用与结构：[devflow/README.md](devflow/README.md)
- 能力契约：[devflow/core/CAPABILITIES.md](devflow/core/CAPABILITIES.md)
- 维护边界：[devflow/DESIGN.md](devflow/DESIGN.md)
- 进度与实测：[devflow/ROADMAP.md](devflow/ROADMAP.md)
- 领域术语：[CONTEXT.md](CONTEXT.md)
- 决策记录：[docs/adr/](docs/adr/)

## 许可

MIT。
