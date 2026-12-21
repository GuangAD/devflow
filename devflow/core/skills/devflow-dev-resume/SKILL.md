---
managed_by: devflow
name: devflow-dev-resume
description: 从显式状态恢复 devflow 开发工作流。用户说“恢复 devflow 计划”“继续 dev 工作流”“/dev-resume”或给出未验收计划路径时使用。
---

# dev-resume — 状态恢复入口

恢复不是另一套流程。定位计划、校验状态，然后读取 `dev` 技能，从 run.md 的 phase 对应阶段继续。

## 1. 定位

- 用户给路径或特性名：定位对应 `docs/plans/<...>/run.md`。
- 未给：扫描所有 run.md，列出 phase 不是 `accepted` 的计划，包含只有 requirements、任务全完成但尚未门 3 的计划。
- 只有旧版 `brief.md` / `plan.md`：标记为旧格式，先让用户确认迁移，不假装已有新批准状态。

## 2. 校验

1. 读 run.md 的 phase、批准哈希、current_task、任务记录和下一步。
2. 运行包内 `src/workflow-check.mjs <计划目录>`（位于包根 `devflow/src/`；adapter 入口指向它）。
3. 读当前阶段需要的文件：门 1 前读 requirements；门 2 前再读 plan；开发中读 plan 索引、当前任务包和相关 AC；收尾读 result 与 verification。
4. 用 `git status`、`git log` 和 diff 核对未提交残局、BASE 与任务 commit。方向不明的残局问用户，丢弃必须明确授权。

检查器报错时先修状态。批准哈希不匹配说明批准物已变：requirements 回门 1，plan 回门 2，不得直接进入开发。

## 3. 回到主流程

| phase | 回到 dev 的位置 |
|---|---|
| draft-requirements / awaiting-gate-1 | requirements 与门 1 |
| draft-plan / awaiting-gate-2 | plan 与门 2，门 2 不可跳过 |
| developing | 重算可开工任务，从当前或未完成任务继续 |
| awaiting-gate-3 | 最终验证、result 与门 3 |
| accepted | 报告已验收，不重复执行 |

用户补充新需求不是恢复的一部分，按 dev 的变更分级处理。一次性预检已有可信记录时不重做；已批准门不重复，也不因文件存在就推定已批准。
