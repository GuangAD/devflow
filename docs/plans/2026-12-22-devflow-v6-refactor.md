# devflow v6 重构设计方案 -- 轻量 CLI 驱动的硬门禁架构

> **状态**：已落地（v6.0.0 Phase 1--4 实现与 8 套 25/25 回归测试全部通过；待外部真实项目实跑）
> **日期**：2026-12-22
> **目标版本**：v6.0.0（起点：v5.0.0）
> **适用宿主**：Codex、pi 及通用 `~/.agents/skills` 宿主
> **演进原则**：先评审定稿本方案，再分阶段实施；落地后结论回流现行根文档与 ADR，原稿归档至 `docs/archive/`。

---

## 1. 背景、现状诊断与重构目标

### 1.1 核心定位与设计哲学

devflow 的核心目标是用最少的人工注意力完成可信的软件交付。重构后的 v6.0.0 围绕三条主线重新定义边界：

1. **三道门清晰分工**
   - **门 1（需求与评判）**：产出确定的需求方案与可断言的细节评判标准（AC）。
   - **门 2（方案与蓝图）**：产出确认的解决方案 、技术架构、可测试边界、开发实现思路与代码蓝图。
   - **门 3（交付与验收）**：产出代码实现（附机器不可篡改的验收台账）、技术文档与极简待测试文档。
2. **最大化自动化验证、最小化人工确认**
   - 在开发过程中尽量通过分层自动化测试与 CLI 硬门禁将可确定部分验证无误，把人工确认压缩到机器确实无法替代的最小集合。
   - 把机械记账、状态流转、哈希冻结、耗时统计、命令取证与反作弊检查下沉到零依赖 Node CLI；让提示词与技能只承载思考、决策与工程判断。
3. **纯对话驱动、门间零打断（Human-in-Chat, CLI-under-the-Hood）**
   - 用户全程只需通过自然语言与 LLM 对话即可走完整个工作流直到结束，无需记忆或手工敲 CLI 命令；CLI 完全是 Agent 在后台自动调用的「防跑偏外骨骼」。
   - 除非命中「需用户确认的信息」或硬熔断例外，Agent 在门点之间必须连续自治执行到底，中途严禁打断用户。

### 1.2 现状审查已确认的问题清单

#### A. 立即可复现的实现缺陷

| 严重度 | 问题                              | 现有位置                                                                      | 影响                                                                                                                                                  |
| ------ | --------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 高     | 模板与检查器格式打架              | `templates/task.md:9` vs `workflow-check.mjs:95`                              | 模板写 `- **depends_on**：无`，检查器只认无加粗 `- depends_on：`，按模板写即报依赖不一致                                                              |
| 高     | 用户级安装后检查器断链            | `devflow/install.ps1` 与 `devflow-dev/SKILL.md:32`                            | 安装脚本未拷贝 `workflow-check.mjs`，安装后向上三级找不到检查器；`devflow-dev-resume` 仍残留旧「adapter 入口」指引                                    |
| 高     | `spec.md` 引用误判                | `workflow-check.mjs:389`                                                      | 使用 `planText.includes("spec.md")`，正文写「无独立 spec.md」也会误报失败                                                                             |
| 中     | 批准哈希受换行符影响              | `workflow-check.mjs:40`                                                       | 直接对原文做 SHA-256，Windows 与 Git 切换 CRLF / LF 即击穿批准哈希                                                                                    |
| 中     | 证据列解析过窄                    | `workflow-check.mjs:237`                                                      | 不支持多证据文件或 Markdown 链接写法                                                                                                                  |
| 中     | Codex 高频写盘与 Windows 并发隐患 | `devflow/codex/context-hook.mjs`、`context-usage.mjs:179`、`install.ps1`      | `PostToolUse` 无过滤挂载，每次工具调用冷启动 Node 扫 256 KB rollout 并重写两份 JSON；Windows 读时 `renameSync` 易触发 `EPERM`，`sessions/` 快照无清理 |
| 低     | 跨文档与扩展文案漂移              | `context-meter.ts:53,72`、`devflow-dev-onboard/SKILL.md`、`devflow/README.md` | 指向已改名节「上下文预算」；入职技能硬绑本仓库都不存在的 `DECISIONS.md`；README 目录树漏列 4 个技能                                                   |

#### B. 需要结构性重构的深层瓶颈

1. **文档税与提示词膨胀**：`devflow-dev` 含参考与模板约 66 KB，12 个常驻技能合计约 105 KB；标准路径一次产出 7--9 类文档，`implementation.md` 模板长达 10 大节 / 203 行，还要求 LLM 手写 ISO 8601 分钟级耗时账，挤占上下文并诱发合规表演。
2. **纸面硬规矩与机器校验错配**：实跑暴露的核心问题（TDD 倒序造红、修复未复审、人工未勾标 AC 通过）全靠多份文档反复写「严禁」，并用 `skill-check.mjs` 锁死 50 多处中文句子；检查器却未验证任务全 `done`、评审后代码是否变动、以及 `manual-test.md` 未勾项与 AC 结论的冲突。
3. **技能分裂与跨平台割裂**：删除旧 `prompts/` 后机械产出 12 个常驻技能，存在套壳传达室（`devflow-dev-resume`、`devflow-dev-doc`）和命名冲突（`devflow-dev-review` vs `devflow-code-review`）；安装脚本仍是 Windows 专用的 `install.ps1`，与其他零依赖 Node ESM 脚本割裂。

### 1.3 重构目标与明确非目标

**目标**：

1. 提供零运行时依赖、跨 Windows / macOS / Linux 的单一 Node CLI（`devflow`），接管安装、状态机、哈希、计时、打包、真跑取证、反作弊、防漂移评审与只读结果渲染。
2. 将常驻技能从 12 个（~105 KB）收拢至 **7 个高内聚技能**（目标总量 ≤ 35 KB），消除套壳、命名冲突与文案重复。
3. 重构 Codex 上下文适配器为「仅 `SessionStart` 轻注册 + MCP 按需直读 rollout」，将日常工具调用附加延迟降至 0 ms。
4. 通过门 1 可断言标准、门 2 可测试性蓝图（Seam + 深度模块）、开发期测试契约与反作弊扫描、以及门 3 双轴并行终审，最大化自动化验证覆盖率。

