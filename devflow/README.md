# devflow — 个人开发工作流(pi 技能包)

由 mattpocock/skills 与 obra/superpowers 蒸馏而成的个人 AI 编码工作流。
设计定稿见 `../analysis/16-workflow-redesign.md`(2026-11-01 重设计);更早的 `analysis/03` 已被它取代。

**一句话**：一个 `/dev` 命令走天下——接到需求先看清再按序判断入口（修 bug / 微改动 / 需求 / 大需求 / 拆包）。信息完整就跳过访谈直接写 brief.md；微改动免流程文档但仍走 TDD；其余整轮访谈、方案对比后写 brief.md（门 1），写完技术规格、切完片、写完全部任务契约再停一次（门 2），然后逐任务自治开发，最后门 3 验收。三道门守方向/路径/结果,门之间 agent 自治,一切状态落盘在 git 里的文档中。

## 结构

```
skills/                    # 技能:工作流逻辑
├── dev/                   # 主入口:入口分流 + 五阶段 + 三道门 + 回退协议
│   └── references/        #   intake.md(看清/入口/定档,访谈纪律指向 grilling)、brief.md/tech-spec/slice/task-spec/manual-test 模板、
│                          #   自查清单、implementer 派发模板、判断记录(decisions)模板
├── dev-doc/               # 知识沉淀(CONTEXT.md + DECISIONS.md + ADR)
├── dev-onboard/           # 项目入职:分层读懂项目,回述底图 + 抽问
├── dev-backlog/           # 待办盘点:七类来源汇总,只读,带来源清单
├── dev-resume/            # 中断恢复协议(含 T1 前预检状态判定)
├── dev-review/            # 代码库巡检
├── grilling/              # 纪律:访谈唯一真值(整轮/本轮可问问题/每轮短回述)
├── domain-docs/           # 纪律:词汇表 + 判断记录 + ADR 维护
├── tdd/                   # 纪律:红绿循环 + 豁免 白名单
├── code-review/           # 纪律:评审分级 + 分级处置
│   └── references/        #   评审派发模板 + 复审专用模板
├── debugging/             # 纪律:根因先行诊断
└── verification/          # 纪律:证据先于声称

prompts/                   # 命令:固定入口
├── dev.md                  # → /dev <任务描述>
├── dev-doc.md              # → /dev-doc [术语/决策]
├── dev-onboard.md          # → /dev-onboard [关注方向]
├── dev-backlog.md          # → /dev-backlog [时间窗或特性名]
├── dev-resume.md           # → /dev-resume [计划]
└── dev-review.md           # → /dev-review [范围]

extensions/                # 扩展:devflow 唯一的非技能产物
└── context-meter.ts        #   注册 context_usage 工具:读上下文占比,只报数、不判阈值

tests/
└── skill-check.sh          # 技能文档静态检查:字节上限、引用完整、无旧概念残留
```

## 安装

**首选:pi 包方式**(仓库根 package.json 已声明 pi 清单):

```bash
pi install git:github.com/GuangAD/devflow@v4.1.2   # 全局,锚定 ref
pi install -l git:github.com/GuangAD/devflow      # 项目级(.pi/settings.json)
pi -e git:github.com/GuangAD/devflow              # 试用不安装
```

升级:仓库打新 tag 后 `pi install git:github.com/GuangAD/devflow@<新ref>`;未锚定 ref 的安装可被 `pi update --extensions` 跟进。

**本地开发本包时**:`pi install -l <本仓库路径>`——本地包直接从解析路径加载,不复制,改完即生效(新会话)。

重启 pi 后,输入 `/` 应能看到 `dev`、`dev-onboard`、`dev-backlog`、`dev-doc`、`dev-resume`、`dev-review` 六个命令。

## 使用

### 第一次进入项目、定期盘账

```
/dev-onboard                    ← 还没需求、要读懂这个项目:四层阅读→八块回述→抽问验收
/dev-backlog                    ← 盘点遗留与未完成项:七类来源,只读,带来源路径
/dev-backlog 侧栏              ← 只盘某个特征/时间窗
```

