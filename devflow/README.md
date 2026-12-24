# devflow 使用与结构（v6.0.0）

零依赖 Node CLI 在后台接管状态、哈希、计时、实跑取证、反作弊与只读结果渲染；8 个高内聚共享技能装到 `~/.agents/skills`，CLI 运行时装到 `~/.agents/devflow`，Codex 与 pi 各自安装轻量上下文读数适配器。

## 标准产物

```text
docs/plans/<YYYY-MM-DD>-<slug>/
├── requirements.md       # 门 1：需求方案与可断言评判标准（冻结哈希）
├── plan.md               # 门 2：解决方案、可测试架构 Seam 与蓝图（冻结哈希）
├── spec.md               # 可选：多模块共享接口/数据契约（纳入 plan_hash）
├── tasks/Tn.md           # 门 2：单任务契约（顶部 frontmatter 为唯一元数据真源）
├── state.json            # CLI 独占真源（phase / 哈希 / 自动计时 / 验证 / 评审 / 裁决）
├── result.md             # 门 3：CLI 只读渲染的验收台账（LLM 不可手改）
├── implementation.md     # 门 3：CLI 机器硬事实 + LLM 4 块审查导读
├── manual-test.md        # 门 3（按需）：极简人工测试清单，CLI 解析勾选并与 AC 强绑定
├── .review/              # 临时评审 diff 包与报告，accepted 后自动清理
└── verification/         # CLI 实跑落盘的持久完整命令日志
```

## 包结构

```text
devflow/
├── bin/devflow.mjs       # 零依赖 CLI 统一入口
├── lib/                  # state / parser / git / verify / gates / render / installer / logger / cli
├── core/
│   ├── CAPABILITIES.md   # 宿主能力契约
│   └── skills/           # 8 个高内聚共享技能（总计 ≤ 35 KB）
│       ├── devflow/      # 对话式三道门主工作流（含恢复 + 4 份 references + 6 份模板）
│       ├── devflow-tdd/  # TDD、Seam、Mock Drift 与防复发反向验证
│       ├── devflow-review/   # 单任务评审与门 3 Spec/Standards 双轴终审
│       ├── devflow-grilling/ # 整轮需求访谈原语
│       ├── devflow-debug/    # 业务代码根因先行调试与三次失败架构停机
│       ├── devflow-diagnose/ # devflow 自身诊断与日志排查（与业务调试解耦）
│       ├── devflow-inspect/  # 只读项目洞察（入职 / 待办 / 架构巡检）
│       └── devflow-docs/     # 长期知识沉淀（CONTEXT / DECISIONS / ADR）
├── adapters/
│   ├── codex/            # rollout-usage / session-hook（仅 SessionStart）/ context-mcp（按需直读）
│   ├── pi/               # context-meter.ts（只读工具，零事件钩子）
│   └── claude/           # Claude Code 原生 Mod（$.tool.register + $.session.usage 直读窗口）
└── tests/                # 9 套行为与结构不变量测试
```

## 常用 CLI 命令（由 Agent 在后台自动调用）

```bash
node devflow/bin/devflow.mjs install --targets codex,pi,claude
node devflow/bin/devflow.mjs init <slug>
node devflow/bin/devflow.mjs gate <1|2|3> <request|approve> <planDir>
node devflow/bin/devflow.mjs gate <1|2> reopen <planDir> [--reason "..."]
node devflow/bin/devflow.mjs next <planDir>
node devflow/bin/devflow.mjs task <start|done> <planDir> <Tn>
node devflow/bin/devflow.mjs verify <planDir> <Tn|final> [--red] [--e2e] -- <cmd...>
node devflow/bin/devflow.mjs pack <planDir> <Tn|final>
node devflow/bin/devflow.mjs review <planDir> <Tn|final> --verdict <pass|changes> --reviewer <id> [--axis spec|standards]
node devflow/bin/devflow.mjs render <planDir>
node devflow/bin/devflow.mjs check <planDir>
node devflow/bin/devflow.mjs status [planDir]
node devflow/bin/devflow.mjs logs [--tail 20] [--channel cli|codex-adapter]
```

诊断错误日志默认落盘于 `~/.agents/devflow/logs/`（`cli.jsonl` 与 `codex-adapter.jsonl`，单文件超 2 MB 自动轮转，支持 `DEVFLOW_LOG_DIR` 覆盖），不污染任何业务仓库。

## 维护验证

```bash
npm run check
```

外部真实项目验收步骤见 [tests/real-task-scenario.md](tests/real-task-scenario.md)，设计边界见 [DESIGN.md](DESIGN.md)，进度与实测见 [ROADMAP.md](ROADMAP.md)。
