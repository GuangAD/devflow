# devflow — 验收驱动的通用开发工作流

一个 `devflow` 入口完成：`requirements.md` 定义需求与验收标准，`plan.md` 定义技术路径、实现蓝图与任务，`run.md` 记录状态与证据，`implementation.md` 面向审查者说明模块关系、逻辑路径、类型/类与函数职责、数据与验证可信度，`result.md` 汇总逐项验收。三道门守方向、路径、结果，门之间按风险自治开发。

核心状态机、模板与检查器放在 `devflow/core/`。安装脚本把共享 skills 安装到 `~/.agents/skills`，Codex 和 pi 都从这里发现它们；pi 额外安装上下文读数扩展，Codex 额外安装 hook + MCP 适配器以暴露同名 `context_usage` 只读工具；不再维护 prompts 或 adapter skills。

v5.0.0 起默认产物为四份验收驱动物件（`requirements.md` / `plan.md` / `run.md` / `result.md`），并带显式状态机和确定性检查器。旧版（≤ v4.3.3）仍是 `brief.md + spec.md + plan.md + tasks/` 流程，两者产物不同，不要混用。

## 安装与加载

```powershell
powershell -ExecutionPolicy Bypass -File devflow/install.ps1 -Source . -Targets codex,pi
```

脚本安装：

- 共享 skills：`~/.agents/skills/devflow-*`，Codex 与 pi 均可发现。
- pi extension：`~/.pi/agent/extensions/devflow-context-meter.ts`。
- Codex context adapter：`~/.codex/devflow/`；安装脚本在 `~/.codex/hooks.json` 注册快照 hook，并用 `codex mcp add` 注册只读 MCP server `devflow-context`（工具 `context_usage`）。`SessionStart` 会注入 `devflow session_id` 供 `context_usage` 的 `session_id` 参数精确选取会话；首次使用需在 Codex 中打开 `/hooks` 审阅并信任新 hook。
- `-Verify` 校验安装；`-Uninstall` 清理带 `managed_by: devflow` 标记的文件、devflow 注册的 Codex hook 与 MCP server。

GitHub 发布后，先 clone 到本地再执行同一脚本；本地开发可直接指向当前 checkout。

### 触发

新会话中说“用 devflow 开发 <需求>”“恢复 devflow 计划”等；skill description 覆盖 `/dev`、`/dev-resume` 等短触发词。pi 也可用 `/skill:devflow-dev`。Codex 与 pi 共用同一个 `devflow/src/workflow-check.mjs` 和产物格式；能力缺失时按 `devflow/core/CAPABILITIES.md` 显式停止或降级。

## 主流程

```text
requirements.md → 门 1 → plan.md → 门 2
→ 逐任务实现 / 验证 / 评审 / 提交
→ implementation.md + result.md → 门 3
```

- 每条验收标准使用稳定 AC ID，并追溯到任务、验证和持久证据。
- 标准路径每个任务写独立 `tasks/Tn.md` 契约（`plan.md` 第 4 节只放任务索引；正文用有序/无序列表，涉及代码的接口写清签名或类型形态并说明用途）；多个模块/任务共同消费的复杂契约才按需建 `spec.md` 并纳入 `plan_hash`。
- 低风险、单模块局部任务由 controller 直接实现，普通和高风险任务派 implementer；所有任务评审与门 3 整特性终审由独立 reviewer subagent 执行；subagent 每次用新上下文窗口，只传填好的提示与文件指针，不绑定工具名，按 dev 流程执行即视为授权按流程派发。
- 慢速全量、构建和 E2E 按影响面、里程碑与最终验收运行，不在每个任务机械重复。
- 门 3 前生成 `implementation.md`（面向未参与实现的审查者：改动总览、评审导航、模块关系与边界、场景逻辑路径、类型/类与数据结构、函数/方法实现、数据状态与机制、决策与失败自评、验证可信度、判断点；含 Mermaid 模块/类型/必要时序图）与 `manual-test.md`，呈报只给路径与要你判断的重点。
- 临时评审产物按 `<计划目录>/.review/<任务号>/` 隔离，归档证据放 `verification/`。

## 自检与计划检查

```bash
npm test
npm run check
node devflow/src/workflow-check.mjs <计划目录>
node devflow/src/workflow-check.mjs hash <计划目录>
```

`workflow-check` 检查状态、门 1/2 批准、批准哈希（存在 `spec.md` 时纳入 plan 哈希）、AC 追溯、任务索引与 `tasks/Tn.md` 契约、任务依赖和门 3 证据，不代替真实测试与人工验收。

## 文档

- 使用与结构：[devflow/README.md](devflow/README.md)
- 能力契约：[devflow/core/CAPABILITIES.md](devflow/core/CAPABILITIES.md)
- 进度与实测：[devflow/ROADMAP.md](devflow/ROADMAP.md)
- 当前重构设计：[analysis/18-acceptance-driven-workflow.md](analysis/18-acceptance-driven-workflow.md)
- 维护边界：[devflow/DESIGN.md](devflow/DESIGN.md)
- 领域术语：[CONTEXT.md](CONTEXT.md)
- 决策记录：[docs/adr/](docs/adr/)

## 许可

MIT。
