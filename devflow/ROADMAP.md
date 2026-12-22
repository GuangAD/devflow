# ROADMAP

## 进行中

- 2026-12-21 宿主无关化改造（pi + Codex）：状态机、references、模板与能力契约集中到 `core/skills/devflow-*`；安装脚本同步共享 skills 到 `~/.agents/skills`，pi 只安装 context extension，删除 prompts 与 adapter skills；静态检查改为零依赖 Node 脚本，Windows 无需 bash。验证：`npm run check` 通过；两个宿主上的真实任务实跑与独立 reviewer 验证待补。
- 2026-12-21 Codex 上下文读数适配器：新增 `codex/context-usage.mjs`（解析 rollout `token_count`、原始占比与状态栏口径）、`codex/context-hook.mjs`（hook 写原子快照，`SessionStart` 输出 `devflow session_id` additionalContext）、`codex/context-mcp.mjs`（零依赖 MCP stdio server，暴露只读工具 `context_usage`，接受可选 `session_id` 按会话精确读取，省略时回退 latest）；`install.ps1` 安装 `~/.codex/devflow/`，在 `~/.codex/hooks.json` 合并注册 `SessionStart` / `UserPromptSubmit` / `PostToolUse` / `Stop` 钩子并保留既有条目，用 `codex mcp add` 注册 `devflow-context`，卸载清理 devflow 条目；capabilities / README / DESIGN / CONTEXT / execution 同步；新增 5 项适配器测试与安装冒烟覆盖。验证：`npm run check` 通过（扩展 14 项、workflow-check 38 项、Codex 适配器 5 项、skill-check PASS、install smoke PASS）；本机安装后 `codex mcp list` 显示 `devflow-context enabled`，安装副本 hook 与 MCP 快照读数已用临时 rollout 验证。限制：指定 `session_id` 时按会话隔离，未传或模型漏传时回退全机最新快照仍可能串读；非托管 hook 需用户在 Codex `/hooks` 审阅信任，真实模型调用与 SessionStart 注入效果待验证。 2026-12-21 追加：hook 增加 `state/hook.log`（写失败回退系统临时目录 `devflow-codex-hook.log`）记录启动、事件、路径与错误栈；修复 Codex 在 Windows 以 PowerShell 执行 hook 时带引号可执行路径触发语法错误（命令改为 `node "<script>"`）。`npm run check` 通过（43 项 node:test、skill-check、install smoke）；本机安装目录已同步。
- 2026-12-21 门 3 `implementation.md` 改为审查版：模板从「对照批准蓝图差异」重构为面向未参与实现的审查者，写改动重点、核心实现思路（按独立机制逐条、不设固定条数）、评审导航、实际行为与实现流程、关键设计决策与替代方案、可能出问题的地方（含 agent 自评不确定点）、验证证据与可信度、需要判断的点与资料索引；去掉 2 屏与「最多 3 条」等固定数量限制；`acceptance.md` / `devflow-dev/SKILL.md` / `planning.md` / `CONTEXT.md` / README / DESIGN / `analysis/18` / 真实任务场景与 `skill-check.mjs` 标记同步。验证：`npm run check` 通过。
- 2026-12-21 门 3 `implementation.md` 推倒重构为完整实现说明：十节结构覆盖改动总览、评审导航、模块关系与外部边界、按可触发场景的逻辑路径、类型/类与数据结构（类型清单、关系图、类型卡片含字段/关系/生命周期/方法分组/扩展点）、函数与方法实现（符号总表、关键内部步骤）、数据状态与关键机制、设计决策/失败模式/agent 自评/偏离、验证证据与可信度、判断点与资料索引；明确覆盖要求（模块→第 3 节、类型/类→第 5 节、路径引用符号→第 6 节、不变量/失败→第 7/8 节）与无类写法（写「本次不涉及类型/类」，纯数据写字段与约束）；保留不设固定条数与不整段重复 plan/requirements 的口径；`acceptance.md` / `SKILL.md` / `planning.md` / `CONTEXT.md` / README / DESIGN / `analysis/18` / 真实任务场景与 `skill-check.mjs` 标记同步。验证：`npm run check` 通过。

## 当前阶段

**验收驱动结构性重构已发布 v5.0.0（2026-12-17），并完成一轮外部实跑（Rust + GPUI streak）。** 默认产物调整为 `requirements.md` / `plan.md` / `run.md` / `result.md`，门 3 另交付 `manual-test.md` 与 `implementation.md`；新增显式 phase、批准哈希、滚动计划、风险分级执行、按需求隔离的临时评审目录和零依赖工作流检查器。实跑后补齐门 3 人工测试文档 `manual-test.md` 与实现说明 `implementation.md`（模板、门 3 强制交付、result 引用与检查器校验、Mermaid 主图/需用时序图），并明确人工项未执行时相关 AC 不得标「通过」；`run.md` 的耗时账强制记录阶段与任务耗时（实现 / 验证 / 评审与修复分列），`result.md` 输出耗时摘要；标准路径每个任务强制写 `tasks/Tn.md`（`plan.md` 第 4 节只放索引），检查器校验索引与任务契约双向一致及必需结构；`spec.md` 按需创建（模板 + 判据），存在时纳入 `plan_hash`；评审与派发收紧：所有任务评审与门 3 整特性终审强制独立 reviewer subagent（风险只调核查深度，不用上下文判据），实现通道只看风险档位，派发用 skills 式纯指令（新上下文窗口、只传提示与文件指针、按流程执行即授权派发）。

已完成的静态与回归证据：扩展 14 项测试通过，工作流检查器 38 项测试通过，Codex 适配器 5 项测试通过，`skill-check.mjs` PASS，安装冒烟通过。上述结果不代替真实任务验收。

下一步：

1. 用户已在 `pi-rust-streak` 完成一轮外部实跑（门 1/门 2 停下获批、T1~T4、整特性终审、门 3 待验收）。暴露出的人工测试文档缺失已修复；TDD 倒序（写完实现再补桩造红）、修复后未复审、AC 部分验证标「通过」等待下一轮复核。
2. 实跑后修正发现的问题；独立 reviewer、大型需求滚动细化和 worktree 并行未实测前保持「未验证」。
3. 通用化评估仍待讨论：pi 特有工具、subagent、hashline 与 prompt 入口不因本次重构自动具备跨 agent 能力；Codex 上下文读数已补 hook + MCP 适配器，SessionStart 注入 session_id + 工具可选参数的单测已通过，但真实模型调用与多会话实跑待验证。
## 已完成

