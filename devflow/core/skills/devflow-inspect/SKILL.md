---
managed_by: devflow
name: devflow-inspect
description: devflow 只读项目洞察（入职了解项目、盘点待办欠账、架构摩擦点巡检）。用户说「先了解这个项目」「盘点待办」「架构巡检」「/onboard」「/backlog」「/dev-review」时使用。
---

# devflow-inspect -- 只读项目洞察

**全程只读，不修改业务代码、不擅自开工。** 按用户意图自动进入对应模式：

## 模式 A：项目入职（Onboard）

按序分层阅读，读够即停（不逐文件通读代码库）：

1. **底图层**：`AGENTS.md`、`README.md`（原样抄录构建与测试命令）、`ROADMAP.md` 当前阶段、`CONTEXT.md` 术语清单（不存在的文档如实标注「无」，不卡死）。
2. **判断与历史层**：存在 `DECISIONS.md` / `docs/adr/` 时扫有效条目；扫 `docs/plans/` 最近计划与未完成项（运行 `devflow status`）。
3. **代码鸟瞰层**：顶层目录、核心入口与测试位置。

输出精炼回述：项目定位、构建/测试命令原文、当前进度与未完成计划、核心模块组织、以及诚实的「尚未搞清的点」。

## 模式 B：待办盘点（Backlog）

扫描 `devflow status` 未完成计划、`result.md` 未验证/失败项、`ROADMAP.md` 与代码 `TODO` / `FIXME`，按 **A 未验证 / B 阻塞 / C 未完成 / D 欠账 / E 项目级** 分组呈报，每条附精确文件与后果，末尾给覆盖声明（扫了什么、什么不存在）。

## 模式 C：架构巡检（Architecture Review）

优先从 `git log --oneline -80` 找高频改动热点，按深度模块原则扫描摩擦信号：跨多文件横跳（无局部性）、浅模块传达室（用删除测试验证）、无测试 seam、跨边界泄漏内部细节。产出简洁候选卡片（位置、问题、深化方案、收益与推荐强度）与首推项，不擅自动手重构。
