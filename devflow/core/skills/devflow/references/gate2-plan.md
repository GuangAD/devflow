# 门 2 -- 解决方案、技术架构与代码蓝图

## 1. 可测试性架构（Design for Testability）

动手前先定「深度模块 + 测试缝隙（Seam）」：把核心业务逻辑、状态机与协议解析从 UI、文件系统、时钟、网络等外部副作用中解耦，遵循三条原则：

1. **注入依赖**，而非在函数内部硬编码创建外部客户端。
2. **返回结果**，而非原地修改全局或外部状态。
3. **小接口深实现**，让调用方与测试穿过同一个干净 seam。

**人工测试举证门槛**：任何想进入门 3 `manual-test.md` 的项，必须在门 2 说明为何无法通过架构解耦或黑盒 E2E 自动化。能解耦测掉的绝不推给人工。

## 2. 计划与契约组织

- `plan.md`（模板 [templates/plan.md](templates/plan.md)）：写技术路线、模块与数据流蓝图（Mermaid 图）、测试缝隙与关键不变量、取舍与回滚、以及自动化验收策略。
- `tasks/Tn.md`（模板 [templates/task.md](templates/task.md)）：每个任务一份独立契约，顶部 frontmatter（`id`、`title`、`type`、`ac`、`depends_on`、`risk`、`seam`、`verify_cmd`）是唯一元数据真源。正文写清允许修改范围、精确接口签名/数据形状与具体测试用例（输入 -> 独立期望值），不预写完整函数体。
- `spec.md`（模板 [templates/spec.md](templates/spec.md)，按需）：仅当同一数据结构或跨模块接口被多个任务共同消费时创建，并在 `plan.md` 中用 Markdown 链接正向引用；无需时写「无独立 spec.md」。

## 3. 风险分级

- **low**：单模块局部行为，无公共接口、数据、安全、并发影响 -> controller 直接实现 + 独立 reviewer 评审。
- **medium**：一般跨函数/模块改动 -> 新上下文 implementer + 独立 reviewer。
- **high**：公共契约、数据结构、迁移、权限、安全、并发、状态机或难回滚 -> 新上下文 implementer + CLI 强制 `--red` 先红后绿 + 独立 reviewer。
