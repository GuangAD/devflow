---
name: dev
description: 主开发工作流入口(dev workflow):接到需求(intake) → 判断入口(修复 / 微改动 / 需求) → 需求文档(brief.md) → 技术规格(tech spec) → 切片(slice) → 任务契约(task spec) → 逐任务开发(task loop) → 收尾(finish);三道确认门(gate)守方向/路径/结果。信息完整只跳过访谈,仍写 brief.md 并走固定流程;微改动免流程文档但仍走 TDD。仅当用户显式调用 /dev 命令或明确要求"使用 dev 工作流"时加载;普通开发请求不要自动加载本技能。
---

# dev — 主开发工作流

命令启动、人守关键门、agent 在门之间自治。

底层纪律技能,按名称在可用技能列表中找到并读取其 SKILL.md 后严格执行:`grilling`(访谈)、`tdd`、`verification`、`code-review`、`debugging`、`domain-docs`。

## 阶段 0:接到需求

读 [references/intake.md](references/intake.md) 执行：先看清（读需求、读代码、读约定、查事实），再按顺序判断入口，最后才定 brief.md 档位。入口是判断的结果，不是任务大小的标签。

| 判断结果 | 走 |
|---|---|
| 有东西坏了 | 读 `debugging`，走复现—根因—回归测试。**不写需求文档** |
| 微改动：不新增或改接口/数据结构/依赖，只在一个模块内，无需人工验收，行为变化单点或纯文案样式 | 不写流程文档，直接改。**有行为变化走 TDD**；纯文案/样式按豁免留痕；长期文档按触发更新；汇报写「文档更新：无 / 具体文件」 |
| 行为、边界、完成标准都已明确 | **跳过访谈**，直接写 `brief.md`（一页纸 / 完整按规模定），门 1 后走固定流程 |
| 需求边界未成形 | 大需求探路：先定终点，一次解一件，只产决定不产代码 |
| 几件独立的事 | 拆开排序，逐件重新判断，不混进同一份 `brief.md` |
| 信息不全、需要访谈 | 读 `grilling` 整轮访谈 → 方案对比 → 阶段 1 |

进入 `brief.md` 路径后只有**一页纸 / 完整**两档，信息完整跳过访谈时同样要定档。两档的九节结构、三道门与后续开发纪律相同，只有展开度不同。访谈与方案对比按 `intake.md` 的指针执行；发现完整档信号就停下升档。

## 阶段 1:需求文档 + 门 1

按 [references/brief-template.md](references/brief-template.md) 写 `docs/plans/<YYYY-MM-DD>-<slug>/brief.md`，档位按 intake.md 的复核结果（一页纸 / 完整）。brief.md 只记录访谈与方案对比已经决定的内容，不产生新决策。

### 门 1

呈报时按 [references/report.md](references/report.md) 的「门 1 呈报」执行:完整档先做构建者预读,再给摘要 + 三个问题(范围对不对 / 我替你拍板的认不认 / 未定项与高风险处置能不能留),停下等明确批准。有意见→修订→再呈现,迭代到批准。

**此门前一行代码都不写**,包括搭架子、装依赖、建目录。看和查可以。

**门 1 批准的 ADR 此时落盘；`brief.md` 第 5 节里跨特性仍生效的判断同步登记到根目录 `DECISIONS.md`（格式见 [references/decisions-template.md](references/decisions-template.md)），随后立即提交 `brief.md`、这些 ADR 与 `DECISIONS.md`。** 之后 brief.md 冻结：开发期发现方案错误走回退协议，不就地修改。

## 阶段 2:技术规格

按 [references/tech-spec-template.md](references/tech-spec-template.md) 写 `spec.md`——整体实现（含按需流程图）、模块边界与依赖、模块契约、数据结构、技术选型、测试策略与覆盖标准、Review Focus。不设篇幅上限。

**形成方式**：只从 `brief.md` 取输入（第 7 节验收、第 9 节标「留给 spec」的高风险项、第 4 节约束、第 5 节 `[我]` 决策）；先读相关模块、现有测试与约定，再动笔。spec 是切片的上游：模块边界、seam 与覆盖标准在这里定完，阶段 3 才有依据。

## 阶段 3:切片与任务契约

**切片**:读 [references/slice.md](references/slice.md),把 `brief.md` 与 `spec.md` 切成任务,写 `plan.md` 到同一目录。切片只决定切几刀、什么顺序、每刀交付什么与测哪层;任务元数据只写在这里。

**任务契约**:按 [references/task-spec-template.md](references/task-spec-template.md) 为每个任务写 `tasks/T<n>.md`——完成标准、涉及文件、实现方式、按需流程图、接口与数据结构（实现骨架：类型 / 常量 / 函数或类骨架，消费 / 生产 / 落点）、开发步骤、测试规格。实现方式四行，处理只写策略；骨架写实现脉络，不写完整算法，可含 `...` 省略，不要求能编译。

