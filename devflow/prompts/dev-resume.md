---
description: 校验 run.md 状态并恢复 dev 主流程
argument-hint: "[特性名或计划路径,留空则列出所有未验收计划]"
---
读取「dev-resume」技能的 SKILL.md,定位并校验计划后,再读取「dev」技能,从 run.md 的 phase 对应阶段继续。不得跳过任何未批准的门。目标计划:${@:-自动扫描 docs/plans/ 下所有未 accepted 的计划}