- 2026-12-17 17:32 发布 v5.0.0（起点 v4.3.3）：内容为验收驱动结构性重构与实跑后收紧——默认产物 requirements/plan/run/result、显式 phase 状态机、批准哈希（requirements/plan/spec 纳入 plan_hash）、标准路径强制 tasks/Tn.md 任务契约、耗时账与耗时摘要、门 3 强制 manual-test.md 与 implementation.md（Mermaid）、风险分级实现通道（低 controller / 普通·高 implementer subagent）且所有评审强制独立 reviewer subagent（风险只调核查深度）、skills 式派发（新上下文窗口、只传提示与文件指针、按流程执行即授权派发）、缺口扫描与拍板项门 1 前置、模板归位（decisions/implementer-prompt 入 templates/，decisions-template 更名 decisions.md）、零依赖 workflow-check 检查器；`package.json` 4.3.3 → 5.0.0，README 安装 ref 同步 @v5.0.0；tag 沿用附注约定。验证：`npm run check` 通过（context-meter 14 项、workflow-check 38 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 干净。
- 2026-12-04 15:38 发布 v4.3.3（起点 v4.3.2）：内容为三轮清单可读性改动——约束 / 决策 / 验收改有序列表（`531d7d6`）；有序列表范围补到非目标 / 反向目标 / 失败形态、授权项、任务完成标准、完成报告判断项，并把「会被别处按条回指才编号」判据写进 `self-check.md` 第 9 条（`1120539`）；人工测试清单由六列表改 `- [ ]` 任务列表，勾选即通过，汇总口径改为已勾选 / 未勾选，`SKILL.md` 阶段 5 与完成报告第 5 节同步（`08e86e3`）；`package.json` 4.3.2 → 4.3.3，两份 README 安装 ref 同步 @v4.3.3；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净、模板围栏偶数。
- 2026-12-03 11:25 发布 v4.3.2（起点 v4.3.1）：内容为可读性修正——brief 第 2 节多事项目标改按事项分块并写明不用表格的理由、验收只给条数与第 7 节指针（防两处清单漂移）、`intake.md` 与 `self-check.md`、`SKILL.md` 入口表、`CONTEXT.md` 同步；`package.json` 4.3.1 → 4.3.2，两份 README 安装 ref 同步 @v4.3.2；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净、六份文件 `w/crlf`、入口表单元格宽度 94 / 122 对齐、「事项表」措辞零残留。
- 2026-12-03 09:24 发布 v4.3.1（起点 v4.3.0）：内容为接口契约产出规范化——「HTTP 端点契约」小节模板（四要素、状态码在上 JSON body 在下、可空字段必答）、成功与失败同一响应形式、可空字段三种空、消费/生产改列表、自查双向与形状检查、切片端点反查、门 2 接口对齐表、阶段 4 端点承接核对；`package.json` 4.3.0 → 4.3.1，两份 README 安装 ref 同步 @v4.3.1；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净、七份文件 `w/crlf`、模板围栏 22 个成对。
- 2026-12-03 08:54 接口描述修订（方案 B）：`task-spec-template.md` 新增「HTTP 端点契约」小节模板（一端点一小节、四要素、JSON 示例值，禁记号式响应列 / 集中 DTO 节 / 跨文档引用），硬规矩补三条（表缺行先补表不许删契约、同一接口一种叫法、自足判定单位是接口、示例值用明示假值）；成功与失败统一为同一响应形式（`- 响应 <状态码>：` 换行给 JSON body，两边都给真实值，禁用「成功给 JSON、失败只写 code」），自查第 2 条同步加这一项检查；`self-check.md` 第 3 条改双向并加「功能 → 表」，第 2 条补形状与叫法检查；`slice.md` 加端点反查；`report.md` 门 2 加接口对齐表；`dev/SKILL.md` 阶段 4 预检加端点承接核对；`CONTEXT.md` 加「端点契约」词条。验证：`skill-check.sh` PASS、`git diff --check` 干净、六份文件 `w/crlf`、模板围栏成对（`task-spec-template.md` 24 个）。
- 2026-12-02 17:56 发布 v4.3.0（起点 v4.2.1）：内容为事项层——入口判据从「能不能各自说清目标与验收」换成「会不会分别验收、分别上线、分别回滚」，一个需求里的多个交付点用 `I1` / `I2` 编号（清单 / 切片 / 提交分组三处承载），改八份技能文档加 `CONTEXT.md` 词条，只加文档条目、不加文件与门；`package.json` 4.2.1 → 4.3.0，两份 README 安装 ref 同步 @v4.3.0；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净、十份文件 `w/crlf` 无混合行尾。
- 2026-12-02 14:05 发布 v4.2.1（起点 v4.2.0）：内容为 brief 第 1 节加可选相关现状（阶段 0 读到的模块级位置与约束落盘给阶段 2）、阶段 2 读代码求证写具体（读四样并对应 spec 各节）、intake 加行为的影响面（同一规则多处表达逐处判断）；`package.json` 4.2.0 → 4.2.1，两份 README 安装 ref 同步 @v4.2.1；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-02 14:00 intake 新增「行为的影响面」：改变用户可观察行为的需求，先查该行为在系统里有几处表达，逐处判断同一规则还是有意区分，清单在回述或汇报里给用户；dev/SKILL 阶段 0 加指针。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-02 08:49 阶段 2 读代码求证写具体：tech-spec 六步第 2 步改为读四样（相关模块、现有测试、数据结构、项目约定）并写明各决定哪一节，`dev/SKILL.md` 阶段 2 的形成方式指向该步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 17:46 brief 第 1 节新增可选「相关现状」：一两句写现有实现的模块级位置与约束，不写文件路径与签名，给阶段 2 一条线索；intake 回述的「查到的相关现状」要求落进本节，CONTEXT 词条同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 14:55 发布 v4.2.0（起点 v4.1.2）：内容为门 2 产出重构与阶段 4 执行机制——spec 先于切片（ADR-0008）、spec 七节与覆盖标准按主测层分组、任务契约自足与实现骨架、完成契约与修复轮、单任务派发、按单一职责拆分（execution / report / plan-template / DESIGN）、新增 completion-report；`package.json` 4.1.2 → 4.2.0，两份 README 安装 ref 同步 @v4.2.0；tag 沿用附注约定。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 14:53 新增完成报告：`dev/references/completion-report-template.md`（九块：结论 / 验收逐项 / 分层证据 / 任务完成 / 人工结论 / 判断 / 遗留与风险 / 提交 / 文档变动），阶段 5 生成 `completion-report.md`；门 3 呈报改为摘要（结论 + 路径 + 三个待确认项）；SKILL、README、DESIGN 同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 14:45 按单一职责拆组织形态（不改流程）：新增 `dev/references/execution.md`（完成契约、单任务派发、依赖顺序、上下文预算，SKILL 阶段 4 只留七步编排）、`report.md`（门 1/2/3 呈报）、`plan-template.md`（plan 骨架与开发记录）、`devflow/DESIGN.md`（设计取舍与维护说明）；`self-check.md` 只留自查与排版，`slice.md` 只留切片规则，`README.md` 只留使用说明，`CONTEXT.md` 的上下文预算词条改为指针；`skill-check.sh` 旧文件名白名单放行 plan-template。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 14:34 术语表补评审发现分级：`CONTEXT.md` 新增「评审发现分级（severity）」词条（三级 + 方案性偏离 + 判据），`devflow/README.md` 术语表加 Critical / Important / Minor 一行。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 14:27 去掉实现形态三档，统一为单任务派发：每任务一个 implementer，简报指名、报告写文件、串行推进；删除 L1/L2/L3 判据与常驻实现者；开发记录「形态」字段改「实现者」；`dev/SKILL.md`、`implementer-prompt.md`、`slice.md`、`dev-resume`、`CONTEXT.md`、`devflow/README.md` 同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 13:05 任务契约「接口与数据结构」改为实现骨架：显示类型、常量、状态、函数或类骨架（关键变量、分支、循环、返回值），可含 `...` 省略、不要求编译、语言与项目一致；三行注释放函数上方；「实现方式」的「处理」改为一句策略，步骤只写在骨架里。验证：`skill-check.sh` PASS、围栏成对、`git diff --check` 干净。
- 2026-12-01 11:36 测试策略与覆盖标准按主测层分组：每层一张小表（维度 / 代表输入 / 期望 / 落在哪），层与 seam 提到小标题；新增分布统计一行；层定义表下沉到节末；`self-check.md` 第 4 条与门 2 呈报、`CONTEXT.md` 三处词条同步。验证：`skill-check.sh` PASS、代码围栏成对、`git diff --check` 干净。
- 2026-12-01 11:31 覆盖矩阵「落在哪」只写任务号：去掉用例号，spec 与任务契约不再跨文件同步编号；`tech-spec-template.md` 三列说明与 Review Focus 表头同步，`self-check.md` 第 4 条改「某个任务」，`task-spec-template.md` 删除「改编号要同步 spec」硬规矩。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 10:37 任务契约合并「接口」与「数据结构」两节：改为「接口与数据结构（实现骨架）」，顺序为头部三行（消费/生产/落点）→ 数据结构（类型 + 不变量，只写一次）→ 接口签名与三行注释；补方向定义（消费=用上游、生产=给下游，与 plan 依赖一致）与「出错时只写错误行为」；节号 8→7。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 10:04 去掉 brief 第 7 节的「7.1 验收条目」子标题：条目直接挂在第 7 节下；8 个文件里的「7.1」引用统一改为「第 7 节」。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 09:51 任务契约自足：`task-spec-template.md` 数据结构节改为内联最小形状 + 「定义见 spec，不得改形状」，测试规格节先抄覆盖行，硬规矩加「契约必须自足」；`implementer-prompt.md` 的「相关规格」改为默认不需要读，纪律第 9 条与头部同步；`dev/SKILL.md` 接口预检加内联一致性核对；`self-check.md` 第 3 条加契约自足性。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 09:47 阶段 4 上下文治理三项：implementer 报告改为写 `.review/T<n>-report.md` 并只回 15 行摘要（状态四种 / commits / 测试摘要 / 待裁决项 / 报告路径），controller 处置速查表补两行；controller 亲跑全量时输出重定向 `.review/T<n>-tests.log`，只读 tail；派发简报只贴本任务直接消费的接口与相关结论，禁止粘贴历史。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 09:03 修复轮与挂起：`dev/SKILL.md` 步 5 改为按轮次处置（Minor 不进轮 / Critical·Important·确认的 ⚠️ 进轮 / 两轮上限 / 三选一裁决：挂起-挂起-升级），门 3 遗留项改为「挂起项 + Minor」；`code-review/SKILL.md` 复审末句同步；`slice.md` 评审字段加轮次与未闭合项；`CONTEXT.md` 加「挂起（parked）」词条。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-12-01 08:54 阶段 4 完成契约：`dev/SKILL.md` 新增「完成契约」六条（测试存在并跑过 / 最终验证通过 / Expected 逐条对照 / 偏离有裁决 / 评审闭合 / 改动不越界），步 3、5、6 加引用；`slice.md` 开发记录新增「裁决」字段与示例，与「变更登记」分开；`verification/SKILL.md` 加任务边界指针；`CONTEXT.md` 加词条。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 17:45 门 2 呈报改按三个决策组织：边界对不对 / 切得对不对 / 测得够不够，五个问题挂到对应决策下，附索引与十条自查结果；`self-check.md` 与 `dev/SKILL.md` 同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 17:34 spec 先于切片：新增 ADR-0008；`dev/SKILL.md` 阶段 2/3 对调（技术规格在前，切片与契约在后）；`tech-spec-template.md` 重排七节并加「怎么写：六步」、模块边界与依赖、模块契约表、Review Focus；`slice.md` 输入改 `spec.md`、plan 加「切片理由」与元数据分工；`task-spec-template.md` 删重复的「依赖」「测试层」头部，新增「完成标准」「涉及文件」，接口拆消费 / 生产 / 落点；`self-check.md` 第 3 条改模块契约、第 4 条加第 9 节来源、门 2 呈报加完成标准与 Review Focus；`code-review`、`implementer-prompt.md`、`dev-resume`、`intake.md`、`CONTEXT.md`、`devflow/README.md` 同步；`analysis/16` 追加第十八节。验证：`skill-check.sh` PASS、`git diff --check` 干净、模板围栏成对。
- 2026-11-30 16:39 brief 结构修订：`brief-template.md` 骨架与逐节要求改为九节（加反向目标、方案对比表、高风险清单；删 7.2；第 8 节三条判据）；`self-check.md` 第 7 条改为接缝追验收或高风险项，门 1 呈报加高风险清单、授权项判据、完整档构建者预读；`tech-spec-template.md` 覆盖标准加测试策略与先例；`dev/SKILL.md` 门 1 与 `CONTEXT.md` brief/spec/seam 词条、`devflow/README.md` 同步；`analysis/16` 追加第十七节。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 15:45 入口分类修正：`dev/SKILL.md` 阶段 0 改四类入口并重写 description；`intake.md` 判断 B 改为微改动、新增判断 C 信息完整、判断 D 能否复述；`CONTEXT.md`「直接做」词条改为「微改动」；两份 README 与 `self-check.md` 门 1 同步；`analysis/16` 追加第十六节。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 14:47 新增人工测试清单：新建 `dev/references/manual-test-template.md`（位置、生成时机、骨架、填写规则、与门 3 关系、归档）；`dev/SKILL.md` 阶段 5 加生成段与门 3 指向；`verification/SKILL.md` 分层证据指向；`devflow/README.md` 模板清单与结构树、`CONTEXT.md` 词条、根 README 同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 14:44 测试分层步 4：`dev/SKILL.md` 阶段 5 第 1 条改「全量测试 + typecheck + lint + 构建 + E2E」，终审输入加四层结果与人工结论，最终报告七块改八块并新增「分层测试证据」；`verification/SKILL.md` 新增「分层证据」节、不可达项补四要素；`code-review/SKILL.md` 终审输入加第 5 条；`devflow/README.md` 门 3 与受控复述点、`CONTEXT.md` 门 3 同步。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 14:42 测试分层步 3：`dev/SKILL.md` 阶段 4 步 2 加「按测试层递进 + 每轮 typecheck + 任务收尾 lint」、步 3 验证加 typecheck/lint/构建、步 6 记账加各层条数与结果，回退协议新增「实现中发现模块边界/接口不合理」的处理；`tdd/SKILL.md` 加「按层递进」段与卡住对照表两条停下报告；`implementer-prompt.md` 新增执行纪律第 10 条、TDD 证据按层分组；`slice.md` 开发记录加「测试层」字段与义务；`code-review/SKILL.md` 评审分级首行改为模块边界/接口契约并核对 spec 同步；`devflow/README.md` 受控复述点补测试层顺序与检查点。验证：`skill-check.sh` PASS、`git diff --check` 干净。
- 2026-11-30 14:39 测试分层步 2：`slice.md` 切片规则新增「说得出主测层」，`plan.md` 模板每个任务加「主测层」「测试层」字段（T1、T2 示例同步），硬规矩同步；`self-check.md` 门 2 五问第 1 条改问靠哪一层证明；`CONTEXT.md` plan 词条同步；`devflow/README.md` 受控复述点补 `slice.md`。验证：`skill-check.sh` PASS、`git diff --check` 干净、plan 模板缩进与代码块结构完好。
- 2026-11-30 14:37 测试分层步 1：`tech-spec-template.md` 覆盖标准新增「测试分层」四层表（模块内单测 / 模块间集成 / E2E / 人工测试）与选层判据，矩阵引入「主测层」列；`task-spec-template.md` 测试规格改按层分组、头部声明各层条数、硬规矩同步；`self-check.md` 第 4 条与 4.1 改三层列与跨层重复判据，门 2 呈报改「测试层与条数 + 各层行数」；`CONTEXT.md` 新增「测试分层」词条并同步覆盖标准；`devflow/README.md` 术语表新增四行、旧称标注并入、受控复述点登记；`dev/SKILL.md` 门 2 呈报同步。验证：`skill-check.sh` PASS、`git diff --check` 干净、模板代码围栏成对。
- 2026-11-30 11:36 术语可读性调整：按「见名知意」逐条确认，`frontier`→本轮可问问题、`ready set`→可开工任务集、`pinned case`→防复发用例、`tracer-bullet slice`→端到端切片、`ledger`→记录（分开发记录与判断记录）、`self-review`→自审、`waiver`→豁免、`mutation check`→反向验证、`fallback`→降级、`冷却自审`→自审、`封闭清单/硬清单`→可自定清单/必须问清单、`allowlist`→白名单；`seam`、`design tree` 保留英文并在术语表写解释；`controller`、`implementer`、`reviewer`、`subagent`、`round` 保留英文；正文统一写 `brief.md`、`spec.md`、`plan.md`、`intake.md` 全称；实现形态正文用中文名，`dev-onboard` 的 L0–L4 改中文层名；新增 ADR-0007 取代 ADR-0004。验证：`devflow/tests/skill-check.sh` PASS、`git diff --check` 干净、旧词残留检查零（排除 analysis/ADR/ROADMAP 历史）。
- 2026-11-25 08:49 门 2 后实现段一致性修复：`dev/SKILL.md` 阶段 4 开头加开工 `context_usage` 读数(>30% 建议换会话再开工,定性为上下文维护不是门)、步 2 按形态分流缺口措辞、步 4 加「冷却自审」指针、形态表 L1 判据改为「读数 +15% ≤ 45%」；`dev-resume` 的任务循环由「tdd→verification→code-review→commit→勾选回填」改为「按阶段 4 步 1-7」并点名两处易错;`code-review` 补「冷却」定义(换一种读法、非等待)与门 3 终审输入包的「评审独立性」项;`slice.md` 评审字段要求写明 `reviewer(独立)` / `self-review(非独立)` 并同步示例;README 受控复述点登记阶段 4 开工读数。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过;未运行测试(文档改动)。
- 2026-11-25 02:28 新增 dev-backlog 待办盘点：新建 `prompts/dev-backlog.md` 与 `skills/dev-backlog/SKILL.md`(七类来源、准入三条、A~F 分级、覆盖声明、只读边界、25% 预算)；`dev-onboard` 补「传进来的参数怎么处理」(关注方向只改取景、动作请求转 `/dev`、盘点类转 `/dev-backlog`)与边界表一行；两份 README 结构树、命令表与命令数(五个→六个)同步。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过、SKILL.md 代码围栏成对;未运行测试(文档改动)。
- 2026-11-25 02:02 新增 dev-onboard 项目入职：新建 `prompts/dev-onboard.md`(命令入口,可选关注方向)与 `skills/dev-onboard/SKILL.md`(四层阅读清单 + 20% 预算 + 停止条件 + 八块呈报 + 验收判据与抽问 + 写入边界,5590 字节)；`intake.md` 加首次进入项目的 L0 指针(不复述清单)；两份 README 的结构树、命令表与命令数(四个→五个)同步。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过、SKILL.md 代码围栏成对;未运行测试(文档改动)。
- 2026-11-24 06:33 阶段 4 执行形态与评审分级：`dev/SKILL.md` 阶段 4 步 2 由「优先派 subagent + fallback」改为 L1/L2/L3 三档判据（剩余任务数 × 上下文预算）,步 3 验证收敛为亲跑一次全量加修复后定向,步 4 引用评审分级,步 6 与步 7 合并为「提交与记账同一个 commit」并重编号;`implementer-prompt.md` 简报由粘贴改指名(文件路径 + 只读章节白名单)+ L3 形态节与纪律 + 纪律第 9 条 + 输出节「读过的文件」+ 速查表两行;`code-review/SKILL.md` 核心原则改为「实施者不得给自己放行」、新增评审分级节、复审改优先 resume 原 reviewer;`slice.md` 开发记录加「形态」字段(含 context_usage 读数);README 受控复述点清单加形态一节并修正阶段 4 步号引用;`CONTEXT.md` 新增「实现形态」词条。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过、模板代码围栏成对;未运行测试(文档改动)。
- 2026-11-23 09:47 spec 与任务契约可读性：`tech-spec` 的「整体实现」与 `task-spec` 的「实现方式」由「一段叙述」改为固定四块/四行骨架并各带正例；`self-check` 第 9 条升级为排版唯一真值(新增叙述段 ≤3 句、单句 ≤60 字、事实链 >2 步改列表、三处抽检对象)；`task-spec` 伪代码注释改「用途/怎么用/出错时」三行问句 + 注释须写成句子 + 调用形状粒度定义 + `loadStore`/`saveStoreAtomic`/`rank` 三例正例；`brief-template` 排版纪律压为一行指针加两条 brief 特有规则(去重);README 受控复述点清单登记排版阈值;`self-check` 门 2 呈报加「只有时间看三处」指路(数据结构节 / 覆盖标准档位 / 任一任务的实现方式)。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过、三份模板代码围栏成对;未运行测试(文档改动)。
- 2026-11-23 09:31 新增判断台账(DECISIONS.md):新建 `dev/references/decisions-template.md`(条目格式、状态机、收录判据、与另几份文档的边界表、四个写入时机)；`dev/SKILL.md` 门 1 后登记与同步提交、回退协议加取代登记义务、收尾对账纳入台账、最终报告六块改七块；`slice.md` 的「结论」字段加台账去向、plan 模板加指针；`self-check` 新增 8.1 台账对账；`dev-resume` 第二步读有效条目；`domain-docs` 长期记忆两层改三层并新增台账节、`dev-doc` 沉淀对象加「跨特性判断」；`CONTEXT.md` 新增「判断台账」词条；devflow README 结构树、流程契约模板数、受控复述点清单同步。另将 `tests/skill-check.sh` 的 references 校验改为全库解析(首例为 domain-docs 跨技能指向 dev 的台账模板),self-check 门 1 呈报的「本次沉淀」加入台账条目。验证:`devflow/tests/skill-check.sh` PASS、`git diff --check` 通过;未运行测试(文档改动)。
- 2026-11-23 09:22 访谈分类判据硬化:`grilling` 的三分类由开放清单改为「封闭清单 + 七项硬清单 + 反向测试 + 两个可数信号」,未列举的一律默认归用户;`brief-template` 第 5 节补标记判据与反向测试、修正错误示例(原把「索引放内存不落盘」标 `[我]`,属成本量级,改 `[你]` 并补封闭清单内示例)、分流表拆为「用户可感知取值/命中硬清单 → `[你]`」与「封闭清单内选择 → `[我]`」;第 8 节授权项补准入(只收封闭清单内的事,防硬清单决策伪装成不需过问);`CONTEXT.md` 新增「封闭清单 / 硬清单」词条并同步 brief 条目。验证:`devflow/tests/skill-check.sh` PASS(grilling 6845 字节)、`git diff --check` 通过;未运行测试(文档改动)。
- 2026-11-06 13:28 发布 v4.1.1(起点 v4.1.0):内容为 11-04 测试职责分层/命令粒度/检查点/恢复协议补强——主测接缝与跨接缝重复自查、Expected 跑测条数与 self-check 2.1、终审接缝导航包、dev-resume 恢复协议同步;package.json 4.1.0 → 4.1.1,两份 README 安装 ref 同步 @v4.1.1;tag 沿用附注约定
- 2026-11-16 07:57 发布 v4.1.2(起点 v4.1.1):内容为 11-16 context-meter 修复——`promptGuidelines` 写死「阶段 3」而 v4.0.0 重划后逐任务开发已是阶段 4,改为「逐任务开发阶段」按名称引用抗重编号;context-meter.ts 头注释与 README 两处「不注入任何消息」对齐为「不向消息数组注入任何内容(仅随工具声明带一条静态 guideline 进 system prompt)」。验证:`node --experimental-strip-types devflow/extensions/context-meter.test.mjs` 14 项全过、`devflow/tests/skill-check.sh` PASS。package.json 4.1.1 → 4.1.2,两份 README 安装 ref 同步 @v4.1.2。
- 2026-11-04 17:48 修复 dev-resume 与阶段 4 一次性预检不同步：第二步读 plan 时判定「开工前接口预检」是否已有结果，并允许预检未完成时读全部契约；第四步 a 在恢复发生在 T1 前时先执行一次性预检（含 self-check 2.1 的测试命令可解析），再进任务循环；纪律段明确已有结果不重做。同步 devflow/README 结构树、analysis/04、analysis/16 与 ROADMAP。静态核对：`git diff --check` 与 `devflow/tests/skill-check.sh` 均通过；未运行测试（文档改动）。
- 2026-11-04 16:48 补测试命令检查点：`Expected:` 必须写跑测条数、0 条不算通过；tdd 与 implementer 同步核对与报告义务；self-check 新增 2.1 测试命令可解析；T1 前接口预检扩展测试基座与跨任务命名核对。同步 task-spec / tdd / self-check / dev / slice / implementer、CONTEXT、README、analysis/04、analysis/16 与 ROADMAP。静态核对：`git diff --check` 与 `devflow/tests/skill-check.sh` 均通过；未运行测试（文档改动）。
- 2026-11-04 15:39 完成测试职责分层与命令粒度优化：覆盖标准加「主测接缝」与跨接缝重复自查；红绿循环跑目标用例、任务收尾跑相关模块；整特性终审改为接缝导航包，完整 diff 保留可查。同步 tech-spec/task-spec/tdd/implementer/self-check、dev、code-review、CONTEXT、README、analysis/04、analysis/16 与 ROADMAP。静态核对：`git diff --check` 与 `devflow/tests/skill-check.sh` 均通过；未运行测试（文档改动）。
- 2026-11-03 17:55 发布 v4.1.0(起点 v4.0.0):内容为 2026-11-03 三轮修订——需求收集再定稿、spec/任务契约构成扩充与门 2 切片 quiz、编码阶段接口预检/命令 Expected/隐含高风险输入测试映射;package.json 4.0.0 → 4.1.0,两份 README 安装 ref 同步 @v4.1.0;tag 沿用附注约定
- 2026-11-03 04:02 需求收集再定稿:重划阶段 0 至门 1——入口按「修 bug / 直接做 / 大需求 / 拆包 / brief」顺序判断,文档只余一页纸与完整两档;访谈固定整轮、废止 3-6 上限,每轮短回述、末轮完整回述;新增方案对比(单独一条消息选定路线);intake 退回指针式(访谈纪律唯一真值回归 grilling);恢复访谈全程执行 domain-docs 的显式触发,门 1 呈报加「本次沉淀」,ADR 门 1 后落盘;CONTEXT.md 增「回述」「方案对比」词条;`analysis/04` 修正 3-6 上限的错误归属;`17-pending-fixes.md` 问题 1 按本方案修复、问题 3 随两道术语判据一并解决
- 2026-11-02 02:38 v4.0.0 收尾修正:修 `dev-resume` 一处批量改名误伤（「**非目标**机械地」应为「**不要**机械地」，原句语义被改反）；两份 README 安装 ref 由 `@v3.3.0` 补到 `@v4.0.0`；ROADMAP 当前阶段由「待发 v4.0.0」改为已发版
- 2026-11-01 **工作流重设计**（设计定稿 `../analysis/16-workflow-redesign.md`，讨论与实证 `../analysis/15-workflow-redesign-discussion.md`）:
  - **入口从分类改为判断**:删轻/重/巨三档与 classifier;新增 `dev/references/intake.md`(先看 → 两个判断 → 分析四件事 → 一轮 3-6 个 → 定大小);修 bug 分流到 `debugging`,不写需求文档
  - **四层文档**:`brief.md`(门 1,冻结)/ `plan.md` + `spec.md` + `tasks/T<n>.md`(门 2);新增 `brief-template.md`、`slice.md`、`tech-spec-template.md`、`task-spec-template.md`;删除 `design-template.md`、`spec-template.md`、`plan-template.md`、`design-checklist.md`
  - **门 2 恢复**:第一次端到端实跑证明「通知不停顿」等于不存在(agent 在门 1 后一口气跑到门 3,全会话只发 3 条文本);呈报形态定为任务清单 + 接缝与用例条数 + 覆盖标准档位 + 十条自查 + 三个问题,文件在呈报时已落盘
  - **十条自查**:原十条重排为八条主检 + 两条排版;新增第 7 条「接缝数量与名称对得上 brief」——唯一能抓需求阶段漏项的一条,与第 8 条「每条未定项都有承接」——防止欠账一路混到门 3
  - **契约精度精简**:四件套 → 签名 + 调用形状;副作用与错误行为只在有状态/会失败时写,但凡创建对象/持有缓冲/能累积的一律必写
  - **切片规则补落地**:prefactor 补进(账上早写「保留」但 SKILL 从未落地);expand–contract 重新采纳并加两条限定;新增「依赖要看用例能不能跑」「挡谁必须逐个点名」
  - **巨流程并入 dev**:删除 `skills/dev-map/` 与 `prompts/dev-map.md`,探路 = brief 草稿;`dev/SKILL.md` 的 classifier 一节删除
  - **`dev/SKILL.md` 瘦身**:15,762 → 8,956 字节(细节进 references,守 20,000 字符的 compaction 墙)
  - **新增静态检查** `tests/skill-check.sh`:字节上限、references 存在性、旧文件名、旧概念、frontmatter
  - 同步:两份 README、`CONTEXT.md`(20 词条重写为 18 条、按流程排序)、`grilling`(3-6 上限 + 问题三分类)、`tdd`/`code-review`/`dev-resume`/`debugging`/`dev-doc`/`dev-review` 的 description 与规格来源、`implementer-prompt`/`reviewer-prompt`;新增 ADR-0005/0006 并把 ADR-0001 标注为被取代;`analysis/03` 标注被取代,`04` 追加第七节,`15` 追加第九节