**明确非目标（有意不做）**：

- 不做通用项目管理平台、Web 面板或远程 Issue Tracker（GitHub / GitLab）强绑定。
- 不做 10+ 宿主插件市场打包矩阵，当前专注 Codex、pi 及通用 `~/.agents/skills` 宿主。
- 不默认多 worktree 并行开发，维持默认线性串行与简单恢复。
- 不引入任何第三方 npm 运行时依赖，全部基于 Node.js 内置模块（要求 Node ≥ 20）。
- 不为 v5 纯 `run.md` 计划做复杂双轨兼容状态机，仅提供只读旧格式识别与迁移提示。

---

## 2. 对话交互、三道门产物模型与「测试最大化」机制

### 2.1 纯对话工作流与「零非必要打断」铁律

用户从始至终只通过自然语言对话驱动整个流程，CLI 命令全部由 Agent 在后台自动执行：

```text
用户一句话提出需求
  → Agent 自查代码现状 + 后台 init
  → [仅当有关键缺口] 整轮对话澄清（附推荐默认项，用户一句即可拍板）
  → 【停顿 1：门 1 确认】呈报需求方案与评判标准 → 用户回复确认
  → Agent 后台冻结门 1，无缝直接产出方案、架构与代码蓝图（不停顿请示）
  → 【停顿 2：门 2 确认】呈报方案、架构与蓝图 → 用户回复确认
  → Agent 后台冻结门 2，无缝连续执行 T1..Tn 开发、验证、评审、修复、全量/E2E 黑盒验、双轴终审、生成三件套（全程零打断）
  → 【停顿 3：门 3 验收】呈报代码实现、技术文档与极简待测试清单 → 用户确认或对话提修改意见
  → [若需微调] Agent 对话内直接修复、复验、复审、重新渲染 → 再次确认
  → Agent 后台置 accepted 并清理临时 .review/ → 工作流结束
```

**唯一允许打断用户的白名单**（除此之外严禁停下问人）：

1. **三道预定确认点**：门 1（需求缺口澄清与方案/评判标准确认）、门 2（解决方案、架构与代码蓝图确认）、门 3（最终代码实现、技术文档与待测试清单验收）。
2. **门间硬熔断例外（仅以下 4 种）**：
   - 触碰破坏性或外部不可逆红线（删数据、改生产/密钥、`git push`、对外发布等）；
   - 新发现的事实突破了门 1 需求/AC 或门 2 架构/公共契约边界，必须由人重新拍板；
   - 同一根因经自动修复 + 第 3 轮换脑升级后仍无法自动闭合，或计划彻底断裂；
   - 主会话上下文逼近极限（≥ 85%）且宿主不支持自动压缩时，在当前已完成任务边界写清断点并提示「开新会话发一句『继续 devflow』即可接续」。

**明确禁止的 5 类「伪打断」**：

- 禁止把任何 `devflow ...` CLI 命令丢给用户手工运行（首次安装除外）。
- 禁止门 1 批准后停下问「现在可以开始写设计方案了吗」-- 确认门 1 即无缝产出并呈报门 2。
- 禁止单任务完成后停下汇报或询问「T1 已完成，是否继续 T2」-- 门 2 批准后一口气跑通到门 3。
- 禁止在主会话上下文 60% 时就机械打断用户要求换会话 -- 通过独立 subagent + `devflow pack` 文件指针保持 controller 轻量，仅逼近 ≥ 85% 且无法自动压缩时才断点交接。
- 禁止因**实现层 Critical 缺陷**（错写、漏写、测试伪造、代码安全漏洞，但正确行为已在门 1/门 2 中明确）提前打断用户 -- 直接自动进入修复 + 强制独立复审闭环直到清零；只有方向/边界冲突、红线操作或 3 轮换脑仍未闭合时才停下上报。

### 2.2 状态机总览

```mermaid
flowchart LR
    INIT["init: draft-requirements"] --> G1R["gate 1 request: awaiting-gate-1"]
    G1R -->|"用户批准 + 冻结 requirements.md"| G1A["gate 1 approve: draft-plan"]
    G1A --> G2R["gate 2 request: awaiting-gate-2"]
    G2R -->|"用户批准 + 冻结 plan / tasks / spec"| G2A["gate 2 approve: developing"]
    G2A --> LOOP["逐任务闭环: start -> verify -> pack -> review -> done"]
    LOOP -->|"还有未完成任务"| LOOP
    LOOP -->|"全部任务 done + 最终验证 + 双轴终审"| G3R["gate 3 request: awaiting-gate-3"]
    G3R -->|"用户验收 + 核对 manual-test.md"| G3A["gate 3 approve: accepted"]
```

> 任何阶段突破已批准边界（改用户行为/AC 回门 1；改架构、公共接口、数据结构、依赖或成本量级回门 2），CLI 通过检测文档 LF 归一化 SHA-256 变更强制阻断继续执行，确保回门不可绕过。

### 2.3 三道门产物职责与前后衔接

#### 门 1：确定的需求方案与细节评判标准（`requirements.md`）

- **定位**：定义「做什么、不做什么、怎样算做对、哪些风险需要提前拍板」。
- **前置「可断言性」约束**：
  - 每条验收标准 `### AC-<N> <行为名称>` 必须包含：**验证属性**（`确定性-可自动化` / `主观或外部环境-需人工`）、**前置**、**操作与输入**、**可观察预期**、**独立判定依据**（禁止从实现反推）、**失败与边界**（高风险必写）。
  - 禁止使用「交互友好」「性能良好」「合理报错」等无法断言的模糊词；凡可确定输入输出的行为，必须在门 1 钉死判定边界，避免拖到门 3 变成人工核对。