### 日常开发

```
/dev 给项目加团队邀请功能        ← 有设计决策:阅读→提问→需求文档(门 1)→规格+切片+契约(门 2)→逐任务开发→验收(门 3)
/dev 修复导出时的报错           ← 有东西坏了:走根因先行,复现→定位→回归测试
/dev 把单租户改造成多租户        ← 说不清的大需求:先定终点→一次解一件→清晰后回到正常流程
/dev 把首页标题改成小站          ← 纯文案微改动:不写流程文档,TDD 豁免留痕,做完汇报
/dev 给搜索页加搜索历史(需求已写全) ← 跳过访谈,直接写一页纸 brief.md,门 1 后固定流程
/dev-resume                     ← 中断后续命
```

### 你会出现的三个点

1. **门 1**:确认需求文档 `brief.md`——目标 · 非目标 · 反向目标 · 失败形态、选定方案（含对比表）、关键决策（你定的与我定的）、未定项、高风险清单
2. **门 2**：确认 `spec.md`（整体实现/模块边界与依赖/模块契约/数据结构/测试策略与覆盖标准/Review Focus）+ `plan.md`（切片理由、任务与依赖）+ 全部任务契约（完成标准/涉及文件/实现方式/接口消费与生产/步骤/用例）。这些文件此时已写好在磁盘上，这段呈报只是索引
3. **门 3**:验收最终报告——逐项验收、分层测试证据、人工测试结论、评审记录、豁免清单、提交列表、遗留事项、**我替你做过的判断**

门之间的开发阶段 agent 自治:T1 开始前先做任务间接口与测试命令预检并记入 plan.md;之后按依赖拓扑序**串行**逐任务——每任务先选实现形态(L1 会话内 / L2 单任务派发 / L3 常驻 implementer,判据是剩余任务数 × 剩余上下文预算)→ 自己核对验证 → 按**评审分级**决定派 `reviewer` 还是自审 → 提交与记账同一个 commit → 勾选进度。任务边界默认不停顿,只有 Critical 问题、implementer 停手、或上下文真的挤到需要换会话时才会叫你。

**门必须真的停下**:2026-11-01 实测,只发通知不停顿,几十个工具调用会把通知淹没,agent 一路跑到门 3。

### 说不清的大需求

判据不是「活儿大」,而是**我能不能用两三句话复述出来**。复述不出来时:

```
先定终点(做到什么程度算告一段落) → 把能看清的列成单子 → 一次解一件 → 模糊处变清晰 → 回到正常流程
```

三条纪律:**只产决定,不产代码**;一次只解一件;看不清的别提前切碎。已定的事直接作为既有共识,不再重谈。

### 知识与维护

```
/dev-doc                        ← 把会话里刚聊定的术语/决策落盘
/dev-review                     ← 定期巡检,产出架构深化候选
```

## 设计取舍速览

