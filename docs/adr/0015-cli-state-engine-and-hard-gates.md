# 0015 - 零依赖 Node CLI 状态引擎与硬门禁

日期：2026-12-23 | 状态：已采纳（取代旧版纯 Markdown `run.md` 手工记账与 `workflow-check.mjs` 正则刮取模式）

## 背景

v5.0.0 用 `run.md` 同时承载机器状态（frontmatter、批准哈希）、手工耗时账与执行日志，再由只读脚本用正则检查 Markdown。实跑暴露出模板加粗打架、CRLF 击穿哈希、人工未勾却标 AC 通过、修后未复审与 LLM 手算耗时负担重等问题。

## 决策

引入零外部运行时依赖的 Node ESM CLI（`devflow/bin/devflow.mjs` + `devflow/lib/`），由 CLI 独占读写 `state.json` 并接管以下硬门禁：

1. LF 归一化 SHA-256 冻结批准物（`requirements.md`、`plan.md`、`tasks/*.md`、可选 `spec.md`）。
2. 自动阶段与任务计时，消除 LLM 手工记账与算术。
3. `devflow verify` 实跑命令、落盘日志至 `verification/`、扫描 diff 反作弊（新增 `.skip`/`#[ignore]`、0 条测试误过）与高风险 `--red` 先红后绿校验。
4. 只读代码指纹绑定 `verify` 与 `review`，后续任何源码改动自动令旧裁决失效，硬拦截「修后未复审」。
5. `devflow render` 全自动生成只读 `result.md`，解析 `manual-test.md` 的 `- [ ]` 勾选项并强阻断未勾选关联 AC 标「通过」。
6. `devflow install` 跨平台替代 `install.ps1`，将 CLI 本体一并安装至 `~/.agents/devflow/`，修复用户级寻址断链。

## 为什么不用继续修补正则检查器

正则刮 Markdown 无法防止 LLM 手改 `run.md` / `result.md` 伪造结论，也无法在不实际运行命令与绑定代码指纹的情况下拦截修后未复审和 0 条测试。

## 后果

- 好处：机械门禁 100% 确定性执行，用户全程只通过自然语言对话推进，CLI 退居幕后护航。
- 代价：不向后兼容 v5 纯 `run.md` 状态机（仅提供只读 legacy 识别提示）；要求本机 Node ≥ 20。