全部写完后跑 [references/self-check.md](references/self-check.md) 的十条自查,就地修完,然后呈报门 2。

### 门 2

按 [references/report.md](references/report.md) 的「门 2 呈报」执行:按「边界对不对 / 切得对不对 / 测得够不够」三个判断组织,问题挂在对应判断下,附索引与十条自查结果,**停下等一句确认**。

**批准后立即提交 `plan.md`、`spec.md` 与 `tasks/`。** 此门之后不再停顿,直到门 3。

一道门只在这一处:切片与契约是判断(切几件、任务粒度与依赖是否合理、seam 开在哪、用例够不够),不是机械分解。只给清单看不出对不对,得连每个任务测什么一起给。

## 阶段 4:逐任务开发(自治,任务间不停顿)

**进阶段 4 前先读一次 `context_usage`。** 读数超过约 **30%** 时,建议用户「开新会话运行 `/dev-resume` 再开工」——每个任务都派发 implementer,controller 的上下文主要花在读报告、跑全量、评审与记账上;读数越高,换一次会话的交接成本越值得。这不是门,是上下文维护(见 [references/execution.md](references/execution.md) 的「上下文预算」);用户选择继续就继续,不阻塞。

**开始 T1 前做一次任务间接口预检**，再记录 BASE。逐个核对任务契约中跨任务生产/消费的接口：生产方与消费方的名称、签名、数据形状及其和 `spec.md` 定义是否一致；同时核对文件落点归属。再核对每份契约内联的类型形状与覆盖行是否和 `spec.md` 一致——契约自足的前提是内联内容没走样。再核对各任务契约里测试命令的可解析性：T1 是否含测试基座创建动作、跨任务测试模块命名与 `-k` 模式是否一致、过滤类命令的 `Expected:` 是否写了跑测条数。将结果记入 `plan.md`「开发记录」的「开工前接口预检」块；没有共享接口时写「无共享接口」。发现契约间不一致，先按回退协议修订并复检；若涉及 `brief.md` 的方向或行为，则回门 1。
任务顺序由依赖决定。每个任务按序走:

1. 记录 `BASE=$(git rev-parse HEAD)`。
2. **实现**——每个任务派发一个 implementer,按 [references/implementer-prompt.md](references/implementer-prompt.md) 填简报。共同纪律:实现留在工作区、**不提交**、不改四层文档。按测试层递进:模块内单测绿了再做模块间集成,不为跑 E2E 而跳过单测。每完成一个测试-实现循环跑一次 typecheck;任务收尾跑相关模块测试与 lint。E2E 由 controller 在任务收尾统一跑。implementer 发现契约缺口即停手报告;controller 按回退协议在 `plan.md` 登记并复检。
3. 读 `verification`:先读 `.review/T<n>-report.md`(报告是文件,不是会话回执),核对每个命令步骤的实际结果是否符合契约 `Expected:`,把它声称的改动清单与 `git status` 实况逐项核对(对照契约「涉及」的文件数,多出来的就是越界)。**亲自跑一次最终验证命令(全量套件)**,并跑 typecheck、lint 与构建,对照预期——subagent 回报的结果本身不算验证证据。输出重定向到 `.review/T<n>-tests.log`,只读 tail 与退出码;完整输出留在文件里,失败可复现。修复后只跑受影响的用例文件,任务收尾再全量一次;不要在每一步之后都跑全量。不符即整体降信。完成判据见 [references/execution.md](references/execution.md) 的「完成契约」。
4. 读 `code-review`:先按其中的「评审分级」判断本任务要不要派 reviewer(动 seam / 并发 / 数据结构 / 跨模块接口 → 派;纯渲染层、样式、文案、单文件内部重构 → 自审 并标注「非独立」;做法见 `code-review` 的「无独立 reviewer 时」)。要派时,简报的规格来源是 `tasks/T<n>.md` + `spec.md` 的覆盖标准与模块契约。
5. **处置发现,按轮次走**:
   - **Minor** 不进修复轮,直接记入开发记录;门 3 汇总时再判要不要处理。
   - **Critical / Important / 已确认的 ⚠️** 进修复轮。每轮 = 一次修复 + 一次范围收窄复审(复审按 `code-review` 的规则,只验证被标记的发现是否解决、修复有无引入新问题)。
   - 同一发现最多修 **两轮**。每轮在开发记录「评审」字段记轮次与未闭合项。
   - 两轮后仍不过 → 逐个裁决,三选一:
     - 评审误判或可争议 → **挂起**,在「裁决」字段写 `挂起 — <发现> — 裁决:<代码为何站得住>`,继续下一任务。
     - 真的,但下游任务不依赖它 → 同样挂起并写裁决。
     - 真的,且下游依赖或影响方向与验收 → **不许挂起**,升级用户;按影响范围回门 1 或门 2。
   - **方案性偏离计划**:先裁决(以 `brief.md` 为准),再决定修还是挂起;不许直接按计划压回评审。
   - controller **不自己修**:交回 implementer(工具支持时 resume 原会话),自己修会跳过评审。