| 决策 | 选择 | 理由 |
|---|---|---|
| 触发方式 | 命令启动,无消息注入;扩展只注册一个按需调用的只读工具(声明带一条静态 guideline 进 system prompt) | 个人使用,拒绝过程感重的自动接管;状态落盘使常驻注入不再必要。**不注入也顺带保住了 prompt cache 的前缀** |
| 入口分流 | 看清后按序判断:修 bug / 微改动 / 需求(信息完整跳过访谈,否则整轮访谈) / 大需求 / 拆包;文档只有一页纸与完整两档 | 分类发生在理解之前等于猜。「微改动」是入口结果,不是文档档位;「信息完整」只省访谈,不省 brief 与门;九节、三道门与开发纪律不随档位缩放 |
| 执行引擎 | 会话内控制 + 三档实现形态(L1 会话内 / L2 单任务派发 / L3 常驻 implementer)+ 按风险分级的评审 | 派发是为了保住 controller 上下文(唯一会撞压缩墙的资源),不是为省总 token,所以判据是剩余任务数 × 剩余预算而非任务大小。评审独立性只在动 seam/并发/数据结构/跨模块接口时不可让渡,其余走自审并标注「非独立」 |
| TDD | 默认制 + 豁免 白名单 留痕 | 亲眼看红是核心;纯配置/文案豁免防磨人 |
| 门密度 | 三道:门 1 批需求、门 2 批规格、切片与契约、门 3 验收 | 人在决策处出现,在执行处消失。门 2 曾被砍掉一次,2026-11-01 实测证明切片与契约是判断而非机械分解,已恢复 |
| 文档分层 | brief.md(冻结)/ plan.md(活)/ spec.md(活)/ 任务契约(一任务一份) | 按**批准层级**划分而非主题:谁批、批后谁能改,机械可判 |
| 契约精度 | 签名 + 骨架 + 三行注释；副作用与错误行为只在有状态/会失败时写 | 骨架表达实现脉络，不写完整算法——写到算法层，契约就成了代码的另一种写法，而它自己会过时 |
| 回退 | 文档阶段零成本;开发阶段按 commit 精确切除 | 每任务一提交使爆炸半径可计算 |

## 术语表

正文以中文为主。能说清的术语用中文；保留英文的有四类：文件名与路径（brief.md / spec.md / plan.md）、命令名、四个角色词（controller / implementer / reviewer / subagent）、diff / commit / TDD 这类通用词；另有少数有出处但中文无统一译法的词（seam、design tree）保留英文并在本表解释。测试层名用中文，E2E 是缩写例外。下表是中英对应关系，英文列供检索与上游对齐。

**本表只做中英对照,不复述定义。** 术语在 devflow 领域内的含义与边界(含易混点)见根目录 [`../CONTEXT.md`](../CONTEXT.md);某个决策为什么不是另一种做法,见 [`../docs/adr/`](../docs/adr/)。

