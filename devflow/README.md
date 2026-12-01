# devflow — 个人开发工作流(pi 技能包)

由 mattpocock/skills 与 obra/superpowers 蒸馏而成的个人 AI 编码工作流。
设计定稿见 `../analysis/16-workflow-redesign.md`(2026-11-01 重设计);更早的 `analysis/03` 已被它取代。

**一句话**：一个 `/dev` 命令走天下——接到需求先看清再按序判断入口（修 bug / 微改动 / 需求 / 大需求 / 拆包）。信息完整就跳过访谈直接写 brief.md；微改动免流程文档但仍走 TDD；其余整轮访谈、方案对比后写 brief.md（门 1），写完技术规格、切完片、写完全部任务契约再停一次（门 2），然后逐任务自治开发，最后门 3 验收。三道门守方向/路径/结果,门之间 agent 自治,一切状态落盘在 git 里的文档中。

## 结构

```
skills/                    # 技能:工作流逻辑
├── dev/                   # 主入口:入口分流 + 五阶段 + 三道门 + 回退协议
│   └── references/        #   模板:brief / tech-spec / plan / task-spec / manual-test / completion-report / decisions
│                          #   规则:slice(切片)、self-check(自查)、report(三道门呈报)、execution(阶段 4 执行机制)、intake、implementer-prompt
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
3. **门 3**:验收 `completion-report.md`——逐项验收、分层测试证据、人工测试结论、评审记录、豁免清单、提交列表、遗留事项、**我替你做过的判断**；会话里只给结论、路径与三个待确认项

门之间的开发阶段 agent 自治:T1 开始前先做任务间接口与测试命令预检并记入 plan.md;之后按依赖拓扑序**串行**逐任务——每任务派发一个 implementer 并亲自核对验证 → 按**评审分级**决定派 `reviewer` 还是自审 → 提交与记账同一个 commit → 勾选进度。任务边界默认不停顿,只有 Critical 问题、implementer 停手、或上下文真的挤到需要换会话时才会叫你。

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

## 设计与维护

设计取舍、受控复述点、扩展与子代理边界见 [DESIGN.md](DESIGN.md)。
