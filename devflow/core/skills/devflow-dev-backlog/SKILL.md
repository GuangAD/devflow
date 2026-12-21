---
managed_by: devflow
name: devflow-dev-backlog
description: devflow 待办盘点。用户说“盘点 devflow 待办”“/dev-backlog”或要求汇总状态、未完成任务、未验证验收与下一步时使用。
---

# dev-backlog — 待办盘点

回答：项目现在欠着什么、谁在欠、不还会怎样。**只读**，不改文件、不清账。继续执行转 `/dev-resume`，新工作转 `/dev`。

## 来源

1. `docs/plans/*/run.md`：phase 非 accepted、current_task、blocked 和下一步。
2. 同目录 plan 与 tasks：任务状态及 depends_on 阻塞；旧版 checkbox 计划作为 legacy 单独标识。
3. `requirements.md` 第 7 节：未定项、风险、后果与承接；旧版 brief 只作历史来源。
4. run.md 任务记录：Important、Minor、豁免、偏离和留给下游的结论。
5. `result.md`：失败、未验证、本机不可达与未闭合评审。
6. `DECISIONS.md` 与 ADR：失效但仍在使用、取代关系未同步的记录。
7. `ROADMAP.md` 下一步、`docs/issues/`、代码 TODO / FIXME。

来源不存在要在覆盖声明中写明，不静默跳过。没有 docs/plans 说明尚未跑过流程，不等于没有待办。

## 准入与分类

每项必须有承接位置、具体后果，并经文件与 git 实况核实。已提交但未记 done 是记账缺口，不是未实现。

- **A 未验证**：未过门 3、失败、未验证或不可达。
- **B 阻塞**：未完成且阻塞下游。
- **C 未完成**：其余任务与计划工作。
- **D 欠账**：未定项、Minor、豁免与风险。
- **E 记账缺口**：状态、commit、证据或判断记录不一致。
- **F 项目级**：ROADMAP、issues、TODO。

## 呈报

```markdown
# 待办盘点 · <YYYY-MM-DD>

## 一句话
共 N 项：A x / B x / C x / D x / E x / F x。

## A 未验证
| 项 | 来源 | 不验证的后果 |

## B 阻塞
| 计划 | 任务 | 被阻塞的下游 |

## C 未完成
## D 欠账
## E 记账缺口
## F 项目级

## 覆盖声明
- 扫过：
- 不存在：
- 没扫与原因：
```

每个条目带文件与节或行号，数字与表格一致，不写「大概十几项」。建议不是待办；「优化代码」这类无承接项不进入清单。计划很多时优先非 accepted 和最近改动，并在覆盖声明列出筛掉范围。
