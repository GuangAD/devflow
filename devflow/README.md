# devflow 使用与结构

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
├── implementation.md     # 门 3 前的实现说明（结构/数据流/机制/取舍，含 Mermaid 图）
├── spec.md               # 可选：多模块/任务共同消费的契约（模板见 references/templates/spec.md，纳入 plan_hash）
├── tasks/Tn.md           # 标准路径每个任务的自包含列表契约（plan 第 4 节只放索引，代码接口含签名）
├── .review/Tn/           # 临时评审产物，按任务与轮次隔离
└── verification/         # 持久验证证据
```

`.gitignore` 加入 `**/.review/`。result、run、manual-test 与 implementation 的长期证据只能引用 `verification/`，收尾只清理当前需求的 `.review/`。

## 三道门

1. **门 1：方向**。确认目标、非目标、AC、关键取舍与风险。批准后 requirements 冻结并记录哈希。
2. **门 2：路径**。确认技术路线、实现蓝图与关键机制（目标图、状态所有权、机制不变量、取舍与适用前提）、人工验收草案、任务索引与 `tasks/Tn.md` 契约、存在 `spec.md` 时的共享接口契约及哈希、任务依赖、AC 覆盖和验证档位。批准后 plan 冻结并记录哈希。
3. **门 3：结果**。确认每条 AC 的证据、人工测试文档 `manual-test.md`、实现说明 `implementation.md`（含「先看这一条」）、`耗时摘要`、未验证项、评审保障和遗留风险。接受含未验证项的结果不等于这些项通过，也不把保留项改写为通过。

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

门 3 前生成 `implementation.md`（模板 `references/templates/implementation.md`）：对照 `plan.md` 第 3 节批准蓝图，写实际结构与数据流差异（一致引用 plan 图，变化重画 Mermaid 主图并配图注）、关键机制的实际落点与证据（涉时序/失败分支时补 Mermaid 时序图）、新增限制/代价与偏离、需要用户判断的新点（不限条数，排序并给「先看这一条」）；≤ 2 屏，不重复已批准的设计与取舍。

## 包结构

```text
skills/dev/                # 主状态机与 references/templates
skills/dev-resume/         # 纯恢复入口
skills/tdd/                # TDD 唯一真值
skills/code-review/        # 评审分级唯一真值
skills/verification/       # 证据标准唯一真值
skills/grilling/           # 按需访谈
skills/debugging/          # 按需复现与根因分析
skills/domain-docs/        # 按需长期知识沉淀
extensions/context-meter.ts
src/workflow-check.mjs
tests/
```

## 维护验证

```bash
npm test
npm run check
```

修改主流程后还必须跑真实任务，至少覆盖正常三道门、门 2 前恢复、门 3 前恢复、证据缺失、独立 reviewer subagent 评审与无可用 subagent 时停下。静态 PASS 不等于主流程已实证。外部测试任务见 [tests/real-task-scenario.md](tests/real-task-scenario.md)。

设计边界见 [DESIGN.md](DESIGN.md)，进度与实测见 [ROADMAP.md](ROADMAP.md)。