- **缺口扫描与拍板前置**：进入 `awaiting-gate-1` 前，用 `devflow-grilling` 清零影响方向、行为、验收口径或成本量级的未定项；第 5 节不含未确认提案，第 7 节只留已承接的剩余风险。

#### 门 2：确认的解决方案、技术架构、开发实现思路与代码蓝图（`plan.md` + `tasks/Tn.md` + 按需 `spec.md`）

- **定位**：在写第一行代码前把技术方案、架构缝隙、实现路径、任务切分与自动化测试策略一次拍板。
- **核心强化 -- 可测试性架构（Design for Testability）**：
  - 吸收 `codebase-design` 的 **深度模块（Deep Module）与测试缝隙（Seam）** 原则：蓝图必须明确核心逻辑如何与薄壳外部边界（UI、文件系统、时钟、网络、数据库）解耦，遵循「注入依赖、返回结果而非原地副作用、小接口深实现」。
  - **人工测试举证门槛**：任何标记为「需人工测试」的 AC，在门 2 必须写清「为何无法通过架构解耦或黑盒 E2E 自动化」；能解耦测掉的不得推给门 3 待测试文档。
- **元数据单一真源（消灭双写漂移）**：
  - 每个任务写独立契约 `tasks/Tn.md`，顶部使用统一轻量 YAML 风格 frontmatter 声明机器字段：
    ```markdown
    ---
    id: T1
    title: 解析并校验计划契约
    type: delivery
    ac: [AC-1, AC-2]
    depends_on: []
    risk: high
    seam: "parsePlan(planDir) 公共入口"
    verify_cmd: "node --test tests/plan.test.mjs"
    ---
    ```
  - `plan.md` 第 4 节不再手工复制 `depends_on` 和元数据，而是由 CLI 校验或通过 `devflow render` 自动同步任务索引表与依赖 DAG，从根源消灭「索引与任务文件不一致」和加粗正则失效问题。
- **代码蓝图精确粒度（吸收 `writing-plans`）**：
  - 蓝图只写实现者无法自行决定的内容：模块与文件边界、精确接口签名与数据结构形态（多模块共享时按需拆 `spec.md` 并纳入 `plan_hash`）、关键状态机与不变量、可测试 seam、以及每条 AC 对应的具体自动化测试用例（输入 -> 独立期望值）。
  - 不在计划里预写完整函数体（防止计划比代码还长）。

#### 开发期：自动化测试最大化 + 硬门禁闭环

1. **按风险分配实现通道**：低风险单模块局部任务可由 controller 直接实现；普通与高风险任务派发全新上下文的 implementer subagent（读取 CLI 打包的精简简报，绝不粘贴历史对话）。
2. **先测试契约、再最小实现**：
   - 高风险任务由 CLI 强制 `devflow verify <dir> Tn --red -- <cmd>`（必须非 0 退出且记录失败日志与时间戳）早于最终 `verify`（退出码 0），以机器时间戳证明「先红后绿」。
   - 所有行为改动遵守 `devflow-tdd`（含 Mock Drift 防护与「命名捕获的故障」门禁）。
3. **CLI 实跑取证与静态反作弊**：
   - implementer 的自述报告不是最终测试证据；controller 必须通过 `devflow verify` 亲自运行受影响测试并落盘日志到 `verification/`。
   - `devflow verify` 自动扫描当前 diff 新增行，若检测到新增跳过测试标记或删除既有测试断言，直接拦截或标记为需人工/评审显式豁免的告警。
4. **独立评审与防漂移锁定**：
   - 每个任务完成后，先用 `devflow pack` 生成基于 `BASE..HEAD`（含祖先校验）的独立 diff 评审包，派发全新上下文的独立 reviewer subagent。
   - 严禁 controller 在提示中预判放行（不得写「别报 X」「这是计划选的」）。
   - `devflow review` 登记裁决时锁定当前代码指纹（`HEAD` + 工作区树哈希）；后续任何修复代码都会使原通过裁决失效，强制重新 `verify` + 范围收窄复审。
   - **修复环自治与换脑机制（吸收 `fix-loop`）**：实现层 Critical（明确违背门 1/门 2、测试伪造、代码漏洞）与 Important 均自动进入修复环，不中途打断用户。第 1--2 轮修复 resume 原 implementer；同一问题第 3 轮仍未闭合时，切换新上下文窗口 + 更强模型接管并附带旧报告；3 轮后仍未闭合或触碰方向/红线才熔断上报。
   - **门内自主裁决（Rulings, not stalls）**：除 2.1 节硬熔断白名单外，门内小歧义由 controller 以门 1/门 2 为权威做出裁决并经 `devflow ruling` 写入 `state.json` 后继续推进，绝不中途停下打扰用户。
5. **门 3 前强制真实入口黑盒验证 + 双轴并行终审**：
   - 所有任务 `done` 后，controller 通过 `devflow verify <dir> final --e2e -- <cmd>` 运行全量测试、类型检查/lint、以及至少一条真实入口的端到端 / 集成测试（不 mock 内部模块边界），确保跨任务接线无断层。
   - 门 3 终审同时派发两个独立新上下文 reviewer subagent 并行执行（吸收 `skills/code-review`）：
     - **Spec 轴**：核对门 1 AC、门 2 蓝图、跨任务接线与范围外夹带（scope creep）。
     - **Standards 轴**：核对项目规范与 12 条 Fowler 代码坏味道基线（项目规范优先，跳过 linter 已覆盖项）。

#### 门 3：代码实现、技术文档与极简待测试文档

