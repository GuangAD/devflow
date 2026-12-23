# devflow v6.0.0 外部真实任务验收场景

静态测试通过不等于工作流已在真实项目实证。改完主流程后，应在独立外部测试仓库（如小型 CLI / 库项目）执行以下 5 项实跑验收，并将结果与限制记入 `devflow/ROADMAP.md`。

## 1. 纯对话三道门零非必要打断

- **操作**：在新会话中用自然语言提出一个含 2--3 条确定性 AC 与 1 条人工 AC 的需求，全程只用对话回复门 1、门 2、门 3，不手敲任何 `devflow` CLI 命令。
- **验收**：
  - 门 1 确认后无缝进入门 2，门 2 确认后一口气跑完所有任务、最终全量/黑盒验证与双轴终审直达门 3，中途无「T1 已完成，是否继续 T2」或 60% 上下文喊停。
  - `state.json` 自动记录各阶段执行耗时与用户等待耗时；`result.md` 由 `devflow render` 自动生成。

## 2. 高风险先红后绿与代码指纹失效硬拦截

- **操作**：在某个 `risk: high` 任务中故意跳过 `--red`，或在 `devflow review --verdict pass` 后修改一行源码再提交。
- **验收**：`devflow task done` 均返回非 0 并明确报出「缺少有效红测」或「原评审已失效，必须重新复审」；补齐后方可通过。

## 3. 人工未勾选强阻断 AC 标「通过」

- **操作**：在 `manual-test.md` 中保留一条未勾选 `- [ ] **M1 ...**（关联：AC-x）`，运行 `devflow render` / `devflow gate 3 request`。
- **验收**：`result.md` 强制将 `AC-x` 标为「未验证」且明确显示「尚未全部通过」；用户勾选 `- [x]` 后 `gate 3 approve` 自动翻为「通过」并清理 `.review/`，保留 `verification/`。

## 4. 门 3 双轴并行终审与技术文档可读性

- **操作**：门 3 前并行派发 Spec 轴与 Standards 轴两个独立 reviewer subagent，并审阅生成的 `implementation.md`。
- **验收**：两轴报告分栏独立；`implementation.md` 包含 CLI 生成的「0. 机器硬事实」与 4 块高信噪比审查导读，无 200 行空表噪音。

## 5. 双宿主安装与按需直读实测

- **操作**：运行 `node devflow/bin/devflow.mjs install --targets codex,pi`，在 Codex `/hooks` 信任 `session-hook.mjs` 后分别在 Codex 与 pi 新会话中验证 `context_usage` 读数及 `~/.agents/devflow/bin/devflow.mjs --help`。
- **验收**：用户级 CLI 寻址无断链；Codex `hooks.json` 仅挂载 `SessionStart` 单钩子，日常工具调用零写盘延迟，`context_usage` 返回实时 rollout 占比。
