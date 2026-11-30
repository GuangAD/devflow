# ADR-0008 spec 先于切片，切片归 plan

日期：2026-11-30
状态：已采纳

## 背景

devflow 的阶段编号曾为「阶段 2 切片 → 阶段 3 spec + 契约」。这来自 2026-11 四层文档改造时按批准层级排列文件的顺序，不是写作顺序的设计决定。ADR-0005 只规定四份文件按批准层级划分，未规定写作顺序。

切片在 spec 之前，切任务时还没有模块边界与 seam 作为依据，只能凭行为想象。

## 决定

1. 阶段顺序改为：`brief`（门 1）→ `spec` → 切片 `plan` → 任务契约 `tasks` → 门 2。
2. 切片属于 `plan.md`：切几刀、顺序、依赖、每任务交付与主测层写在 plan。
3. `tasks/T<n>.md` 是切片的展开，只写实施细节（接口、步骤、用例、涉及文件、完成标准），不重复 plan 的任务元数据。
4. `spec.md` 的形成方式是「从 brief 推导、到代码求证」：取输入 → 读代码 → 定整体 → 定模块与 seam → 写实现决策 → 写测试决策 → 自查。

## 理由

- 切任务要先知道模块边界与 seam 在哪，这些在 `spec.md` 里。
- 上游两家都是 spec 先、切片后：`superpowers` 是 design doc → `writing-plans`；`skills` 是 `to-spec` → `to-tickets`。
- 任务元数据写在 plan 与契约两处，必然有一遍要维护；`self-check.md` 第 2 条与第 8 条一直在补这个漏。

## 后果

- `dev/SKILL.md` 阶段 2 与阶段 3 对调。
- `slice.md` 的输入改为 `spec.md`。
- `task-spec-template.md` 删除「依赖」「测试层」头部，改「对应 plan.md 的 T<n>」。
- 门 2 仍一次批 `plan` + `spec` + `tasks`，门数不变。

## 替代方案

- 维持切片先于 spec：被否，切片时没有模块边界依据，seam 到门 2 才第一次出现。
- 把 tasks 并入 plan：被否，派出的子代理需要只读自己那份；并入后退回 superpowers 的单文件形态，子代理上下文变大。