| 交付块                    | 对应文件                                    | 生产方式                                                                        | 核心内容与门禁                                                                                                                                                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. 代码实现与验收台账** | Git commits + `verification/` + `result.md` | 代码由开发提交；`result.md` 由 **`devflow render` 100% 自动生成**，LLM 不可手改 | 逐条 AC 状态（通过 / 失败 / 未验证 / 本机不可达）、实跑证据路径、退出码与条数、分层验证汇总、双轴终审记录、commit 列表、自动统计的阶段与任务耗时摘要                                                                                                                                                                                       |
| **2. 技术文档**           | `implementation.md`                         | **`devflow render` 生成硬事实骨架 + LLM 填写 4 块高信噪比说明**                 | CLI 自动填改动文件清单、增删统计、提交与证据索引；LLM 只写：(1) 先看这一条与评审导航、(2) 终态架构与核心逻辑路径（含 Mermaid 图，引用门 2 蓝图）、(3) 相对门 2 蓝图的实际偏离与关键取舍、(4) 最可能出问题的地方与自评；复杂类型卡片仅在新增核心领域模型时按需展开；末尾附「仓库长期文档回流检查」（是否需同步 `CONTEXT.md` / `docs/adr/`） |
| **3. 待测试文档**         | `manual-test.md`（按需）                    | 仅存在机器无法自动化的人工项时生成；全自动化时省略并在 `result.md` 标「不适用」 | 顶部先明示「已有 N 条确定性 AC 由自动化覆盖、无需手测」；正文只列最小人工清单，每条用 `- [ ] **M1 ...**（关联：AC-x）` 规范格式，CLI 直接解析勾选状态并与 `result.md` 的 AC 结论强绑定                                                                                                                                                     |

### 2.4 新旧计划目录对比

```text
# v5.0.0（手写 8~9 份文档 + 脆弱正则检查）        # v6.0.0（机器真源 + 精简三门交付）
docs/plans/<date>-<slug>/                           docs/plans/<date>-<slug>/
├── requirements.md                                 ├── requirements.md      # 门 1：冻结哈希
├── plan.md                                         ├── plan.md              # 门 2：冻结哈希（架构与蓝图）
├── spec.md (可选)                                   ├── spec.md (可选)        # 门 2：纳入 plan_hash
├── tasks/Tn.md                                     ├── tasks/Tn.md          # 门 2：结构化元数据单一真源
├── run.md (手写 frontmatter + 手算耗时账)           ├── state.json           # CLI 独占真源（状态/哈希/计时/证据/评审/裁决）
├── implementation.md (203 行 10 大节百科表)         ├── implementation.md    # 门 3：CLI 硬事实 + LLM 4 块审查导读
├── manual-test.md                                  ├── manual-test.md (按需) # 门 3：最小人工清单，CLI 解析勾选
├── result.md (手写，易虚标通过)                     ├── result.md            # 门 3：CLI 只读渲染，不可篡改
├── .review/Tn/                                     ├── .review/Tn/          # 临时评审包与报告，accepted 后清理
└── verification/                                   └── verification/        # CLI 实跑归档的完整命令日志
```

---

## 3. 统一零依赖 Node CLI 设计（`devflow`）

### 3.1 重构后仓库目录结构

```text
devflow/
├── bin/
│   └── devflow.mjs              # CLI 统一入口（可执行，零依赖 ESM）
├── lib/
│   ├── cli.mjs                  # 参数解析、命令分发与帮助输出
│   ├── state.mjs                # state.json 读写、原子落盘与 schema 校验
│   ├── parser.mjs               # LF 归一化哈希、AC/task frontmatter/manual-test 解析
│   ├── git.mjs                  # HEAD/BASE 祖先校验、代码指纹、diff 提取与打包
│   ├── verify.mjs               # 子进程命令实跑、日志落盘、测试数提取与静态反作弊
│   ├── gates.mjs                # 门 1 / 门 2 / 门 3 状态流转与硬门禁检查
│   ├── render.mjs               # 只读 result.md 与 implementation.md 硬事实骨架生成
│   └── installer.mjs            # 跨平台安装/校验/卸载（取代 install.ps1）
├── core/
│   ├── CAPABILITIES.md          # 宿主能力契约（精简版）
│   └── skills/                  # 7 个高内聚共享技能
│       ├── devflow/             # 主工作流（含 4 份阶段 references + 精简 templates）
│       ├── devflow-tdd/         # TDD 与高质量测试纪律
│       ├── devflow-review/      # 独立代码评审（单任务 + 门 3 双轴终审）
│       ├── devflow-grilling/    # 需求访谈原语
│       ├── devflow-debug/       # 根因调试与防复发
│       ├── devflow-inspect/     # 只读项目洞察（入职 / 待办 / 架构巡检）
│       └── devflow-docs/        # 长期知识沉淀（CONTEXT / DECISIONS / ADR）
├── adapters/
│   ├── codex/
│   │   ├── rollout-usage.mjs    # rollout 尾部 token_count 解析与双口径计算
│   │   ├── session-hook.mjs     # 极轻 SessionStart 钩子（注入 session_id + 记录映射 + 清理过期）
│   │   └── context-mcp.mjs      # MCP stdio 服务，调用 context_usage 时按需直读 rollout
│   └── pi/
│       └── context-meter.ts     # pi 只读 context_usage 扩展（修正文案漂移）
├── tests/
│   ├── cli-gates.test.mjs       # 状态机、LF 哈希、三道门硬门禁、旧格式提示
│   ├── cli-verify.test.mjs      # 命令实跑、反作弊扫描、高风险红绿顺序、修后失效
│   ├── cli-render.test.mjs      # manual-test 勾选强绑定、result.md 渲染、pack 祖先校验
│   ├── installer.test.mjs       # 跨平台安装/重装/校验/卸载冒烟（含 CLI 本体安装验证）
│   ├── codex-adapter.test.mjs   # SessionStart 映射、MCP 按需直读 rollout、过期清理
│   ├── pi-adapter.test.mjs      # pi 扩展单元测试
│   ├── skill-structure.test.mjs # 纯结构不变量检查（替代脆性中文文案匹配）
│   └── real-task-scenario.md    # 外部真实任务验收场景脚本
├── DESIGN.md
├── README.md
└── ROADMAP.md
```

### 3.2 跨平台安装与 CLI 稳定寻址

1. **废除 `devflow/install.ps1`**，统一使用：
   ```bash
   node devflow/bin/devflow.mjs install --targets codex,pi
   node devflow/bin/devflow.mjs install --verify
   node devflow/bin/devflow.mjs install --uninstall
   ```
