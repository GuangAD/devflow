# devflow 设计与维护（v6.0.0）

## 核心架构决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 交互契约 | 纯对话推进、门间零非必要打断、CLI 幕后护航 | 人类只守三道门与硬熔断，零命令记忆负担 |
| 状态与计时 | CLI 独占 `state.json` + 自动时间戳 + 只读渲染 `result.md` | 消灭手改 frontmatter、手算耗时与虚标通过 |
| 门禁防作弊 | LF 归一化哈希 + 只读代码指纹 + diff 跳过标记拦截 + 人工勾选强绑定 | 根治 CRLF 误失效、修后未复审、0 条测试与人工未勾标通过 |
| 技能收拢 | 12 -> 8 高内聚技能（7 核心开发 + 1 独立诊断），总量硬预算 ≤ 35 KB | 减少 ~68% 提示词税，业务调试与工具诊断解耦 |
| 评审体系 | 单任务独立 reviewer + 门 3 Spec/Standards 双轴并行终审；实现层 Critical 门内自动修复复审 | 防止规格与质量互相遮蔽，减少无谓中途打断 |
| 宿主适配 | 跨平台 Node 安装器 + Codex 仅 `SessionStart` 按需直读 + pi 只读工具 + Claude Code 原生 Mod | 零 PowerShell 依赖、零工具调用写盘开销、三宿主同口径读数且修复用户级 CLI 断链 |
| 自检策略 | 行为测试 + 结构不变量测试（废除脆性中文文案 grep） | 润色文案不误报，真正保护运行时行为与零依赖约束 |

## 唯一事实来源

- 主工作流与对话契约：`core/skills/devflow/SKILL.md` 及 4 份 `references/`。
- CLI 行为与硬门禁：`bin/devflow.mjs` 与 `lib/*.mjs`（参数详情以 `--help` 为准，不在技能里重复抄写）。
- TDD、评审、访谈、调试、洞察、沉淀分别由各自同名技能定义。
- 长期演进准入（借鉴 `SCOPE.md`）：新增规则或门禁必须对应真实会话翻车案例，且无法由现有能力组合解决。

## 维护边界

- `bin/`、`lib/`、`adapters/codex/` 保持**零外部运行时依赖**（仅 `node:` 与相对路径 import）。
- 技能体积硬预算：`devflow/SKILL.md` ≤ 6 KB，其余 7 个 `SKILL.md` 各 ≤ 4 KB，全部 `core/skills/` 总计 ≤ 35 KB。
- `result.md` 只能由 `devflow render` 生成，不得让技能指引 LLM 手工改写。
- 每次改动必须通过 `npm run check`；影响流程行为时在外部真实项目按 `tests/real-task-scenario.md` 实跑并记入 `ROADMAP.md`。

## 有意不做

不做通用项目管理平台，不做远程 Issue Tracker 强绑定，不做 10+ 宿主插件打包矩阵，不默认多 worktree 并行，不做 v5 `run.md` 双轨状态兼容。
