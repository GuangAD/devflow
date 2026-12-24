# 门间自治执行与修复环

## 1. 派发与隔离

- 用户按 devflow 启动即视为授权按风险派发 implementer 与 reviewer subagent，中途不再索要授权。
- 每次派发使用全新上下文窗口，只传精简任务提示与文件路径（`tasks/Tn.md`、`.review/<scope>/review-package-rN.md`），绝不粘贴主会话历史。
- implementer 不提交、不改批准物、不派子代理；其报告不是最终测试证据，controller 必须亲自运行 `devflow verify`。

## 2. 修复环与换脑机制

- **实现层 Critical**（错写、漏写、测试伪造、代码安全漏洞，且正确行为已在门 1/门 2 明确）与 **Important** 均在门内自动进入修复环，不打断用户。
- **第 1--2 轮**：resume 原 implementer 修复，重跑 `devflow verify`、重新 `devflow pack` 并做范围收窄复审。
- **第 3 轮（换脑升级）**：同一问题连修两轮仍未闭合时，派发全新上下文 + 更强模型的 implementer，附带旧报告破除盲区。
- **熔断上报**：3 轮后仍未闭合、或触碰方向/边界/不可逆红线时，停下向用户说明根因与选项。

## 3. 门内自主裁决（Rulings, not stalls）

对未突破门 1/门 2 边界的局部小歧义，由 controller 以门 1/门 2 为权威做出判断，运行 `devflow ruling <dir> <scope> --decision "..." --reason "..." --cost "..."` 留痕后继续推进。

## 4. 上下文与诚实口径

- 当 `context_usage` 读数 ≥ 65%（或宿主无读数且反复回翻接口/文档）时，无论宿主是否支持自动压缩，均在当前任务 `task done` 后停下交接，提示用户「开新会话发一句『继续 devflow』即可接续」。
- 任何完成声称必须对应本回合实跑命令、退出码与 `verification/` 日志；禁止用「应该可以」或重跑 flaky test 掩盖失败。
