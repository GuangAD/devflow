---
managed_by: devflow
name: devflow
description: 验收驱动的对话式开发主工作流（含状态恢复）。用户说「用 devflow 开发」「继续 devflow」「恢复计划」「/dev」「/dev-resume」或需要三道门与自动化验收时使用。
---

# devflow -- 对话驱动、CLI 护航的验收工作流

用户全程用自然语言对话推进，零依赖 CLI（`devflow`）由 Agent 后台静默调用，绝不丢给用户手敲。

## CLI 寻址

优先 `devflow`；本仓库用 `node devflow/bin/devflow.mjs`；用户级安装用 `node ~/.agents/devflow/bin/devflow.mjs`。查参数用 `--help`。

## 零非必要打断铁律

**唯一允许停下的白名单**：

1. **三道预定确认点**：门 1（需求澄清与方案/AC 确认）、门 2（有真实技术分歧时先落盘前拍板路线，再确认方案与代码蓝图）、门 3（代码实现、技术文档与待测试清单验收）。
2. **门间硬熔断例外**：破坏性/不可逆红线；新发现突破门 1/门 2 边界；同一根因 3 轮修复（含换脑）未闭合；主会话上下文 ≥ 65%。

其余**无缝连续执行到底**：门 1 批准直进门 2；门 2 批准一口气跑完所有任务、终验、双轴终审直达门 3，绝不在单任务后请示继续。

## 0. 进入与恢复

先跑 `devflow status`。恢复时跑 `devflow check <dir>`，严格按 `state.json` 的 `phase` 续跑；旧版 v5/v4 目录按提示处理。单模块、无公共接口/数据/安全/并发变动且无需人工验收的极小改动可走快速路径（简短 AC + TDD + 实跑验证）；其余走三道门。

## 1. 门 1 -- 需求与评判标准

读 [references/gate1-requirements.md](references/gate1-requirements.md)。先自查代码，后台 `devflow init <slug>`，仅对影响方向、行为、验收口径或成本量级的缺口用 `devflow-grilling` 整轮澄清。

写完 `requirements.md` 后跑 `devflow gate 1 request <dir>`，呈报目标/非目标、关键决策、AC 与剩余风险，停下等确认。确认后跑 `devflow gate 1 approve <dir>`，**无缝进门 2**。

## 2. 门 2 -- 技术方案与代码蓝图

读 [references/gate2-plan.md](references/gate2-plan.md)。先读代码：存在会改变模块边界、数据结构、公共接口、依赖/成本量级或任务切分的真实技术分歧时，落盘前用 `devflow-grilling` 整轮拍板（无分歧跳过）。

按已定路线写 `plan.md`、各 `tasks/Tn.md`（frontmatter 为唯一元数据真源，含思路与带用途注释的精简骨架）及按需 `spec.md`。跑 `devflow gate 2 request <dir>` 校验后，按 4 块呈报：已拍板方案与取舍、文件落点与端到端思路、核心骨架摘录与 Review Focus、任务切分与人工举证，等确认。

确认后跑 `devflow gate 2 approve <dir>` 并按授权提交，**无缝开工直达门 3**。若突破边界需 `devflow gate <1|2> reopen <dir>`，必须停下呈报变更并等用户再确认，严禁自批。

## 3. 门间自治 -- 逐任务闭环

读 [references/execution.md](references/execution.md)。**单工作区严格串行**：一次只推进一任务至 `task done`，严禁并行开发或评审期提前开下一任务。循环 `devflow next <dir>` 取单个任务：

1. `devflow task start <dir> <Tn>` 记基准提交。
2. 低风险 controller 直接实现；中/高风险派新上下文 implementer（[references/templates/implementer-prompt.md](references/templates/implementer-prompt.md)）。高风险先 `devflow verify <dir> <Tn> --red -- <cmd>` 留红测，再按 `devflow-tdd` 实现。
3. 提交后 controller 亲跑 `devflow verify <dir> <Tn> -- <cmd>` 取证并扫反作弊。
4. `devflow pack <dir> <Tn>` 打包 diff，派独立 reviewer 按 `devflow-review` 评审并 `devflow review` 登记；实现层 Critical/Important 门内自动修复复审。
5. `devflow task done <dir> <Tn>` 后调 `context_usage`（≥ 65% 即停下交接），否则直进下一任务。

## 4. 门 3 -- 交付与验收

读 [references/gate3-delivery.md](references/gate3-delivery.md)。全任务 `done` 后：

1. 跑 `devflow verify <dir> final -- <全量命令>` 与 `devflow verify <dir> final --e2e -- <黑盒命令>`（或 `--e2e-na "<理由>"`）。
2. 跑 `devflow pack <dir> final`，并行派 **Spec** 与 **Standards** 两轴独立 reviewer 终审并分别 `devflow review` 登记。
3. 跑 `devflow render <dir>` 生成只读 `result.md` 与 `implementation.md` 事实骨架，补齐 4 块审查导读；确有不可自动化项时写极简 `manual-test.md`。
4. 跑 `devflow gate 3 request <dir>` 呈报结论、`implementation.md` 路径与「先看这一条」及待测试项。微调在对话内修复复审重渲染；确认后后台 `devflow gate 3 approve <dir>` 清理 `.review/` 结束。