| 用词 | English | 备注 |
|---|---|---|
| subagent | subagent | 由主控会话派发的子代理，有自己的上下文，不接触主控会话的历史 |
| seam | seam | 接口上可替换实现、可被测试观察的接合点；判据与出处见 [`../CONTEXT.md`](../CONTEXT.md) 的 seam 词条 |
| design tree | design tree | 访谈时把尚未确定的决策按分叉关系摆成的树；根是「要做什么」，每个决策分出挂在它下面的子决策。出处：mattpocock/skills 的 grilling |
| 轮次 | round | design tree 按轮次推进 |
| 本轮可问问题 | frontier | 前置条件已全部落定的决策集合，也就是此刻唯一能问的问题；每轮重算。 |
| 可开工任务集 | ready set | 所有硬依赖已完成、且自身未完成的任务集；devflow 自创词，上游无此术语 |
| brief.md | brief | 阶段 1 产出，门 1 批准后冻结 |
| plan.md | slice / plan | 阶段 3 产出，切片理由 + 任务清单 + 依赖；任务元数据只在这里，不含签名与用例 |
| spec.md | spec | 阶段 2 产出：整体实现 + 按需流程图 + 模块边界与依赖 + 模块契约 + 数据结构 + 选型 + 测试策略与覆盖标准 + Review Focus，不设篇幅上限 |
| 任务契约 | task spec | 一个任务一份:完成标准 + 涉及文件 + 实现方式 + 接口（消费 / 生产 / 落点）+ 含 Expected 与跑测条数的命令步骤 + 用例 |
| 覆盖标准 | coverage standard | 分完整档与抽样档；每行须标「主测层」「主测 seam」与「落在哪」；隐含高风险输入也须逐项映射到具体用例 |
| 模块内单测 | unit | 单模块内部逻辑、边界、错误分支；组件渲染与交互也归这层 |
| 模块间集成 | integration | 两个以上模块的接线、状态、序列化、契约 |
| E2E | end-to-end | 真实用户流程，真实浏览器或真实后端；只测接线后的用户流程 |
| 人工测试 | manual | 自动化不可行或不等价：视觉、手感、平台差异、权限、真实数据 |
| 主测 seam | primary seam | 覆盖矩阵中每条行为的主测位置：模块内行为在函数级，模块间流程在 HTTP / 模块边界 |
| 模块行为测试（旧称） | module behavior test | 已并入模块内单测 |
| 特性流程测试（旧称） | feature flow test | 已并入模块间集成 |
| 跑测条数 | executed test count | 命令实际执行的用例数；过滤 / 指定用例命令为 0 即未验证，不算通过 |
| 大需求 | unclear request | 复述不出来的需求,先定终点再一次解一件 |
| controller | controller | dev 主流程所在的会话，只做协调：填简报、派发、验证、处置、提交。上游 superpowers 的原名 |
| implementer | implementer | 承接单个开发任务的 subagent；只写实现、不提交、不改四层文档、不评审自己 |
| reviewer | reviewer | 独立上下文的评审者，不接触主控会话的历史；只依据任务契约、spec.md 相关节与差异文件裁决 |
| 自审 | self-review | 换一种读法重读自己的 diff，须标「非独立」；评审分级允许时使用 |
| 记录 | ledger | 状态记录：plan.md 的开发记录与根目录 `DECISIONS.md` 的判断记录；两者分工见 CONTEXT.md |
| 实现形态 | execution tier | L1 会话内 / L2 单任务派发 / L3 常驻 implementer |
| 豁免 | waiver | TDD 豁免,须留痕 |
| 降级 | fallback | 无 subagent 时的替代路径 |
| 防复发用例 | pinned case | 为已发现的缺陷补写、防止复发的用例；devflow 自创词 |
| 端到端切片 | tracer-bullet slice | 从入口到出口完整穿过各层、落地就能独立演示、单个会话装得下的任务切片 |
| 纵向切片 / 水平切片 | vertical slice / horizontal slice | |
| 反向验证 | mutation check | 改坏修复 → 用例转红 → 还原全绿；手工、定向的版本，只对防复发用例做一次 |
| 降思考档 | reduced reasoning tier | 复审派发时用 model 后缀指定 |

## 维护说明