6. **提交与记账同一个 commit**（记账前先过 [references/execution.md](references/execution.md) 的「完成契约」六条）:先在 `plan.md` 勾选、回填 commit 哈希、按 [references/plan-template.md](references/plan-template.md) 的「开发记录格式」追加一块(**含 implementer 回报的「下一步用得上的结论」、各测试层的实际条数与结果、所有文档变更登记**),再连同代码一起提交,commit message 引用任务号。**不许「代码先提交、docs 回填再来一次」**——11-22 曾因拆开而漏勾。提交后删除本轮 `.review/` 的 diff 文件;报告保留到门 3 收尾统一清理。
7. 更新已完成任务集,重算可开工任务集,调用 `context_usage` 读一次上下文占比(读数记入开发记录块的「实现者」行),按 [references/execution.md](references/execution.md) 的「上下文预算」决定继续还是提示换会话。

## 阶段 4 执行机制

完成契约、单任务派发、依赖与派发顺序、上下文预算见 [references/execution.md](references/execution.md)。阶段 4 只保留上面的七步编排。

## 阶段 5:收尾与门 3

1. **跑全量验证。** 全量测试、typecheck、lint、构建、E2E 各跑一次；任何一项红了就报失败项，不给后续选项。

**生成人工测试清单**：按 [references/manual-test-template.md](references/manual-test-template.md) 汇总任务契约的人工测试分组与 `brief.md` 第 7 节里自动化覆盖不了的验收项，写 `manual-test.md`，准备环境与测试数据，交用户执行。用户测完回填「实际 / 结论」，未执行的标「待用户验证」。
2. **整特性终审**:按 `code-review` 的「整特性终审」执行。给 reviewer 的输入是**seam 导航包**（跨任务 seam 清单 + 覆盖矩阵 + 挂起 Minor 清单 + 四层测试结果与人工测试结论），而非全量 diff；完整 diff 保留可查，但不要求从头重读。有发现→派**一个**修复代理带完整清单,修完做**一次**范围收窄的复审,不搞第二波。
3. **最终报告**:按 [references/completion-report-template.md](references/completion-report-template.md) 写 `completion-report.md`(与 `manual-test.md` 同目录),再按 [references/report.md](references/report.md) 的「门 3 呈报」给摘要。

4. **门 3**:停下等确认。报告只报状态,不下「全部通过」的总结论——有些验收项根本没验过。
5. 收尾：清 `.review/` 目录、**对账**（本次已写入的 `CONTEXT.md` 词条、ADR 与 `DECISIONS.md` 条目，清单与文件实况不符先补齐说明）、处理开发记录(过长时折叠为摘要并注明完整记录见 git 历史)、提交。完成报告已在第 3 步生成，不另写总结。

## 回退协议

- **任何阶段发现 `brief.md` 里的方向站不住** → 停下报告(缺陷是什么、影响哪些已完成任务、建议的修订方向),在 `brief.md` 上改,**重过门 1**。推翻既有判断时**就地**在 `DECISIONS.md` 登记取代条目(旧条目标 `已取代（被 J-NNN）`,旧 `brief.md` 第 5 节对应条目后加一行 `已被 J-NNN 取代`),与 `brief.md` 修订同一 commit;未登记即视为缺陷。代码不存在时回退零成本;代码已存在时先说明影响范围。
- **`plan.md` / `spec.md` / 任务契约要改** → 直接在 `plan.md` 开发记录登记一行,不重过门。触及 `brief.md` 决策的修订不得在此发生,走上一条。
- **实现中发现模块边界或接口契约不合理** → 停下报告。模块边界、数据结构属于 `brief.md` 第 5 节的硬清单决策：影响方向、行为或验收的走上一条回门 1；不影响、只是 `spec.md` 落点的，按上一条在开发记录登记，并同步 `spec.md` 的模块边界与模块契约，再继续。不得自行改接口后继续写。
- **`spec.md` 与 `brief.md` 冲突** → 以 `brief.md` 为准。
- **设计变更推翻某条 ADR** → ADR 不可修改只可被取代:旧 ADR 标注「已被 NNNN 取代」,新决策写新 ADR。`CONTEXT.md` 术语就地更新。
- **你的义务**:任何阶段发现设计缺陷,停下来报告,不将错就错、不在计划里偷偷绕过。
