# reviewer 复审模板

复审只回答：原发现是否解决，修复是否引入新问题。优先 resume 原 reviewer；新上下文复审时提供以下材料。

```text
## 原发现
<逐条 Critical / Important 与裁决理由>

## 修复差异
<计划目录>/.review/Tn/round-N/fix.patch

## controller 修复后验证
<命令、实际条数、退出码、完整日志路径>

## 纪律
- 不重跑全量，不重新漫审，不把 implementer 报告当测试证据。
- 只读指定 diff 与文件；命令核查交 controller。
- 每条原发现标 ADDRESSED / NOT ADDRESSED；新问题按 Critical / Important / Minor 分级。

## 输出
- 原发现逐条状态与证据
- 修复新增问题
- 裁决：全部闭合 / 仍需修复 / Critical 暂停问用户
```