- 2026-09-09 v2 流程变更(源自 threejs-labs 三项目实证回顾):
  - 新增 `skills/dev/references/spec-template.md`(实现规格模板:接口四件套+pinned case+接口面穷举清单+非 seam 与视觉验收+变更记录)
  - 新增 `skills/dev/references/design-checklist.md`(设计自查清单,沉淀 10 条历史教训)
  - 重写 `skills/dev/references/design-template.md`(决策快照:背景/目标/方案/技术栈与依赖约束/权衡/开放问题,头部声明冻结语义)
  - `dev/SKILL.md`:阶段 1 写两份文档、门 1 批两份、阶段 2 先补用例详版再按接口组切任务、门 2 批详版+计划、阶段 3 变更记录义务、回退协议补 spec/design 冲突规则
  - `plan-template.md`:接口组字段、waiver 预登记写法、验收标准机检/目测分类
  - `tdd/SKILL.md`:用例表为红绿依据、期望值事实源、数值预算断言化、waiver 预登记
  - `code-review`:评审简报与派发模板加入 spec.md 接口组粘贴节
  - `dev-resume/SKILL.md`:恢复读取清单加入 spec.md(含变更记录)
  - `README.md` 与 `../analysis/03-distilled-workflow-design.md` 同步(修订 v2 注记)