2. **安装布局（彻底修复检查器断链）**：
   - 共享技能：`~/.agents/skills/devflow*`（7 个目录，全部带 `managed_by: devflow`）。
   - CLI 运行时：`~/.agents/devflow/`（完整拷贝 `bin/` 与 `lib/` 及 `.managed_by_devflow` 标记）。
   - Codex 适配器：`~/.codex/devflow/`（3 个 `.mjs`）+ 合并注册 `~/.codex/hooks.json` 的 **`SessionStart` 单钩子** + 注册只读 MCP `devflow-context`。
   - pi 适配器：`~/.pi/agent/extensions/devflow-context-meter.ts`。
3. **稳定寻址约定**：
   - `package.json` 声明 `"bin": { "devflow": "./devflow/bin/devflow.mjs" }`。
   - 技能文档统一写一条寻址规则：优先运行 `devflow`（已 `npm link` 时），否则本仓库开发运行 `node devflow/bin/devflow.mjs`，用户级安装后运行 `node ~/.agents/devflow/bin/devflow.mjs`（等价于从已安装技能向上两级 `../../devflow/bin/devflow.mjs`）。

### 3.3 `state.json` 核心数据模型

`state.json` 由 CLI 独占读写（临时文件 + 重命名原子写入，Windows 下对 `EPERM`/`EBUSY` 带短退避重试），核心结构如下：

```json
{
  "schemaVersion": 1,
  "slug": "2026-12-22-example",
  "phase": "developing",
  "baseline": {
    "commit": "a28dab0...",
    "createdAt": "2026-12-22T16:20:00+08:00"
  },
  "approvals": {
    "gate1": {
      "status": "approved",
      "requestedAt": "...",
      "approvedAt": "...",
      "hashes": { "requirements.md": "<sha256-lf>" }
    },
    "gate2": {
      "status": "approved",
      "requestedAt": "...",
      "approvedAt": "...",
      "planBaselineCommit": "...",
      "hashes": {
        "plan.md": "<sha256-lf>",
        "spec.md": null,
        "tasks/T1.md": "<sha256-lf>"
      }
    },
    "gate3": {
      "status": "pending",
      "requestedAt": null,
      "approvedAt": null
    }
  },
  "timing": {
    "phases": {
      "gate1": {
        "startedAt": "...",
        "endedAt": "...",
        "waitMs": 120000,
        "execMs": 300000
      },
      "gate2": {
        "startedAt": "...",
        "endedAt": "...",
        "waitMs": 90000,
        "execMs": 420000
      },
      "developing": {
        "startedAt": "...",
        "endedAt": null,
        "waitMs": 0,
        "execMs": 0
      },
      "finalVerify": {
        "startedAt": null,
        "endedAt": null,
        "waitMs": 0,
        "execMs": 0
      },
      "gate3": { "startedAt": null, "endedAt": null, "waitMs": 0, "execMs": 0 }
    }
  },
  "tasks": {
    "T1": {
      "status": "done",
      "risk": "high",
      "ac": ["AC-1"],
      "dependsOn": [],
      "baseCommit": "...",
      "finalCommit": "...",
      "timing": {
        "startedAt": "...",
        "doneAt": "...",
        "implMs": 180000,
        "verifyMs": 20000,
        "reviewMs": 60000
      },
      "redCheck": {
        "log": "verification/T1-red-....log",
        "exitCode": 1,
        "at": "...",
        "fingerprint": "..."
      },
      "lastVerify": {
        "cmd": "...",
        "log": "verification/T1-verify-....log",
        "exitCode": 0,
        "at": "...",
        "fingerprint": "...",
        "tests": { "passed": 6, "failed": 0, "skipped": 0 },
        "antiCheatWarnings": []
      },
      "reviews": [
        {
          "round": 1,
          "axis": "task",
          "reviewer": "subagent-rev-1",
          "verdict": "pass",
          "at": "...",
          "fingerprint": "...",
          "notes": ""
        }
      ]
    }
  },
  "finalVerify": {
    "unit": null,
    "e2e": null,
    "reviews": {
      "spec": null,
      "standards": null
    }
  },
  "rulings": [
    {
      "id": "R1",
      "scope": "T1",
      "at": "...",
      "decision": "...",
      "reason": "...",
      "costIfWrong": "..."
    }
  ]
}
```

### 3.4 CLI 命令面规范（11 个正交子命令）

