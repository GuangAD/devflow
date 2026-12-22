# devflow 使用与结构

共享 skills 安装到 `~/.agents/skills`，Codex 与 pi 都从那里发现；pi 额外安装上下文读数扩展，Codex 额外安装 hook + MCP 快照适配器；不维护 prompts 或 adapter skills。

## 目标

用最少的人工注意力完成可信交付：需求先变成可判定的 AC，计划把 AC 映射到任务与验证，执行留下可追溯证据，最后按实际结果验收。

## 标准产物

```text
docs/plans/<date>-<slug>/
├── requirements.md       # 门 1：需求、边界、AC
├── plan.md               # 门 2：方案、任务索引、依赖、AC 映射
├── run.md                # 状态、批准哈希、执行与证据记录、耗时账（阶段 + 任务实现/验证/评审与修复）
├── result.md             # 门 3：逐项验收结果
├── manual-test.md        # 门 3 前的人工测试文档（无人工项时在 result 写不适用）
├── implementation.md     # 门 3 前的实现说明（面向审查者：模块关系、逻辑路径、类型/类、函数/方法、数据、决策与验证可信度，含 Mermaid 图）
├── spec.md               # 可选：多模块/任务共同消费的契约（模板见 references/templates/spec.md，纳入 plan_hash）
├── tasks/Tn.md           # 标准路径每个任务的自包含列表契约（plan 第 4 节只放索引，代码接口含签名）
├── .review/Tn/           # 临时评审产物，按任务与轮次隔离
└── verification/         # 持久验证证据
```

`.gitignore` 加入 `**/.review/`。result、run、manual-test 与 implementation 的长期证据只能引用 `verification/`，收尾只清理当前需求的 `.review/`。

## 三道门

1. **门 1：方向**。确认目标、非目标、AC、关键取舍与风险。批准后 requirements 冻结并记录哈希。
2. **门 2：路径**。确认技术路线、实现蓝图与关键机制（目标图、状态所有权、机制不变量、取舍与适用前提）、人工验收草案、任务索引与 `tasks/Tn.md` 契约、存在 `spec.md` 时的共享接口契约及哈希、任务依赖、AC 覆盖和验证档位。批准后 plan 冻结并记录哈希。
3. **门 3：结果**。确认每条 AC 的证据、人工测试文档 `manual-test.md`、实现说明 `implementation.md`（面向审查者的改动总览、模块关系、逻辑路径、类型/类与函数职责、数据、决策取舍与证据可信度，含「先看这一条」）、`耗时摘要`、未验证项、评审保障和遗留风险。接受含未验证项的结果不等于这些项通过，也不把保留项改写为通过。

## 大需求与恢复

分别验收、上线、回滚的交付点拆成不同需求。同一大型需求保留薄主计划，复杂跨模块契约进入 spec，所有标准路径任务详情写 tasks/Tn.md；门 2 前计划内每个任务都要有任务契约，后续在批准边界内细化并记录 run。

`/dev-resume` 只读取 run.md 的 phase、校验哈希与 git，然后回到 `/dev` 对应阶段。它不会复制主流程，也不会因 plan 文件存在就跳过门 2。

## 实现与验证

- 低风险、单模块局部任务：controller 直接实现，目标测试与相关检查；评审由独立 reviewer subagent 执行。
- 普通任务：派 implementer subagent；评审由独立 reviewer subagent 执行。
- 高风险任务：implementer subagent + 严格 TDD + 独立 reviewer subagent + 必要集成/E2E 与回滚证据。
- 所有任务评审与门 3 整特性终审必须由独立 reviewer subagent 执行；无可用 subagent 时停下报告，禁止自审闭合或自动降级。
- subagent 派发采用纯指令式：不绑定工具名、不写平台适配表；每次使用新上下文窗口，只传填好的提示与文件指针；用户要求按 dev 流程执行即视为授权按流程派发，不再索要授权。

implementer 的报告不是最终证据。controller 亲自运行受影响测试，检查退出码、实际条数和完整日志；相同命令不重复执行。最终全量验证不可省。

门 3 前生成 `manual-test.md`：可执行步骤、可观察预期、`- [ ]` 勾选项、实际与结论回填区、不能自动化的原因和结果汇总；未执行项保持未验证，相关 AC 不得标「通过」。

