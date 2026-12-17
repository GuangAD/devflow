# devflow — 验收驱动的 pi 开发工作流

一个 `/dev` 命令完成：`requirements.md` 定义需求与验收标准，`plan.md` 定义技术路径、实现蓝图与任务，`run.md` 记录状态与证据，`implementation.md` 说明实际结构与取舍，`result.md` 汇总逐项验收。三道门守方向、路径、结果，门之间按风险自治开发。

v5.0.0 起默认产物为四份验收驱动物件（`requirements.md` / `plan.md` / `run.md` / `result.md`），并带显式状态机和确定性检查器。旧版（≤ v4.3.3）仍是 `brief.md + spec.md + plan.md + tasks/` 流程，两者产物不同，不要混用。

## 安装与加载

```bash
# 本地开发或测试当前工作区
pi install -l <本仓库路径>

# 安装已发布版本 v5.0.0
pi install git:github.com/GuangAD/devflow@v5.0.0

# 当前会话临时加载
pi -e <本仓库路径>
```

安装后重启 pi，输入 `/` 可看到 `dev`、`dev-resume`、`dev-onboard`、`dev-backlog`、`dev-doc`、`dev-review` 六个命令。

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
- 门 3 前生成 `implementation.md`（Mermaid 结构/数据流图，必要时序图）与 `manual-test.md`，呈报只给路径与要你判断的重点。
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
- 进度与实测：[devflow/ROADMAP.md](devflow/ROADMAP.md)
- 当前重构设计：[analysis/18-acceptance-driven-workflow.md](analysis/18-acceptance-driven-workflow.md)
- 维护边界：[devflow/DESIGN.md](devflow/DESIGN.md)
- 领域术语：[CONTEXT.md](CONTEXT.md)
- 决策记录：[docs/adr/](docs/adr/)

## 许可

MIT。