- 2026-09-09 pi 包化:仓库根新增 package.json(pi 清单指向 devflow/skills 与 devflow/prompts,keyword pi-package);新增根 README.md;devflow/README 安装节改为 pi install git:github.com/GuangAD/devflow 为首选,install.sh 标注废弃;安装形态从「复制目录」升级为「git 地址安装+ref 锚定」
- 2026-09-14 01:34 design-template 方案概述节新增「模块划分鸟瞰」要求(A 单独可读:3-5 行模块组成与职责边界,签名仍归 spec);同步 analysis/03 门 1 清单;pi-w 首个验证项目的 design.md 已按新要求补写
- 2026-09-14 01:40 spec-template seam 接口规格改为按模块分节(### 模块路径同 design 鸟瞰/#### 条目),穷举清单按模块排序,编码方向明确按包分组——A 鸟瞰、B 模块节、plan 接口组三者词汇对齐
- 2026-09-15 tdd 纪律新增「mutation check(反向验证)」(源自 pi-w 实证过程中由评审处置长出的做法):为已发现缺陷补写的 pinned case,落地前须撤销修复并确认该用例确实转红、且红的正是这一条,再改回确认全绿;改坏后仍全绿视为断言空心,需加强到能失败为止;结果在开发记录留痕。同步点:tdd/SKILL.md 新增同名节并更新 frontmatter description、analysis/03 第六节新增对应条目、analysis/03 第十一节来源表新增一行(标记为新造)、根 README 纪律技能行补 tdd 描述、plan-template 开发记录注释补记 mutation check 结果
- 2026-09-15 新增 `/dev-map` 决策地图(补采上游 wayfinder,原列舍弃清单 ①「场景不符」):
  - 新增 `skills/dev-map/SKILL.md` + `skills/dev-map/references/map-template.md` + `prompts/dev-map.md`;地图为 `docs/maps/<日期>-<slug>/map.md` 单文件,五节(destination/备注/已定决策/fog/out of scope),ticket 用 checkbox + commit 哈希,认领 fallback 为「每会话一 ticket+解完即提交」
  - `dev/SKILL.md`:classifier 二分→三分(新增判巨信号:一次访谈装不下、有说不 sharp 的区域;判巨优先于判重),新增「巨流程(路由到 /dev-map)」节,阶段 1 增加「已有地图时已定决策直接作为访谈既有共识」,升级棘轮改为只可轻→重→巨单向升,frontmatter description 同步
  - `analysis/03`:命令集与 classifier 改三分;新增第六节「巨流程(地图层)」,原六~十一节顺延为七~十二(同步修正文内「见第六节」与本文件此处的节号引用);第十一期不做移除 wayfinder;第十节知识沉淀新增 docs/maps;来源表新增 wayfinder 行(标注原列舍弃、2026-09-15 补采)
  - `analysis/04`:wayfinder 从舍弃清单 ① 移入第二节采用表(7 项→8 项),并加注补采理由
  - 两份 README 同步(命令四个→五个、纪律技能 10→11 项、结构树、使用示例、留档清单移除 wayfinder)
- 2026-09-15 阶段 3 引入双形态执行引擎(解决上下文随任务数单调累积——状态已落盘,工作记忆没有):
  - 新增 `skills/dev/references/implementer-prompt.md`:implementer subagent 派发模板,输出格式含「下一步用得上的结论」字段(跨会话唯一的软依赖通道)
  - `dev/SKILL.md` 阶段 3:实现改为「优先派 implementer subagent / fallback 会话内实现」两形态;新增「依赖与派发顺序」小节(DAG ready set + 串行的三条形态理由)与「上下文预算」小节(无 subagent 时按需切换到 /dev-resume,而非每任务必切)
  - `plan-template.md`:依赖字段区分硬依赖与顺序偏好;开发记录示例与注释新增「结论」字段
  - `dev-resume/SKILL.md`:第二步读取清单加入开发记录的「结论」;纪律新增「主动切换与被动中断同一协议」与「恢复后先重算 ready set」
  - `analysis/03` 阶段 3 图示重写、第七节新增「任务执行引擎与上下文预算」;`analysis/04` 舍弃②标注 SDD 任务简报部分启用与 worktree 被砍的连带代价、第四节新造新增一行
  - `devflow/README` 同步(执行引擎取舍行、门自治说明、references 清单、implementer subagent 的三条边界、留档清单)
- 2026-09-16 两项改动:
  - **术语英文化(全链路)**:正文技术术语改用英文(A 类 22 项:subagent/seam/design tree/round/frontier/ready set/controller/implementer/reviewer/self-review/classifier/destination/fog/ticket/out of scope/ledger/waiver/fallback/pinned case/tracer-bullet/vertical slice/reduced reasoning tier),叙述仍用中文;devflow 自造词(轻/重/巨流程、反向验证、曳光弹切片)正文保留中文,英文仅供检索。范围:devflow 全部 skills/prompts/README/ROADMAP + analysis 四篇 + 根 README + package.json,共 25 个文件
    - skill 与 prompt **两层 description 均改为中英并存**——description 是路由层(渐进披露时 agent 只读它),只留一种说法会让对应触发路径失效
    - `devflow/README.md` 新增「术语表」24 行中英对照,承载自造词的英文检索,避免正文到处嵌括注
    - 保留不动:上下文/会话/访谈(B 类)、门/回退协议(C 类)、边缘词(词汇表/摩擦/深化/门卫)
    - 复查发现并修复三类英译粘连(替换规则顺序导致长模式被短模式先吃:`实现者子代理`→`implementersubagent` 等),已全仓清零
  - **上下文预算判据收紧**:原判据「后续任务不需要频繁重读 design/spec/plan 才能继续」是自指的软判据——上下文压力最先损害的正是"感觉到自己挤了"这个能力。改为三条可数信号(同一节文档本会话内第三次重读 / 最近两任务都需回翻前文才能确认接口 / 已记不清早前决定只能靠 git 或文档反查)+ 底线(完成 4 个任务后至少检查一次);`dev/SKILL.md` 阶段 3「上下文预算」节与 `analysis/03` 图示、第七节同步
  - **新增窄扩展 `extensions/context-meter.ts`**(devflow 首个非技能产物):模型无法感知自身上下文占用,pi 也不把用量放进模型可见的上下文(它只在 TUI footer 给人类看),故由扩展读取 pi 官方接口 `ctx.getContextUsage()`,**注册只读工具 `context_usage`**,供 dev 阶段 3 在任务边界按需调用
    - **传感器与策略分离**:扩展**只报数,不含任何阈值判断**;占比是否超标、何时去读,都写在 `dev/SKILL.md` 的「上下文预算」节(≥ 45% 提示切换)——改线不改代码、不重装包
    - **形态是工具而非注入**(2026-09-16 改定):早先版本挂在 `context` 钩子上、把读数追加到消息末尾。那会**夺走 prompt cache 的 message 级断点**——pi 把断点放在「最后一条 user/assistant/tool-result 文本内容」上(见 pi 文档 `models.md` 的 `cacheControlFormat` 说明),于是下一轮该位置换成别的消息,缓存条目「历史 + 读数行」不再是新请求的前缀,**整段历史命中不了**。改工具后读数只在被调用时进上下文,而那些位置本来就会被新内容顶掉。测试里有一条硬断言:**不注册任何事件钩子**
    - 数据来源与 TUI footer 同源(见 `@earendil-works/pi-coding-agent` 的 `footer-data-provider.d.ts`):末条 assistant 的真实 `usage` + 尾随消息估算,`contextWindow` 取当前模型实际窗口,故不写死窗口大小;接口返回 `tokens: null` 时(如刚压缩完)如实说明而不猜
    - 挂载:`package.json` 的 `pi.extensions` 指向该文件(与 `pi.skills`/`pi.prompts` 并列);同时补 `"type": "module"`,否则 Node 会因 `export default` 触发 ESM 重解析
    - **零运行时依赖**:`parameters` 必填且要求 TypeBox schema,而 TypeBox schema 即普通 JSON Schema,故写字面量 + `import type`(会被擦除)。取值 import `typebox` 会因解析不到该包而加载失败——它只存在于 pi 自己的依赖树里
    - `dev/SKILL.md` 阶段 3 第 8 步加入「调用 `context_usage`」,上下文预算节改为「工具 → 三条可数信号」两级降级;`analysis/03` 第一节「形态」由「pi 纯技能包、无扩展」改写、第七节同步;`analysis/04` 舍弃②标注 session hook 被部分回收、第四节新造新增一行;两份 README 同步
    - 测试已入库(本包唯一不能靠人工核对的产物):`devflow/extensions/context-meter.test.mjs`
- 2026-09-16 首次执行自我沉淀(用本包自己的 `/dev-doc`),补齐本仓库自身的知识层两层——此前这两个位置都是空的:
  - **根目录 `CONTEXT.md`** 领域词汇表 20 条,分三组:流程分层(轻/重/巨流程、三道门、升级棘轮)、巨流程(决策地图、destination、ticket、fog、frontier、out of scope)、开发(tracer-bullet slice、vertical/horizontal slice、ready set、implementer subagent、reviewer/self-review fallback、controller、seam、pinned case/mutation check/waiver、上下文预算与传感器策略分离)。按 `domain-docs` 格式写(一句话定义 + 边界 + 反义/易混淆),**不含实现细节**
  - **`docs/adr/`** 架构决策记录 4 条:0001 巨流程用无 tracker 的决策地图承载 / 0002 实现任务串行派发 / 0003 上下文读数以只读工具形态进入 / 0004 术语英文化采用分层策略。每条只记「为什么不是另一种做法」,**不复述流程细节**——流程细节的单一真值仍是 `analysis/03`,这样切是为了避免两份文档漂移
  - 门槛筛查剔除 4 项不合格候选(阈值写在哪 / 三条可数信号 / 保持命令启动 / 判巨优先于判重):它们要么改一行 Markdown 就能调、不算难逆转,要么已由 `analysis/03`、`analysis/04` 覆盖
  - 顺带查出一处真冲突并统一:`frontier` 在本仓库有**两个含义**(grilling 语境的"现在就能问的问题集" vs 决策地图语境的"可解的 ticket 集合"),已在 `CONTEXT.md` 分开定义并注明与 ready set 的分层差异
  - 交叉链接:根 README 新增「文档」两条指针、`devflow/README` 术语表加注「本表只做中英对照,定义见 CONTEXT.md」、维护说明新增一条(术语就地改,ADR 只可被取代)。位置经核实正确——`package.json` 只声明 `skills`/`prompts`/`extensions`,故根 `CONTEXT.md` 与 `docs/adr/` 不会被 `pi install` 带进用户项目
  - 对齐过期数字:本文件上方条目原写判据 ≥ 60%,而 `dev/SKILL.md` 实际为 **≥ 45%**,已改齐(该 60% 亦出现在 2026-09-16 的提交信息里,提交信息不改)
- 2026-09-16 **发布 v3.0.0**(tag 见本提交):起点 v2.1.0。本版内容即上方 2026-09-15~16 各组条目之和——`/dev-map` 巨流程与决策地图、阶段 3 双形态执行引擎与上下文预算、术语英文化、窄扩展 `context_usage`、根 `CONTEXT.md` + `docs/adr/` 知识层
  - **为何进主版本号**:术语英文化改动了技能与命令两层 `description` 的措辞,等于改触发行为;仓库形态也从「技能 + 命令」扩为「技能 + 命令 + 扩展」。两者都不是向后兼容的
  - 安装 ref 同步:根 README 与 `devflow/README` 各一处从 `@v2.0.0` 改为 `@v3.0.0`
  - tag 沿用既有约定:附注 tag,消息形如 `devflow vX.Y.Z:<要点列表>`
- 2026-09-16~17 pi-usage(pi 会话用量分析器)完成 v3.0.0 发布后首次重流程实证:6 任务 / 15 次子代理派发 / 三道门全程,回退协议与上下文预算(全程 ≤ 21%)表现符合设计;首次暴露三类新维度问题——implementer 违纪自行派发 subagent 且误信沙箱写入结果(「沙箱写入 ≠ 工作区落盘」,写入通道核查缺失)、reviewer 行号级误报(patch 坐标偏移)与「你没有 shell」措辞同实际工具集不符、平台类验收被等价替代测试假闭环。完整复盘见 pi-usage 项目 plan.md 开发记录
- 2026-09-17 07:35 阶段 3 子代理纪律硬化(源自 pi-usage 实证,六处技能契约):
  - `dev/SKILL.md` 阶段 3 第 3 步:implementer 报告声称的改动清单须与 `git status` 实况逐项核对,不符即整体降信——不采信一切未核实主张、全部亲验、违例记录在案
  - `implementer-prompt.md`:第 5 条补能力声明(不具备派发能力,也不要尝试;超范围写进「偏离与阻塞」),新增第 7 条写入自证(完成后运行 git status,实况原文粘贴进「工作区改动」节,禁凭记忆或转述)
  - `reviewer-prompt.md`:取证纪律第 3 条改环境无关措辞(取证只限差异文件与指定文件的只读阅读,命令类核查一律交 controller 代跑,环境实际带 shell 也不得使用);「取证方式」节改列实际使用的工具与代跑请求;controller 处置速查表加两行——报告行号一律视为 patch 内坐标(裁决前核对源码实况)、评审声称与源码实况分歧走「读源码静态路径证明 + 交复审者复核裁决」链,不临时改产品代码做变异
  - `tdd/SKILL.md`:mutation check 节新增归属声明——变异由正在改动这些文件的 implementer 在红绿循环内完成,controller 不代做
  - `verification/SKILL.md`:新增「不可达验收项」节——本机不可达即显式标注「未验证」并保留为遗留事项,禁止以不等价替代测试关闭验收项
  - `plan-template.md`:验收标准加门 2 不可达项预判;开发记录行内先记 BASE 短哈希(回退协议的 diff 基线,消「实际没错、字面没做」的偏离)
- 2026-09-17 08:31 design-template「方案概述」支持可选 mermaid 架构图:图承载模块间依赖方向与数据流向,与文字鸟瞰互补不重复(图不复述职责描述),按需画、属 design.md 冻结范围;design-checklist 加对应自查条目(图文一致、开发期修订走回退协议);analysis/03 门 1 清单同步

- 2026-09-18 07:33 seam 覆盖三层模型(源自 pi-web 中文金额转换器的边界覆盖讨论:8 条用例表盖不住零合并的维度组合):用例表定位收窄为「人审契约锚点,定规则」,覆盖标准改由新增的「覆盖声明」承载(等价类矩阵 + 机检铁律 + 枚举范围,门 2 批准「测到什么程度算全」),实现期照单兑现、发现维度漏项走 spec 变更记录回填、评审按声明审计。同步点:`spec-template.md` 节注释更新并在 pinned case 后加覆盖声明块;`dev/SKILL.md` 阶段 2 用例详版描述补覆盖声明;`design-checklist.md` 新增组合边界型 seam 自查条目;`tdd/SKILL.md` 默认制第 1 步补兑现要求并新增「覆盖兑现与回填」节;`code-review/SKILL.md` 与 `reviewer-prompt.md` 评审对照物加入覆盖声明
- 2026-09-21 03:19 覆盖声明两项缺口修复(源自 pi-web-new 对照旧项目基线的实证复盘):
  - 共享盲区——矩阵/枚举声明/评审三道关卡共用同一份维度清单,「跨段双内部零」组合整批漏列(仅单段扫掠+随机概率覆盖):`spec-template.md` 覆盖声明矩阵项补「维度两两交叉自检」并新增「参考实现吸收」条(存在参考实现/前代基线须吸收其敏感输入为矩阵行或哨兵);`design-checklist.md` 加对应自查条目(含教训)
  - mutation check 义务断链——规则在 tdd 正文、检查链无人认领,两代项目触发均未留痕:`tdd/SKILL.md` 触发分类消除模糊(评审处置产生的守卫用例一律按缺陷补写对待);`implementer-prompt.md` 执行纪律新增第 8 条「缺陷修复的完成定义 = 修复+守卫用例+反向验证+留痕四件齐」、controller 处置速查加核对行;`code-review/SKILL.md` 分级与处置节新增「缺陷修复的闭合条件」(无留痕即 Minor,补做前不闭合)

- 2026-09-22 架构评审回流(全量契约评审结论:骨架不动、点状修补;P1 三项 + P2 三项):
  - `dev-resume/SKILL.md` 第二步改 git log **双向核对**:补「commit 在但勾选缺」的反向核对——中断发生在「提交后、落盘前」窗口时,确认 commit 内容与任务相符后补勾选、补记开发记录,不重做该任务
  - `dev/SKILL.md` 阶段 3 新增「环境前提(派发前先探测)」段:implementer 与 reviewer 是角色名,由环境 subagent/任务工具解析承接(pi-subagents 内置 worker 别名含 implementer、内置 reviewer 只读),无承接能力走各步 fallback;`context_usage` 未注册或读数不可用走三条可数信号
  - `code-review/SKILL.md` 派发节新增:首次写 `.review/` 前检查使用方仓库 `.gitignore` 含 `.review/`,不含则提示添加并等确认(patch 误入提交会污染线性历史)
  - `dev/SKILL.md` 门 3 收尾补 spec.md「变更记录」节处置:默认原样留档;行数拖累 /dev-resume 回读时折叠为一段摘要,注明完整记录见 git 历史
  - `dev-doc/SKILL.md` 补分工声明:本文件只是路由入口,纪律单一真值在 domain-docs
  - `devflow/README.md` 维护说明新增「受控复述点清单」:mutation check(tdd / code-review / implementer-prompt / plan-template / analysis-03)、TDD waiver(tdd / plan-template / dev / analysis-03)、上下文预算与 45% 阈值(dev / analysis-03 两处 / ADR-0003 引用但不可改),改其一必查其余
  - `analysis/03` 同步并修两处漂移:第七节阈值 **≥60% → ≥45%**(dev/SKILL.md、ADR-0003、analysis/13 均为 45%,03 是唯一残存旧值——复述点清单建立当日即捕获首起漂移);第八节 typo「偷偹」→「偷偷」;第五节图示上下文预算行补 context_usage 工具优先;第七节新增「环境前提」条;第九节 resume 改双向核对;门 3 图示补变更记录处置

- 2026-09-22 呈报文档可读性改造(源自 pi-web-new 门点文档评审:文档按 agent 解析偏好写成巨型单段 bullet 与管道符流水账,人无法扫读、门点形同虚设):
  - 三模板新增**排版纪律**(design-template 头部 / spec-template seam 节注释):一个 bullet 一个事实(超 2 子句拆行)、编号项(①②③)分行成子 bullet、标题只放标识符(模块路径/函数签名)职责说明移下一行、多组「输入 → 期望」对照一律用表格;各嵌「坏 → 好」对照示例
  - `spec-template.md`:模块/条目标题瘦身(括注说明移出标题);四件套内部允许子 bullet;编码方向节要求多步顺序写编号步骤列表(箭头只许在步内)、已知坑每条独立 bullet
  - `plan-template.md` 开发记录改**块格式**:ledger 首行(任务 N | 状态 | commit)+ 字段缩进子行(BASE/评审/waiver/变更记录/结论/备注),空字段一律省略(评审与结论除外);resume 按标签读、人按行读,互不牺牲
  - 口径同步:`dev/SKILL.md` 步 7「追加一行」→「追加一块」;`tdd/SKILL.md` 留痕「开发记录行」→「开发记录块」;`code-review/SKILL.md` 闭合条件「有一行」→「有一条」;`implementer-prompt.md` 速查「该任务行」→「该任务块」
  - `design-checklist.md` 新增可读性自查条目(附教训);`analysis/03` 同步(第五节门 1 排版纪律两行、第九节开发记录块格式注记)

- 2026-09-23 pi-converter 实证回流(可读性改造首验,门 3 完成):
  - `spec-template.md`「变更记录」节改**块格式**(一条一块,附示例;过长按门 3 折叠纪律处理)——改造时漏掉的最后一个管道焊接点清零
  - `spec-template.md` pinned case 注释**咬死 mutation check 范围**:仅缺陷补写类须反向验证,常规用例只走默认制「亲眼看红」——pi-converter 生成的 spec 曾把「须留 mutation check」放宽到全体 pinned case,属过度执行
  - `analysis/03` 第九节同步(变更记录块格式注记)

- 2026-09-23 覆盖盲区教训回填(源自「段形态×组位 8 基线 7/8 无字面钉住」分析:往返/守恒类铁律判数值等价与结构自洽,书写惯例不在其判定域,惯例漏零不改数值、4 万条枚举往返全绿也测不出):
  - `spec-template.md` 机检铁律 bullet 末尾加「判定域提醒」:惯例类规则(零合并、固定前缀、可省略成分)必须靠矩阵代表行字面期望值钉住,不能只交铁律兜底
  - `design-checklist.md` 新增自查条目:书写惯例类规则有字面锚(附 8 基线教训)
  - `analysis/03` 第七节 seam 纪律同步同句
  - 注:机检铁律行因全半角标点差异经「ASCII 锚点 + 载荷文件」方式写入(Edit/PowerShell 字面量匹配均失败,字节级核实文件内容正常)

- 2026-10-13 03:33 新增 DESIGN.md 规范支持(源自项目规范接入方案讨论,采纳 Google Labs Stitch 开源的 google-labs-code/design.md 视觉规范,定位为项目规范体系的视觉类成员,与 AGENTS.md 指针、docs/standards/ 体系配合):
  - `dev/SKILL.md` 阶段 1 新增「涉及 UI 时先感知 DESIGN.md」:特性触及界面/视觉时检查项目根或 `docs/standards/`,有则纳入访谈素材;无则非阻塞推荐一次(一句话价值 + spec 仓库链接,可从现有 UI 代码提炼初稿),接受则纳入访谈或另开特性(用户定),婉拒则由 design.md 约束节留痕临时视觉依据;项目 AGENTS.md 写明「DESIGN.md 已知晓,暂不采用」即不再推荐
  - `design-template.md` 技术栈与依赖约束节补视觉约束写法:有 DESIGN.md 以引用写入(「视觉遵循 DESIGN.md(路径);本次例外:…」),不复述 token 值;无且涉及 UI 时留痕临时依据。经 plan.md 全局约束沿 implementer/reviewer 简报自动传递(既有约束链,零改动)
  - 边界:本包不内置 DESIGN.md 解析/校验(避免重复造轮子与前端依赖侵入通用包),机检由项目侧以 `@google/design.md` npm 包接入 lint,controller 经 verification 重跑覆盖
- 2026-10-13 10:33 发布 v3.3.0(起点 v3.2.3):内容即上方 DESIGN.md 支持条目;实项目首验(pi-notes 便签板,77 用例全过)见「最近验证」,婉拒留痕与静默行两分支待补测;安装 ref 同步根 README 与 devflow/README(@v3.2.1 → @v3.3.0);tag 沿用附注约定

## 进行中

无。

## 待办

- **优先 · v2.1.0 模板回流**:pi-w 的 ab9db9f 记为「按 v2.1.0 模板重写设计与规格」,该次对 design/spec 模板的改动尚未回写本仓库,项目侧与本仓库两份不同步
- **批次层（方案 B）待设计**:多个需求共用一次联调与验收窗口时,今天只能各走一套流程,缺「同批」这一层。已定雏形:批次只共享时间窗口、不共享承诺(各需求独立 brief / 验收 / 回滚);阶段 0 声明批次与顺序,串行执行且靠顺序隔离提交,收尾合并呈报但结论按需求分行、需求级裁决;台账不新增文件(有 ROADMAP 记 ROADMAP,否则各需求 plan.md 开发记录记一行);三道闸门——批次不共享承诺、每批不超过 3 个需求、上下文超阈值换会话。改动面预估:`dev/SKILL.md` 阶段 0 与阶段 5、`intake.md`、`report.md` 门 3、`execution.md` 上下文预算。与事项层的分工:事项管一个需求内部,批次管多个需求之间
- 变更记录机制评估:pi-w 已产生 15 条真实登记,可据此判断是否回填新的 design-checklist 条目
- 下一个实证项目继续观察:spec.md 的维护开销是否随特性规模线性增长(本次约 466 行)
- 巨流程待实证:`/dev-map` 尚未在真实项目跑过。观察点两条——判巨信号在真实需求上是否好用(会不会把"重"误判成"巨",使地图层变成必交的作业),以及地图走完后 design.md 从已定决策生成是否真省掉了门 1 的大半访谈
- implementer subagent 待实证:观察三点——派发简报的信息量是否够 subagent 独立完成任务(频繁 ⚠️ 或擅自扩接口 = 简报不足)、controller 上下文的实际降幅有多大、「下一步用得上的结论」的留空率是否过高(过高说明这个字段设计得不对)
- (已安装副本同步)仓库内技能更新后,需重新复制或软链到 pi 技能目录方可在会话中生效

## 阻塞

无。

## 最近验证

- 2026-12-17 16:16 subagent 派发补 `skills` 风格口径：每次派发使用新上下文窗口（fresh context），只传填好的任务/评审提示与文件指针，不继承 controller 会话历史；不绑定工具名、不写平台适配表；明确用户要求按 dev 流程执行即视为授权按流程派发 implementer/reviewer subagent，不再索要授权，禁止以未单独授权为由自审或跳过评审；`execution.md`、`dev/SKILL.md`、`implementer-prompt.md`、`reviewer-prompt.md`、`CONTEXT`、`README`、`devflow/README`、ADR-0013、skill-check 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 38 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-17 12:02 任务契约强制化、`spec.md` 契约治理与阶段 0/1 门禁收紧：`intake.md` 改为写需求前先发缺口扫描，不以用户列几点或 agent 能复述作为跳过访谈依据；`requirements.md` 新增「拍板项检查与门 1」，待用户授权拍板事项先对话确认、更新复检，无遗留才进入 `awaiting-gate-1`；`planning.md`、`dev/SKILL.md`、`templates/plan.md`、`implementer-prompt.md` 明确标准路径每个任务必须写 `tasks/Tn.md`，plan 第 4 节只放任务索引；新增 `templates/spec.md` 与准入判据（同一数据结构/跨模块契约被多个模块或任务共同消费且 plan 第 2 节无法唯一承载时才建 `spec.md`），存在时 plan 第 2 节必须引用并纳入 `plan_hash`；`workflow-check.mjs` 校验 plan 索引与 `tasks/Tn.md` 双向一致、`depends_on` 一致、任务契约必需章节及命令/Expected 非空，校验 `spec.md` 引用与文件存在双向一致、必需章节非空并纳入 `plan_hash`，新增 9 项回归测试（共 38 项）；新增 ADR-0011/0012 并标注 ADR-0009 部分被取代；README/DESIGN/CONTEXT/analysis/真实任务场景和 skill-check 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 38 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过；新检查器对旧 `pi-rust-calculator` 门 2 计划报缺少 T1~T5 任务契约；任务契约模板与 planning 要求正文用有序/无序列表、涉及代码条目写清签名或类型形态并说明用途/使用场景、Expected 为具体用例且不设条数门槛，plan 模板第 2 节也要求接口签名与字段约束，spec 模板补用途列/用途行，skill-check 同步；新增 ADR-0013，评审强制由独立 reviewer subagent 执行、实现通道只看计划期风险（低 controller 直接实现，普通/高 implementer subagent），去掉上下文判据与自动降级，无可用 subagent 时停下等用户决定，code-review/execution/acceptance/SKILL/模板/CONTEXT/DESIGN/README/analysis/真实任务场景/skill-check 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 38 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-16 09:30 耗时账接入工作流：`run.md` 模板新增「耗时账」（阶段：需求与门 1 / 计划与门 2 / 实现 / 最终验证与终审 / 人工验收与门 3，含 ISO 8601 带时区的起止时间、总耗时、用户等待、执行耗时；任务：每任务实现 / 验证 / 评审与修复分列并合计）；`execution.md` 与 `dev/SKILL.md` 定义口径和各阶段打点；`result.md` 新增「耗时摘要」，`acceptance.md` 门 3 呈报同步；`workflow-check.mjs` 门 3 校验 run.md 耗时账（阶段 + 任务分节）与 result.md 耗时摘要，新增 3 项回归测试先红后绿；README/DESIGN/CONTEXT/analysis/真实任务场景/skill-check 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 29 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-16 09:12 门 2 前置实现蓝图：`templates/plan.md` 新增「3. 实现蓝图与关键机制」（目标 Mermaid 图/状态所有权/机制不变量与方案代价/取舍与适用前提/人工验收草案），后续节号顺延；`planning.md` 与 `dev/SKILL.md` 要求门 2 确认并在突破蓝图/机制时回门 2；门 3 的 `templates/implementation.md` 收紧为对照批准蓝图写实际差异、机制落点与证据、新增限制/偏离与判断点，不重复已批准设计；`acceptance.md` 同步；README/DESIGN/CONTEXT/analysis/root README/真实任务场景与 skill-check 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 26 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-16 09:06 新增门 3 实现说明 `implementation.md`：新增 `devflow/skills/dev/references/templates/implementation.md`（一眼结论与范围、需要用户判断的点不限条数并按后果排序+「先看这一条」、Mermaid 结构与数据流主图+图注、关键机制与不变量表+必要时序图、取舍与适用前提、偏离、未验证/风险/证据入口）；`acceptance.md`、`dev/SKILL.md`、`templates/result.md`、`README/DESIGN/CONTEXT/analysis/root README/真实任务场景` 接入：门 3 前标准路径必须生成、`result.md` 引用它、门 3 呈报给出路径与「先看这一条」；`workflow-check.mjs` 在门 3 校验文件存在、非空、被 result 引用，新增 3 项回归测试先红后绿；`skill-check.sh` 增加模板与 Mermaid 关键标记检查；检查器修复「非全部通过时因『T1~T4 全部完成』或『尚未全部通过』误报」，补 2 项测试。验证：`npm run check` 通过（context-meter 14 项、workflow-check 26 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-16 08:14 补齐门 3 人工测试文档：新增 `devflow/skills/dev/references/templates/manual-test.md`（准备/步骤/预期/`- [ ]` 勾选项/实际与结论回填/不能自动化原因/结果汇总）；`acceptance.md`、`dev/SKILL.md`、`templates/result.md`、`planning.md`、`templates/plan.md` 明确门 3 前生成 `<计划目录>/manual-test.md`、人工项未执行或未通过时相关 AC 不得标「通过」；`workflow-check.mjs` 在门 3 校验人工测试行引用与文件存在（不适用时不要求），新增 3 项人工测试校验回归测试先红后绿；随后修检查器误报：非全部通过时不再因「T1~T4 全部完成」或已加否定的「尚未全部通过」报错，仅拦未加否定的「全部通过」宣称，补 2 项回归测试先红后绿；`skill-check.sh` 增加模板与引用检查；README/DESIGN/CONTEXT/analysis 同步。验证：`npm run check` 通过（context-meter 14 项、workflow-check 23 项、skill-check PASS）、`node --check`、`bash -n`、`git diff --check` 通过。
- 2026-12-14 01:01 验收驱动工作流重构验证：`npm run check` 通过，含 context-meter 14 项与 workflow-check 18 项；`node --check devflow/src/workflow-check.mjs`、`bash -n devflow/tests/skill-check.sh`、`git diff --check` 均通过。审查中补出 `draft-plan` 在 plan 未创建时误报缺失的边界，新增回归用例并确认红转绿；同时消除任务 commit 自指哈希的记录矛盾。外部真实项目与独立 reviewer 尚未实跑，测试任务已写入 `tests/real-task-scenario.md`，不计入已完成验证。
- 2026-12-03 15:04 人工测试清单改可勾选核查：`manual-test-template.md` 的清单由六列表改为任务列表——每条 `- [ ]` 一个可勾选项，下接关联验收 / 步骤（有序子项）/ 预期 / 实际 / 结论；通过由用户点勾判定，不通过保持未勾并在实际与结论里写现象与定位；汇总口径改为「已勾选 n / 未勾选 n（其中失败 n、未执行 n）」。`SKILL.md` 阶段 5 与 `completion-report-template.md` 第 5 节同步口径。实例 `oberYunFrontend/docs/plans/2026-12-03-multi-role-import/manual-test.md` 转换：10 项全部为勾选项，表格行残留 0。验证：`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-12-03 11:59 有序列表范围补齐核查：判据定为「会被别处按条回指的清单才用有序列表，纯说明性列表保持圆点」，写入 `self-check.md` 第 9 条排版条目。按判据补四处：`brief-template.md` 第 2 节非目标 / 反向目标 / 失败形态与第 8 节授权项（门 1 逐条确认三条判据）、`task-spec-template.md` 第 1 节完成标准（评审逐条判规格符合）、`completion-report-template.md` 第 6 节判断项（门 3 逐条认不认）；第 7 节保留四组固定标签，组内多条目才用序号。实例 brief 同步：第 2 节三组各自从 1 起编、第 8 节授权项 4 条。验证：`skill-check.sh` PASS、`git diff --check` 干净、四份模板围栏未变。人工核对通过。
- 2026-12-03 11:54 清单改有序列表核查：`brief-template.md` 第 4 节约束、第 5 节关键决策、第 7 节验收一律改为有序列表（`1.` `2.` …），并写明理由——后面按序号回指时圆点给不出号码；第 7 节多事项时按事项分组、组内重新起编。实例 `oberYunFrontend/docs/plans/2026-12-03-multi-role-import/brief.md` 同步转换：C 6 条、D 11 条、I1 8 条、I2 5 条，前缀零残留；第 9 节保持两列表（风险 / 处置）不加编号列。验证：`skill-check.sh` PASS、`git diff --check` 干净、实例前缀残留 0。人工核对通过。
- 2026-12-03 11:24 事项表改分块核查：`brief-template.md` 第 2 节的目标由「事项表（五列）」改为「按事项分块」——粗体事项名 + 目标 / 验收 / 依赖 / 状态 四行，验收只写条数与第 7 节指针（避免两处清单漂移），并写明不用表格的理由（列一多长句被挤进窄单元格）。同步改 `intake.md` 两处、`self-check.md` 第 1 条、`SKILL.md` 入口表、`CONTEXT.md` 词条，「事项表」措辞全仓清零（0 处残留）。实例：`oberYunFrontend/docs/plans/2026-12-03-multi-role-import/brief.md` 的五列表已转分块，验收指针指向第 7 节（I1 7 条、I2 5 条，与第 7 节实际条数一致）。验证：`skill-check.sh` PASS、`git diff --check` 干净、`SKILL.md` 入口表单元格宽度仍 94 / 122 对齐。人工核对通过。
- 2026-12-03 09:22 契约头部改列表核查：`task-spec-template.md` 的「节头部三行」由 `text` 代码块改为列表——代码块不换行，接口一多就横向滚动；写法规约同步（按模块分组、一行一个模块、接口名加反引号、备注用括号跟后面、同模块超 6 个再拆行）。实测项目六份契约全部转换：`T1`–`T6` 的 `text` 块残留 0、旧「消费:」冒号格式残留 0。验证：`skill-check.sh` PASS、两侧 `git diff --check` 干净、六份契约围栏全偶数（4 / 8 / 72 / 6 / 2 / 2）、模板围栏 22 个成对。人工核对通过。
- 2026-12-03 09:17 可空字段声明核查：`task-spec-template.md` 加规则——有 body 的响应必须跟一行「可空字段」（无则写「无可空字段」），区分 `null` / 字段缺省 / 空数组三种空；统一错误体与 `accept` 的 `kind` 体在清单开头声明一次即可，条目内不逐条重复。`self-check.md` 第 2 条加「有 body 的响应是否回答可空性」；`CONTEXT.md` 端点契约词条同步。实测项目 `tasks/T3.md` 补 8 条成功响应的可空声明，清单开头补两处字段非空说明；实测挖出的真实缺口：`GET /api/me` 的 `role` 服务端类型为 `MemberRole | null`、契约示例写 `admin`、客户端类型写死非空，正确性只靠 `ensureDefault` 保证成员身份这一未写下的不变量 —— 现已在契约中写明。验证：`skill-check.sh` PASS、两侧 `git diff --check` 干净、19 个响应 JSON 块中 12 个非错误体全部覆盖（8 条「可空字段」行 + 4 条 `kind` 体由清单开头声明）、请求 body 块不计入、`T3.md` 围栏 74 个成对。人工核对通过。
- 2026-12-03 09:10 响应形式统一核查：模板四要素第 4 条改为「响应：一行一个状态码，下一行给该响应的 JSON body」，补「成功与失败同一形式」一段，禁用清单加「成功给 JSON、失败只写 code」；`self-check.md` 第 2 条改为「成功与失败的响应是否同一形式」；`CONTEXT.md` 端点契约词条同步。实测项目 `pi-dev-flow-pref/v2` 的 `tasks/T3.md` 端点契约整节重写：11 个端点、33 条响应，每条状态码一行 + JSON body，错误 message 取自服务端实现（`invalid_email` / `not_admin` / `not_member` / `not_pending` / `not_found` / `invalid_name` / `invalid_code` / `unauthorized`），`accept` 四条分支保留 `{ "result": { "kind" } }` 例外。验证：`skill-check.sh` PASS、两侧 `git diff --check` 干净、`T3.md` 围栏 74 个成对、旧写法（`^\s*- (失败|成功)`）残留为零、spec 21 行接口全部被契约列名。人工核对通过。
- 2026-12-03 08:54 接口描述修订核查：`skill-check.sh` 全项 PASS（`dev/SKILL.md` 15,757 字节 < 20,000）；`git diff --check` 干净；六份改动文件 `w/crlf`；`task-spec-template.md` 围栏 24 个成对；单向规则残留检查——「本节出现的每个接口」已带补表方向，「每个接口都在模块契约」仅剩小标题，正文两条方向齐全；「端点反查」在三处落地（`slice.md` 硬规矩、`SKILL.md` 阶段 4 预检、`self-check.md` 第 3 条）；禁用写法（记号式响应列 / 集中 DTO 节 / 跨文档引用）在模板与自查中口径一致。人工核对通过。
- 2026-12-02 17:54 事项层修订核查：`skill-check.sh` 全项 PASS；`git diff --check` 干净；十份改动文件 `git ls-files --eol` 全为 `w/crlf`（无混合行尾）；「几件独立的事 / 不混进同一份 brief」在技能与提示词内零残留（仅新判据行保留「拆开排序」）；入口表八行单元格宽度对齐（94 / 122）；事项口径在 `SKILL.md` 入口表、`intake.md` 拆分节与回述结果表、`brief-template.md` 第 2 节、`plan-template.md` 提交分组、`slice.md` 硬规矩、`report.md` 门 1/2/3、`self-check.md` 第 1 条、`task-spec-template.md` 事项号、`CONTEXT.md` 词条九处互不矛盾。人工核对通过。
- 2026-11-30 17:34 spec 先于切片核查：阶段顺序与 ADR-0008 一致；「接口面清单」在 devflow 与 CONTEXT 零残留（analysis 与 ADR 历史除外）；`skill-check.sh` PASS；`git diff --check` 干净；三份模板代码围栏成对。人工核对通过。
- 2026-11-30 16:39 brief 结构修订核查：九节骨架与逐节要求一致；`7.2` 残留仅剩 intake 的完整档信号；`self-check.md` 第 7 条与 `brief-template.md` 第 9 节口径一致；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 15:45 入口分类修正核查：判断顺序与四类入口在 `dev/SKILL.md`、`intake.md`、`CONTEXT.md`、README 四处一致；「直接做」残留仅剩动词用法；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 14:47 人工测试清单核查：`dev/SKILL.md` 引用路径存在；模板骨架与门 3 汇总口径一致；README 模板数由五改六；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 14:44 测试分层步 4 核查：门 3 八块与 verification「分层证据」口径一致；不可达项四要素完整；终审输入五块；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 14:42 测试分层步 3 核查：阶段 4 步 2-3、回退协议、tdd 按层递进、implementer 纪律第 10 条、slice 测试层字段、code-review 评审分级六处口径一致；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 14:39 测试分层步 2 核查：`slice.md` 的 plan 模板 T1/T2 字段齐全、缩进一致；`self-check.md` 门 2 五问编号连续；`skill-check.sh` PASS、`git diff --check` 干净。人工核对通过。
- 2026-11-30 14:37 测试分层步 1 核查：`devflow/tests/skill-check.sh` PASS；`git diff --check` 干净；tech-spec / task-spec / README 代码围栏成对（10 / 14 / 12）；四层定义以 `tech-spec-template.md` 为唯一真值，`task-spec-template.md` 与 `self-check.md` 只引用不复述。人工核对通过。
- 2026-11-30 11:36 术语调整核查：`devflow/tests/skill-check.sh` 全项 PASS；`git diff --check` 干净；白名单内旧词（接缝、曳光弹、解锁集、钉住用例、冷却、封闭清单、硬清单、台账、mutation check、self-review、waiver、fallback、allowlist、frontier、ready set、pinned case、tracer-bullet、ledger）残留为零；中英粘连检查无命中；`CONTEXT.md` 行数 201→207，逐段核对无换行丢失。人工核对通过。
- 2026-11-06 13:28 v4.1.1 发版前核查:devflow/tests/skill-check.sh 全项 PASS、context-meter.test.mjs 全部通过、git diff --check 干净;package.json 与两份 README 版本引用核对一致;不纳入提交的 .pi/ 本地配置与临时文件已剔除。人工核对通过
- 2026-11-04 17:48 dev-resume 恢复协议核对：`git diff --check` 干净，`devflow/tests/skill-check.sh` 全项 PASS；预检状态判定、读全部契约例外、第四步 a 前置预检、纪律不重做四处互相引用一致；与 `dev/SKILL.md` 阶段 4 开头及 `self-check 2.1` 口径对齐。人工核对通过。
- 2026-11-04 16:48 测试命令检查点核对：`git diff --check` 干净，`devflow/tests/skill-check.sh` 全项 PASS；跑测条数规则在模板、TDD、implementer 报告、controller 处置速查、自查 2.1 与 T1 前预检中交叉引用完整；模板 12 步示例已全部改为具体命令 + 条数。人工核对通过。
- 2026-11-04 15:39 测试职责分层优化核对：`devflow/tests/skill-check.sh` 全项 PASS（dev/SKILL.md 10,372 字节 < 20,000 阈值）、`git diff --check` 干净；主测接缝/命令粒度/终审导航三类规则在模板、技能、主流程、术语表、分析账目与 ROADMAP 中交叉引用完整；抽样档与矩阵口径已统一。人工核对通过。
- 2026-11-03 17:55 v4.1.0 发版前核查:对三轮修订改动做 `devflow/tests/skill-check.sh` 全项 PASS(含 dev/SKILL.md 10,369 字节 < 20,000 阈值)、`context-meter.test.mjs` 全部通过(读数不可用/除零防护/窗口变化行为)、`git diff --check` 干净;安装 ref 与 package.json 版本号核对一致;不纳入提交的 `.pi/` 本地配置与临时文件已剔除。人工核对通过
- 2026-11-03 15:32 编码实现与测试执行补强：阶段 4 首任务前做任务间接口预检并将结果写入 plan；任务契约命令步骤要求 `Expected:`，implementer 对照每条命令输出，controller 核对其证据并重跑最终验证；覆盖标准明确把隐含高风险输入映射到具体用例。同步 dev / TDD / implementer prompt / task-spec / tech-spec / self-check、CONTEXT、README、analysis/04、analysis/16 与 ROADMAP。静态核对：`git diff --check` 通过，交叉引用与新规则命中完整；未运行测试（文档改动）。
- 2026-11-03 15:01 完成 spec/task-spec 与切片规范扩充：`spec.md` 取消篇幅上限并将整体实现、按需流程图置前，模块划分写路径；任务契约将实现方式与按需流程图置前，接口节写文件落点，可选任务局部数据结构；门 2 quiz 检查粒度、硬依赖、合并/拆分，`挡谁：无` 明确代表无下游依赖。更新模板、dev skill、CONTEXT、README、analysis/04、analysis/16 与 ROADMAP。静态核对：`git diff --check` 通过，旧的一页半限制和错误「可立即开始」标记在现行文档中无残留；未运行测试（文档变更）。
- 2026-10-13 08:04 DESIGN.md 支持 pi-notes(便签板)实项目首验:重流程全程走通(门 1→门 2→3 任务→门 3,9 commit)。契约核对——design.md 约束节按模板引用式写法(「遵循 DESIGN.md(项目根);本次例外:无」);DESIGN.md 随首任务起草,token 结构完整(colors/typography/rounded/spacing/components + 引用语法);视觉约束经 plan.md 全局约束逐字传递;视觉起草与样式按 TDD waiver 预登记走门 3 目测替代验收;style.css 以 CSS 变量落地 token 并注释来源;AGENTS.md 工程边界入「遵循 DESIGN.md,不硬编码色值」。controller 亲验 `npm test` 77 用例全过。未测分支:婉拒留痕与 AGENTS.md 静默行(本次直接走接受路径),待补测
- 2026-10-13 03:33 本次改动核查:DESIGN.md 相关改动 grep 全仓复查,落点仅 3 文件(`dev/SKILL.md` 阶段 1 / `design-template.md` 技术栈与依赖约束节 / ROADMAP 登记行),无其他散落提及;感知段「写法见模板」与模板引用句口径互恰(引用不复述 token、婉拒留痕临时依据措辞一致);ROADMAP 新条目落位于已完成节末尾(09-23 条目后、进行中前),子项缩进与列表结构完好。人工核对通过

- 2026-09-22 可读性改造核查:「开发记录行/该任务行/追加一行」口径 grep 复查,旧称仅存于 ROADMAP 历史记录;plan-template 块格式、spec-template seam 节改后通读,markdown 结构完好(注释块嵌套列表、表格、标题层级无损);三模板排版纪律措辞互查一致(子句拆行/编号分行/标题瘦身/对照表格四条);顺手修掉 seam 注释里一处「只写 函数名」多余空格。人工核对通过

- 2026-09-22 本次改动核查:改动点 grep 复查全部命中(双向核对×2、环境前提×2、`.gitignore` 检查×2、变更记录处置×2、复述点清单×1);「≥60%」与「偷偹」全仓清零(仅存于 ROADMAP 历史记录);dev-resume、code-review 改后通读 markdown 结构完好;45% 现存位置(dev/SKILL.md、analysis/03 两处、ADR-0003、analysis/13)与复述点清单登记一致。人工核对通过

- 2026-09-21 03:19 本次改动核查:5 个技能文件改后逐处 diff 复核(含一次锚点跨文件撞车的错插,当场定位还原并换无歧义锚点重做);新增条文术语口径与现状一致(mutation check/反向验证混用沿用、哨兵为描述性用词不入术语表);编辑前先读取确认仓库与安装副本逐字节一致,全部改动落在仓库后同步安装副本并逐文件比对。人工核对通过
- 2026-09-18 07:33 本次改动交叉引用一致性检查:`grep 覆盖声明` 于 skills 目录 7 处命中(spec-template 2 / tdd 3 / dev 1 / design-checklist 1 / code-review 2),与计划改动点一一对应、无断链;spec-template.md 与 tdd/SKILL.md 改后全文通读,markdown 结构完好(覆盖声明块嵌套、新节位置在 mutation check 与卡住对照表之间);「3-8」表述全文仍仅指用例表,上限语义未变。人工核对通过
- 2026-09-16 `extensions/context-meter.test.mjs` 14 项全过(注册名与 schema / **未注册任何事件钩子** / 低占比照实报出,证明不做阈值判断 / 高占比照实报出 / 报数含绝对量与窗口 / 读数不可用的三种情形都如实说明 / 窗口为 0 不除零 / 窗口变大时同样 tokens 占比下降)。运行:`node --experimental-strip-types devflow/extensions/context-meter.test.mjs`
  - 其中「未注册任何事件钩子」是**结构性断言**:它保证扩展不注入消息、不吃 prompt cache,是一旦有人想改回注入就会立刻变红的那道闸
- 2026-09-09 全包交叉引用一致性检查:旧引用(「design.md 测试策略节」)已清零;spec.md/design-checklist 引用链完整;plan-template 任务详情节无残留重复行(人工核对通过)。**注**:自 2026-09-16 起本包不再是纯 Markdown,含一个 `.ts` 扩展,其行为由上述测试覆盖,不能只靠人工核对
