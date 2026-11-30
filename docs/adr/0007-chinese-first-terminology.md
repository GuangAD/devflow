# 0007 - 术语以中文为主，英文只保留四类

日期:2026-11-30 | 状态:已采纳

## 背景

ADR-0004 在 2026-09-16 把技术术语一次性英文化：正文用英文、叙述用中文、自造品牌词保留中文。它的理由是正文与上游原文对齐，消除同一概念两套词汇。

实际使用后，问题出在「见名知意」：`controller`、`implementer`、`reviewer` 在中文句子里没有语义线索；`seam`、`design tree`、`frontier`、`ready set`、`pinned case`、`tracer-bullet` 需要先读定义；`brief`、`spec`、`plan` 当简称用时，读者要先记住它们等于需求文档、技术规格、切片计划。一句话里常要映射三次以上。

## 决策

正文以中文为主，能说清的术语用中文。保留英文的只有四类：

1. 文件名与路径：`brief.md`、`spec.md`、`plan.md`、`intake.md`、`tasks/T<n>.md`。
2. 命令名：`/dev`、`/dev-resume` 等。
3. 四个角色词：`controller`、`implementer`、`reviewer`、`subagent`，与上游 superpowers 和 pi-subagents 的内置名对齐。
4. 通用词：`diff`、`commit`、`TDD`、`Critical / Important / Minor`。

另有少数有出处、中文无统一译法的词保留英文并在术语表解释：`seam`、`design tree`。

技能与命令的 `description` 保持中英并存：它是路由规则，只留一种说法会让对应触发路径失效。

## 为什么不用纯英文（ADR-0004 的做法）

中英混排的映射成本高于与上游对齐的收益。项目文档的主要读者是中文母语者，上游对照是低频动作。

## 为什么不全中文

- `controller` / `implementer` / `reviewer` / `subagent` 是上游与 pi-subagents 的稳定名称，改名会让派发与内置工具对不上。
- 文件名与命令名是路径，改名会破坏引用。
- `seam` 与 `design tree` 有明确出处、中文没有统一译法，强行翻译会制造第二个不直观的词。

## 后果

好处：

- 中文句子可直接读懂，不需要先回查术语表。
- 术语表从「中英对照」变成「中文为主、英文检索键在后」，仍保留与上游对齐的入口。

代价：

- 与上游文档字面不再一一对应，读上游时需要一次映射。
- 术语调整涉及 30 多个文件、千余处替换，需靠 `skill-check.sh` 与旧词残留检查防止回流。
- `CONTEXT.md` 词条标题保留英文括注（如 `## 本轮可问问题（frontier）`），检索仍可用。

## 取代

取代 [0004](0004-terminology-anglicization.md)。0004 中「技能与命令的 description 中英并存」这一条仍有效，已写入本 ADR 的决策第 4 段。