门 3 前生成 `implementation.md`（模板 `references/templates/implementation.md`）：面向未参与实现的审查者，以最终代码为准写全模板十节——改动总览（改动清单、核心实现思路不设固定条数、先看这一条）、评审导航、模块职责/关系图/外部边界、按可触发场景的逻辑路径、类型/类与数据结构（类型清单、关系图、类型卡片）、函数与方法实现（符号总表与关键内部步骤）、数据状态与关键机制、设计决策/失败模式/自评/偏离、验证证据与可信度、判断点与资料索引；覆盖改动涉及的模块、类、核心函数与不变量，未涉及写「本次不适用」或「无」；不整段重复 plan/requirements。

## 包结构

```text
core/                  # 宿主无关的状态机、references、templates、能力契约
extensions/            # pi 专用 context meter
codex/                 # Codex 上下文读数适配器（hook 快照 + MCP 工具）
install.ps1            # 用户级安装脚本
src/                   # 零依赖 workflow-check
tests/                 # core / workflow 检查与回归测试
```

宿主能力边界见 `core/CAPABILITIES.md`。pi 的 `context_usage` 由扩展提供，Codex 由 hook + MCP 适配器提供同名只读工具；适配器不可用或无快照时按 execution 的三条可数信号降级，不改变 core 的门点、AC、证据与评审规则。

```text
core/skills/devflow-dev/           # 主状态机与 references/templates
core/skills/devflow-dev-resume/    # 纯恢复入口
core/skills/devflow-tdd/           # TDD 唯一真值
core/skills/devflow-code-review/   # 评审分级唯一真值
core/skills/devflow-verification/  # 证据标准唯一真值
core/skills/devflow-grilling/      # 按需访谈
core/skills/devflow-debugging/     # 按需复现与根因分析
core/skills/devflow-domain-docs/   # 按需长期知识沉淀
extensions/context-meter.ts
codex/context-usage.mjs
codex/context-hook.mjs
codex/context-mcp.mjs
src/workflow-check.mjs
tests/
```

## 上下文读数

- pi：`extensions/context-meter.ts` 注册只读工具 `context_usage`，直接读取 `ctx.getContextUsage()`，口径为原始 `tokens / contextWindow`。
- Codex：`codex/` 安装到 `~/.codex/devflow/`；`context-hook.mjs` 在 `SessionStart` / `UserPromptSubmit` / `PostToolUse` / `Stop` 时从 rollout 最新 `token_count` 写快照（按会话隔离），并在 `SessionStart` 通过 `additionalContext` 输出一次 `devflow session_id: <id>`；`context-mcp.mjs` 注册只读 MCP 工具 `context_usage`，接受可选 `session_id` 参数精确读取 `sessions/<id>.json`，省略时回退 `latest.json`。Codex 状态栏使用扣除 12000 基线后的有效窗口百分比，不等于工具读数。
- Codex 非托管 hook 需在 `/hooks` 审阅并信任后才会执行；传入 SessionStart 提供的 `session_id` 可精确读取该会话，不传时回退全机最新快照，多个 Codex 会话并行且模型漏传时仍可能串读。
- 无快照、hook 未信任、未安装或指定的 `session_id` 不存在时工具返回读数不可用（指定了会话不会回退其他会话快照），流程按三条可数信号降级。
- hook 调试日志写入 `<stateDir>/hook.log`（主目录不可写时回退系统临时目录 `devflow-codex-hook.log`），记录 hook 启动、事件、会话 id、路径与错误栈，超过 256KB 自动截断，不记录提示词正文。

## 维护验证

```bash
npm test
npm run check
```

`npm run check` 的静态检查是零依赖 Node 脚本，Windows 无需安装 bash。

修改主流程后还必须跑真实任务，至少覆盖正常三道门、门 2 前恢复、门 3 前恢复、证据缺失、独立 reviewer subagent 评审与无可用 subagent 时停下。静态 PASS 不等于主流程已实证。外部测试任务见 [tests/real-task-scenario.md](tests/real-task-scenario.md)。

设计边界见 [DESIGN.md](DESIGN.md)，进度与实测见 [ROADMAP.md](ROADMAP.md)。