| 命令                                                                                                                        | 职责                       | 核心硬门禁 / 行为                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devflow install [flags]`                                                                                                   | 跨平台安装、校验、卸载     | 支持 `--targets codex,pi`、`--verify`、`--uninstall`、`--force`、`--skip-codex-register`；保护非 `managed_by: devflow` 文件                                                                                                                    |
| `devflow init <slug> [--dir docs/plans]`                                                                                    | 初始化计划目录             | 生成 `requirements.md` 骨架与 `state.json`，记录 git BASE 与门 1 开始时间                                                                                                                                                                      |
| `devflow gate <1\|2\|3> request <dir>`                                                                                      | 申请过门                   | 门 1 查 AC 格式与唯一性；门 2 查任务 frontmatter、DAG 无环、AC 100% 映射、spec 引用一致性；门 3 查全部任务 `done`、最终验证含黑盒通过、双轴终审均有效且指纹匹配、`implementation.md` 非空；通过后置 `awaiting-gate-N` 并开始计用户等待         |
| `devflow gate <1\|2\|3> approve <dir>`                                                                                      | 登记用户批准               | 计算并冻结 LF 归一化 SHA-256（门 2 含 `plan.md` + 所有 `tasks/*.md` + 可选 `spec.md`）；门 3 置 `accepted` 并自动清理 `.review/`，保留 `verification/`；结束等待计时                                                                           |
| `devflow next <dir>`                                                                                                        | 计算可开工任务             | 解析 `tasks/*.md` 的 `depends_on` 与 `state.json`，输出当前 ready 集合、阻塞原因与推荐下一个任务                                                                                                                                               |
| `devflow task start <dir> <Tn>`                                                                                             | 开始任务                   | 校验 phase 为 `developing`、批准哈希未漂移、前置依赖全 `done`；记录 `baseCommit` 与开始时间                                                                                                                                                    |
| `devflow verify <dir> <Tn\|final> [--red] [--e2e] [--layer unit\|int\|e2e] -- <cmd...>`                                     | 实跑命令并采集硬证据       | CLI 直接运行命令，保存完整 stdout/stderr 至 `verification/`，记录真实退出码、耗时、代码指纹、测试条数（内置 Node test / Jest / Vitest / pytest / cargo / go 常见解析器，未知框架记 `unknown`），并执行 diff 反作弊扫描；`--red` 要求退出码非 0 |
| `devflow pack <dir> <Tn\|final>`                                                                                            | 打包隔离上下文与精确 diff  | 校验 `BASE` 是 `HEAD` 祖先且范围非空，生成 `.review/<scope>/review-package-r<N>.md`（含 commit 列表、`diff --stat`、`-U10` 完整差异与最新实跑日志指针）                                                                                        |
| `devflow review <dir> <Tn\|final> --verdict <pass\|changes> --reviewer <id> [--axis task\|spec\|standards] [--notes "..."]` | 登记独立评审裁决           | 拒绝 `--reviewer controller` 或与 implementer 同名自审；将裁决绑定至当前代码指纹，后续改代码自动失效                                                                                                                                           |
| `devflow task done <dir> <Tn>`                                                                                              | 关闭单任务                 | 硬校验：批准哈希未漂移 + 工作区已提交干净 + 最新 `verify` 退出码 0 且指纹匹配当前代码 + 无未豁免反作弊告警 + 高风险任务存在早于绿测的 `--red` 记录 + 独立 `review` 为 `pass` 且指纹匹配当前代码                                                |
| `devflow ruling <dir> <scope> --decision "..." --reason "..." --cost "..."`                                                 | 登记门内自主裁决           | 写入 `state.json` 的 `rulings` 数组，供门 3 汇总审查                                                                                                                                                                                           |
| `devflow render <dir>`                                                                                                      | 渲染只读结果与技术文档骨架 | 根据 `state.json`、`manual-test.md` 勾选状态与 `git log` 全自动重写 `result.md`（若 AC 绑定的 `- [ ]` 存在未勾选，强行标 `未验证`）；按需生成或刷新 `implementation.md` 的机器硬事实区块                                                       |
| `devflow check <dir>` / `devflow status [dir]`                                                                              | 只读校验与进度概览         | 零副作用完整校验（含旧版 v5 计划识别提示）；无路径时自动扫描 `docs/plans/` 列出未完成计划                                                                                                                                                      |

> 注：以上命令全部支持 `--json` 输出选项，方便测试与自动化消费；`ruling` 作为轻量记录入口可并入 `task ruling` 子命令，保持顶层子命令 ≤ 11 个。

### 3.5 核心硬门禁实现细节

1. **LF 归一化 SHA-256**：所有批准文档先执行 `text.replace(/\r\n/g, "\n")` 再算哈希，彻底消除 Windows / Git 换行符导致的误失效。
2. **只读代码指纹（`computeCodeFingerprint`）**：不修改 `.git/index`，以 `SHA-256(HEAD + "\n" + git diff HEAD + "\n" + sorted untracked non-ignored file hashes)` 生成唯一指纹；无论任务在提交前还是提交后评审，任何细微源码修改都会立刻让旧的 `verify` 和 `review` 失效。
3. **静态反作弊扫描（Diff Anti-Cheat）**：对 `baseCommit..HEAD`（及工作区未提交变动）的测试文件 diff 扫描新增 `+` 行与删除 `-` 行：
   - 拦截新增测试跳过标记（`.skip(`、`test.skip`、`it.skip`、`xit(`、`xdescribe(`、`#[ignore]`、`@pytest.mark.skip`、`t.Skip(`）；
   - 检测既有断言行被净删除且未新增替代断言时输出显式告警（写入 `antiCheatWarnings`，供 reviewer 核查）；
   - 检测常见测试运行器输出 `0 passed` / `0 tests` 时视为验证失败（退出码即使为 0 也拒绝通过）。
4. **人工勾选强绑定**：解析 `manual-test.md` 中所有 `- [ ]` / `- [x]` 行及其关联的 `AC-\d+` 标签。在 `render` 与 `gate 3` 时：
   - 若某 `AC-k` 存在至少一条未勾选 `- [ ]`，`result.md` 强制输出 `未验证`；
   - 若某 `AC-k` 无人工项且全部承接任务 `done` + 最终验证通过，则输出 `通过` 并自动填 `verification/` 路径。

---

## 4. 7 个高内聚技能重构方案

### 4.1 技能收拢映射表（12 -> 7，总量 ~105 KB -> ≤ 35 KB）

| v6 新技能名        | 合并 / 对应原技能                                                         | 独立触发场景                        | 核心职责边界                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devflow`          | `devflow-dev` + `devflow-dev-resume` + `devflow-verification`（精简口径） | `/dev`、`/dev-resume`、验收驱动开发 | 对话式三道门主工作流、零非必要打断连续自治、恢复入口、后台静默编排 CLI、门内自主裁决；细节渐进披露到 4 份精简 references（`gate1-requirements.md`、`gate2-plan.md`、`execution.md`、`gate3-delivery.md`） |
| `devflow-tdd`      | `devflow-tdd`（升级）                                                     | `/tdd`、测试先行开发                | 红绿循环、Seam 选点、独立期望值、四类反模式（含 **Mock Drift**）、「命名捕获的故障」门禁、防复发反向验证                                                                                                  |
| `devflow-review`   | `devflow-code-review`（更名升级）                                         | `/code-review`、独立评审            | 独立 reviewer subagent 纪律、防预判放行、实现层 Critical / Important 自动修复复审（方向/红线类才打断）、单任务评审 + 门 3 **Spec / Standards 双轴并行终审**（含 12 条 Fowler 坏味道基线）                 |
| `devflow-grilling` | `devflow-grilling`（精简）                                                | `/grilling`、需求拷问               | design tree 整轮访谈、可自定清单 vs 必须问清单、反向测试、收敛共识                                                                                                                                        |
| `devflow-debug`    | `devflow-debugging`（更名精简）                                           | `/debugging`、修 bug 排障           | 根因先行四步法：先建复现红信号 -> 定位根因 -> 单变量假设验证 -> 回归测试与三次失败架构停机                                                                                                                |
| `devflow-inspect`  | `devflow-dev-onboard` + `devflow-dev-backlog` + `devflow-dev-review`      | `/onboard`、`/backlog`、架构巡检    | 统一只读项目洞察（三模式按需披露）：入职分层认知（移除对不存在 `DECISIONS.md` 的硬卡死）、待办欠账盘点、代码库深度模块/摩擦点巡检                                                                         |
| `devflow-docs`     | `devflow-dev-doc` + `devflow-domain-docs`                                 | `/dev-doc`、术语与 ADR 沉淀         | 统一长期知识沉淀：`CONTEXT.md` 词汇表、`DECISIONS.md` 判断记录、`docs/adr/` 三关架构决策                                                                                                                  |

### 4.2 提示词反膨胀与写作铁律（借鉴 `writing-for-agents`）

1. **正向目标替代重复禁令**：CLI 已硬拦截的规则（如哈希校验、人工未勾禁过、修后必复审、耗时统计）不再在 5--7 份 Markdown 里反复写「严禁」；技能只写简洁正向流程和调用哪条 CLI 命令。
2. **禁止「环境缓存」**：不在 `SKILL.md` 里抄写 CLI 全部参数说明（需要时直接跑 `devflow --help`），不在多个文件里复制同一套概念定义。
3. **单一真源 + 体积预算**：
   - `devflow/SKILL.md` 控制在 **6 KB 以内**（原 12 KB）；
   - 其余 6 个技能每个 `SKILL.md` 控制在 **4 KB 以内**；
   - `templates/implementation.md` 从 203 行 / 8.7 KB 瘦身至 **≤ 70 行 / ≤ 2.5 KB**（去掉与 CLI 重复的清单和空表，保留 4 块高信噪比审查导读 + 按需类型卡片提示）。
4. **演进准入门槛（借鉴 `SCOPE.md`）**：后续往任何技能新增规则或向 CLI 新增硬门禁，必须附真实会话翻车案例，且确认无法通过现有命令或技能组合解决。

---

## 5. 宿主适配器重构设计（Codex 与 pi）

### 5.1 Codex 上下文适配器：从「全事件写盘」改为「按需直读」

```mermaid
flowchart LR
    subgraph OLD["现状 v5（高频写盘）"]
        H1["SessionStart / UserPromptSubmit / PostToolUse / Stop"] -->|"每次工具调用冷启动 Node"| P1["扫 256 KB rollout + 原子写 2 份 JSON"]
        P1 --> S1["state/latest.json + sessions/*.json"]
        M1["context-mcp.mjs"] -->|"读滞后快照"| S1
    end

    subgraph NEW["重构 v6（按需直读）"]
        H2["仅 SessionStart（每会话 1 次）"] -->|"注入 session_id + 写轻量路径映射"| REG["state/session-map.json（自动清理 >7 天）"]
        M2["context-mcp.mjs"] -->|"仅调用 context_usage 时触发"| REG
        M2 -->|"直接尾部读取最新 token_count"| R2["~/.codex/sessions/.../rollout.jsonl"]
    end
```

**重构收益**：

- **零工具调用开销**：彻底移除 `UserPromptSubmit`、`PostToolUse`、`Stop` 三个钩子，日常每次工具调用附加耗时从 ~50--150 ms 降至 **0 ms**。
- **零 Windows 并发冲突**：不再高频覆盖 `latest.json`，消除 `renameSync` 读时 `EPERM` 风险；`session-map.json` 仅在会话启动时写入一次并顺手清理 7 天前过期条目。
- **数据更实时**：模型在任务边界调用 `context_usage(session_id)` 时，MCP 服务直接按映射（找不到映射则按 `session_id` 兜底扫描 `~/.codex/sessions/`）从 rollout 文件尾部读取最新 `token_count`，并同时保留原始占比与 Codex 状态栏口径计算。仅当读数逼近极限（≥ 85%）且宿主无法自动压缩时才在任务边界提示断点交接，避免 60% 频繁打断用户对话流。
- **优雅降级不变**：未传 `session_id` 时按最新 mtime 的映射/rollout 兜底；无 rollout 或不可读时返回统一「读数不可用」提示，流程按三条可数信号降级。

### 5.2 pi 适配器微调

- 移动至 `devflow/adapters/pi/context-meter.ts`，保留其干净架构（只注册 `context_usage` 只读工具，零事件钩子，不破坏 prompt cache）。
- 修复 `promptGuidelines` 和错误提示中指向旧节名「上下文预算」的文案，对齐新版 `devflow` 主技能。
- 由新 Node 安装器（`devflow install --targets pi`）统一管理安装、校验与卸载。

---

## 6. 测试、验证策略与自检体系重构

### 6.1 遵循「测行为不测文本」

废除旧 `skill-check.mjs` 中对 50 多处具体中文短语的 `includes()` 文本断言，拆分为两类真正有鉴别力的测试：

1. **结构不变量测试（`skill-structure.test.mjs`）**：
   - 验证 7 个技能目录与预期清单一致；
   - 验证 frontmatter 的 `managed_by: devflow`、`name`（与目录名一致）、`description` 齐全；
   - 验证所有相对 `references/` 与 `templates/` 链接真实存在；
   - 验证所有 Markdown 代码围栏成对、无遗留旧产物文件名、单文件字节数低于预算上限；
   - 验证零外部依赖（`devflow/bin/`、`devflow/lib/`、`devflow/adapters/codex/` 仅允许 `node:` 与相对路径 import）。
2. **CLI 与适配器行为测试（`node --test`）**：
   - `cli-gates.test.mjs`：覆盖完整 7 态流转、CRLF vs LF 哈希一致性、篡改冻结文档阻断、缺失/循环依赖检测、旧版 v5 计划只读识别。
   - `cli-verify.test.mjs`：覆盖真实子进程执行与日志归档、非 0 退出拦截、`0 tests` 拦截、diff 新增 `.skip` / `#[ignore]` 反作弊拦截、高风险任务 `--red` 顺序强校验、修改源码后原 `review` 自动失效。
   - `cli-render.test.mjs`：覆盖 `manual-test.md` 未勾选 `- [ ]` 强制把关联 AC 标为 `未验证`、勾选 `- [x]` 后翻为 `通过`、`pack` 的 `BASE` 祖先校验与空范围拦截。
   - `installer.test.mjs`：跨平台临时目录冒烟 -- 安装 -> 幂等重装 -> 验证（含 CLI 本体可独立执行）-> 保护非托管技能 -> `-Force` 覆盖 -> 卸载保留已有用户 Codex hooks。
   - `codex-adapter.test.mjs` & `pi-adapter.test.mjs`：覆盖 `SessionStart` 映射与 7 天清理、MCP 按需直读跨块 rollout、`session_id` 精确隔离与降级、pi 工具读数全边界。

### 6.2 外部真实项目实跑验收清单

静态测试通过不等于工作流实证完成。重构落盘后，需在独立外部测试仓库实跑至少 1 轮完整任务，验证以下 5 项真实行为：

1. 三道门纯对话走通（用户全程仅自然语言确认门 1 / 门 2 / 门 3，不手敲任何 CLI 命令、门间零非必要打断），验证 `state.json` 自动计时与 `result.md` 只读渲染准确。
2. 故意在高风险任务跳过 `--red` 或在评审后修改代码，确认 `devflow task done` 硬拦截。
3. 故意在 `manual-test.md` 留一条未勾选 `- [ ]`，确认 `devflow render` 强制将对应 AC 标为 `未验证`。
4. 门 3 派发 Spec / Standards 双轴独立 reviewer 并行终审，检查 `implementation.md` 审查可读性。
5. 在本机 Codex 与 pi 两个真实宿主安装并验证 `context_usage` 读数与用户级 CLI 寻址无断链。

---

## 7. 分阶段实施路线图与风险控制

### 7.1 四个可独立验证的实施阶段

| 阶段                                      | 范围与核心交付                                                                                                                                                                                                                                  | 独立验收方式                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1：CLI 内核与硬门禁**             | 实现 `devflow/bin/devflow.mjs` 与 `devflow/lib/`（`state` / `parser` / `git` / `verify` / `gates` / `render` / `cli`），补齐 `cli-*.test.mjs`                                                                                                   | `node --test devflow/tests/cli-*.test.mjs` 全绿，实测反作弊、树哈希失效与人工勾选强绑定                                                  |
| **Phase 2：跨平台安装器与宿主适配器**     | 实现 `lib/installer.mjs` 取代 `install.ps1`；重构 `adapters/codex/`（按需直读）与 `adapters/pi/context-meter.ts`；补齐安装冒烟与适配器测试                                                                                                      | `installer.test.mjs`、`codex-adapter.test.mjs`、`pi-adapter.test.mjs` 全绿；本机验证 `~/.agents/devflow/` 与 Codex `SessionStart` 单钩子 |
| **Phase 3：7 技能重写与模板瘦身**         | 重写 `core/skills/` 下 7 个高内聚技能与精简模板；删除旧 5 个冗余技能、旧 `src/workflow-check.mjs` 与旧 `install.ps1`；重写 `skill-structure.test.mjs`                                                                                           | `npm run check` 全绿；验证总技能体积 ≤ 35 KB、零死链接、零文案脆性测试                                                                   |
| **Phase 4：文档同步、ADR 更新与真实实跑** | 更新根目录 `README.md`、`CONTEXT.md`、`devflow/README.md`、`devflow/DESIGN.md`、`devflow/ROADMAP.md`、`package.json`；新增 ADR 记录 v6 CLI 硬门禁、7 技能收拢与 Codex 按需直读，标记被取代的旧 ADR；更新 `real-task-scenario.md` 并执行外部实跑 | 全量 `npm run check` 通过 + 外部真实任务 5 项实跑验收记录入 `ROADMAP.md`                                                                 |

### 7.2 风险与前置保护措施

1. **现有工作区未提交改动保护**：当前仓库存在 13 个未提交修改文件（主要为 2026-12-21 对 `implementation.md` 与 `grilling` 的调整）。在正式进入 Phase 1 修改既有文件前，建议先由你决定是否把现有工作区改动做一次快照提交或新建开发分支，避免新旧变更混在一起难以回滚。
2. **文件删除与覆盖确认**：Phase 3 涉及删除 5 个废弃技能目录、旧 `install.ps1` 与旧 `workflow-check.mjs`，执行前会列出精确删除清单等待明确确认。
3. **Codex hook 首次信任提示**：重构后 `hooks.json` 从 4 个事件缩减为仅 `SessionStart` 1 个事件且脚本路径变为 `session-hook.mjs`，重新安装后用户需在 Codex `/hooks` 确认信任一次。
4. **测试框架输出差异**：`devflow verify` 的「0 条测试」检测只对内置解析器识别到的常见测试框架（Node `--test`、Jest / Vitest、pytest、cargo test、go test）强拦截，对自定义脚本保持退出码 + 日志归档校验，避免误伤小众语言项目。
5. **ADR 演进同步**：重构落地后需新增 ADR（如 `0015-cli-state-engine-and-hard-gates.md`、`0016-seven-core-skills-consolidation.md`、`0017-codex-on-demand-rollout-reader.md`），并将受影响旧 ADR 的状态按不可改写协议标注取代关系。