- 修改技能后无需重启 pi 以外的操作;技能在会话启动时重新扫描。**改完跑一轮静态检查**:`bash devflow/tests/skill-check.sh`。
- 流程契约 = `dev/SKILL.md` + `dev/references/`(intake.md、六份模板、自查清单、implementer 派发)+ `code-review/references/`(评审派发 + 复审模板)+ `extensions/context-meter.ts`。改动需同步更新 `../analysis/16-workflow-redesign.md`。
- `dev/SKILL.md` 保持在 **20,000 字节以内**——上游实证:compaction 后每个技能只重挂前 20,000 字符,超出即永久丢失。超了就把细节搬进 `references/`,SKILL.md 只留骨架。`skill-check.sh` 会拦。
- 扩展 `extensions/context-meter.ts`:**注册一个只读工具 `context_usage`,不挂任何事件钩子、不向消息数组注入任何内容**(仅随工具声明带一条静态 guideline,收进 system prompt 的 rules 段)——单一职责是报数,不含任何策略。**不注入消息是有意的**:注入要占用消息数组末位,而 pi 把 prompt cache 的 message 级断点放在「最后一条文本内容」上,常驻读数会夺走断点、令整段历史缓存失配。数值来自 `ctx.getContextUsage()`(与 TUI footer 同源)。**零运行时依赖**——`parameters` 写字面量 + `import type`;若改成 `import { Type } from "typebox"` 取值引用,扩展会因解析不到该包而加载失败。
- 改动扩展后必须跑它的测试(本包唯一不能靠人工核对的产物):`node --experimental-strip-types devflow/extensions/context-meter.test.mjs`。
- 评审 subagent:直接用 pi-subagents 内置 `reviewer`,不做本地副本或覆盖,保持上游同步;复审 reduced reasoning tier 在派发时指定。
- implementer subagent:优先用环境提供的通用 subagent/任务工具,不做本地副本。它**不提交、不改四层文档、不评审自己、不派 subagent、发现契约缺口即停手报告**——这五条是它在流程里的边界。
- 本仓库**自身**的领域词汇表在根目录 `CONTEXT.md`,架构决策记录在 `docs/adr/`。两者都由 `/dev-doc` 维护。改动流程契约后,若术语含义或决策理由有变,同步这两处(术语就地改,ADR 只可被取代、不可被修改)。**本仓库不建 `DECISIONS.md`**:devflow 自身的判断变更就是规范演进,记在 `ROADMAP.md` 与 `../analysis/16`;判断记录服务于跑 dev 流程的被管理项目。
- **受控复述点清单**(同一规则在多处复述是刻意的——每个角色在自己的读物里都需要它;**改其一必查其余**):
  - 反向验证:`tdd/SKILL.md`(归属与做法,源头)/ `code-review/SKILL.md`(闭合条件)/ `dev/references/implementer-prompt.md`(执行纪律第 8 条 + 速查表)/ `dev/references/slice.md`(开发记录格式)/ `../analysis/16` 第七节
  - TDD 豁免:`tdd/SKILL.md`(白名单 与留痕,源头)/ `dev/references/slice.md`(预登记)/ `dev/SKILL.md`(阶段 4 步 2 与步 6)/ `../analysis/16` 第七节
  - 上下文预算与 45% 阈值(以及阶段 4 开工读数 30%):`dev/SKILL.md`「上下文预算」节与阶段 4 开头(唯一真值)/ `../analysis/16`;`extensions/context-meter.ts` 只报数、不含判据(测试有结构性断言看守)。`../docs/adr/0003` 也引用了该数值但 ADR 不可修改——阈值若变更,用新 ADR 取代而非就地改
  - 门 2 的存在与呈报形态:`dev/SKILL.md` 阶段 3 / `dev/references/self-check.md`「门 2 呈报」/ ADR-0005
  - 判断记录的格式与状态机:`dev/references/decisions-template.md`(唯一真值)/ `dev/SKILL.md`(门 1 后登记、回退协议、收尾对账)/ `dev/references/self-check.md` 8.1 / `dev-resume`(第二步读有效区)/ `domain-docs` + `dev-doc`(沉淀触发与不可改写)
  - 测试分层（模块内单测 / 模块间集成 / E2E / 人工测试）：`dev/references/tech-spec-template.md` 覆盖标准的「测试分层」表（唯一真值）/ `dev/references/task-spec-template.md` 第 6 节 / `dev/references/slice.md`（任务主测层字段）/ `dev/references/self-check.md` 第 4 条与 4.1 / 门 2 呈报 / `verification/SKILL.md`「分层证据」/ `../CONTEXT.md` 测试分层词条
  - 排版阈值(叙述段 ≤3 句、单句 ≤60 字、步骤 ≥3 走列表):`dev/references/self-check.md` 第 9 条(唯一真值)/ `brief.md`、`tech-spec`、`task-spec` 三份模板各留一行指针,不复述阈值
  - 测试层顺序与检查点（单测→集成→E2E、每轮 typecheck、任务收尾 lint）：`tdd/SKILL.md`（唯一真值）/ `dev/SKILL.md` 阶段 4 步 2-3 / `dev/references/implementer-prompt.md` 执行纪律第 10 条 / `dev/references/slice.md` 开发记录「测试层」字段
  - 实现形态 L1/L2/L3:`dev/SKILL.md` 阶段 4 步 2(唯一真值,含三档判据)/ `dev/references/implementer-prompt.md`(指名式简报与 L3 纪律)/ `dev/references/slice.md`(开发记录「形态」字段)/ `code-review/SKILL.md`(评审分级与 resume 复审)
