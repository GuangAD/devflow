# 门 3 -- 代码实现、技术文档与待测试文档

## 1. 真实入口黑盒验证与双轴终审

全部任务 `done` 后，按序完成两道最终自动化把关：

1. **最终验证**：运行 `devflow verify <dir> final -- <全量测试与静态检查命令>`，并运行至少一条不 mock 内部边界的真实入口黑盒验证 `devflow verify <dir> final --e2e -- <黑盒命令>`（确实不适用时用 `--e2e-na "<具体理由>"`）。
2. **双轴并行终审**：运行 `devflow pack <dir> final`，同时派发两个独立新上下文 reviewer subagent 并行执行 **Spec 轴**（AC、蓝图、接线、scope creep）与 **Standards 轴**（项目规范 + Fowler 坏味道），分别用 `devflow review <dir> final --axis spec|standards` 登记。若终审触发修复，修复后必须重跑受影响验证与复审，确保代码指纹一致。

## 2. 生成三件套交付

1. **只读验收台账（`result.md`）**：运行 `devflow render <dir>` 由 CLI 自动生成，严禁手工改写。
2. **技术文档（`implementation.md`）**：保留 CLI 生成的 `0. 机器硬事实` 区块，由你填写 4 块高信噪比说明：先看这一条与评审导航、终态架构与核心逻辑路径（按需含 Mermaid 图与核心类型）、相对门 2 蓝图的偏离与取舍、风险自评与仓库长期文档回流检查（`CONTEXT.md` / `DECISIONS.md` / `docs/adr/`）。
3. **极简待测试文档（`manual-test.md`，按需）**：全量已自动化时省略本文件；确有人工项时按 [templates/manual-test.md](templates/manual-test.md) 仅列机器测不了的最小清单，并在顶部注明已由自动化覆盖的 AC 数量。

## 3. 呈报与对话收尾

运行 `devflow gate 3 request <dir>` 后一次性呈报：代码实现与自动验收结论（`result.md`）、`implementation.md` 路径与「先看这一条」、以及 `manual-test.md` 路径与待勾项数（如有）。

用户如提出微调或反馈人工项问题，直接在对话内修复、复验、复审并重新 `devflow render`；用户确认接受后，后台运行 `devflow gate 3 approve <dir>` 清理 `.review/` 并保留 `verification/`，结束工作流。
