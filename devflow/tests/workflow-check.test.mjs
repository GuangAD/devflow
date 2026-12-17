import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { checkWorkflow, hashPlanApproval } from "../src/workflow-check.mjs";

const CHECKER = resolve("devflow/src/workflow-check.mjs");
const REQUIREMENTS = `# 搜索历史\n\n### AC-1 保存历史\n- 前置：无\n### AC-2 重复去重\n- 前置：已有历史\n`;
const PLAN = `# 计划\n\n### T1 保存历史\n- depends_on：无\n### T2 历史去重\n- depends_on：T1\n\n| AC | 承接任务 | 主验证层 | 验证方式 |\n|---|---|---|---|\n| AC-1 | T1 | 模块内单测 | 保存并读取 |\n| AC-2 | T2 | 模块内单测 | 重复写入 |\n`;

const SPEC = `# 搜索历史 · 接口与数据契约

## 1. 适用范围

T1、T2 共同消费。

## 2. 共享数据结构

| 名称 | 字段 / 形态 | 类型与约束 | 序列化 / 兼容 |
|---|---|---|---|
| HistoryItem | keyword | string | 纯文本 |

## 3. 跨模块接口契约

### HistoryStore.add

- 签名：\`add(keyword: string): void\`
- 输入：非空关键词
- 输出：无
- 错误：存储不可用
- 副作用：写入持久化存储

## 4. 兼容与演进

- 兼容规则：仅追加字段。
- 破坏性变更：改名需回门 2。
- 回滚影响：无已存数据迁移。
`;
/** 生成符合模板结构的任务契约，供检查器测试使用。 */
function taskDoc(id, title, dependsOn) {
	return `# ${id} ${title}

## 1. 交付目标

${title}。

- 类型：交付任务
- 承接：${id === "T1" ? "AC-1" : "AC-2"}
- depends_on：${dependsOn}
- 风险：普通

## 2. 上游与全局约束

无。

## 3. 涉及文件与修改边界

- 允许修改：src/lib.rs
- 禁止扩展：本任务范围外的文件。

## 4. 接口与实现约束

无。

## 5. 验证步骤

### 命令

\`\`\`bash
cargo test
\`\`\`

### Expected

- 执行 1 条测试，1 条通过。

## 6. 完成条件

1. controller 复跑验证通过；评审闭合；提交边界清晰。
`;
}

const DEFAULT_TASKS = {
	T1: taskDoc("T1", "保存历史", "无"),
	T2: taskDoc("T2", "历史去重", "T1"),
};

const RESULT = `# 结果

| AC | 结果 | 证据 | commit |
|---|---|---|---|
| AC-1 | 通过 | verification/final.log | abc123 |
| AC-2 | 通过 | verification/final.log | abc123 |

实现说明：implementation.md

## 8. 耗时摘要

- 总有效执行：1.0 分钟；用户等待：0.0 分钟。
`;

function sha(text) {
	return createHash("sha256").update(text).digest("hex");
}

async function fixture(t, { requirements = REQUIREMENTS, plan = PLAN, spec = null, phase = "developing", implementation = true, timing = true, tasks = DEFAULT_TASKS } = {}) {
	const dir = await mkdtemp(join(tmpdir(), "devflow-check-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await mkdir(join(dir, "verification"), { recursive: true });
	await writeFile(join(dir, "requirements.md"), requirements);
	if (plan !== null) await writeFile(join(dir, "plan.md"), plan);
	if (spec !== null) await writeFile(join(dir, "spec.md"), spec);
	if (tasks !== null) {
		await mkdir(join(dir, "tasks"), { recursive: true });
		for (const [id, content] of Object.entries(tasks)) await writeFile(join(dir, "tasks", `${id}.md`), content);
	}
	await writeFile(join(dir, "verification", "final.log"), "2 tests passed\n");
	if (implementation) await writeFile(join(dir, "implementation.md"), "# 实现说明\n\n单点改动，无跨模块数据流。\n");
	const run = `---
phase: ${phase}
current_task: T1
requirements_approval: pending
requirements_hash: pending
plan_approval: pending
plan_hash: pending
last_verified_commit: none
---
${timing ? "\n## 耗时账\n\n### 阶段耗时\n\n### 任务耗时\n" : ""}`;
	await writeFile(join(dir, "run.md"), run);
	return dir;
}

async function approve(dir, { requirements = true, plan = true, phase } = {}) {
	let run = await readFile(join(dir, "run.md"), "utf8");
	if (requirements) {
		const text = await readFile(join(dir, "requirements.md"), "utf8");
		run = run.replace("requirements_approval: pending", "requirements_approval: approved")
			.replace("requirements_hash: pending", `requirements_hash: ${sha(text)}`);
	}
	if (plan) {
		const text = await readFile(join(dir, "plan.md"), "utf8");
		let specText = null;
		try {
			specText = await readFile(join(dir, "spec.md"), "utf8");
		} catch (error) {
			if (error?.code !== "ENOENT") throw error;
		}
		run = run.replace("plan_approval: pending", "plan_approval: approved")
			.replace("plan_hash: pending", `plan_hash: ${hashPlanApproval(text, specText)}`);
	}
	if (phase) run = run.replace(/phase: .+/, `phase: ${phase}`);
	await writeFile(join(dir, "run.md"), run);
}

test("有效的 developing 计划通过并返回 AC 与任务统计", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true);
	assert.deepEqual(result.errors, []);
	assert.equal(result.summary.acceptanceCriteria, 2);
	assert.equal(result.summary.tasks, 2);
});

test("awaiting-gate-1 不要求 plan 或批准", async (t) => {
	const dir = await fixture(t, { plan: null, phase: "awaiting-gate-1" });
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true);
});

test("draft-plan 在计划尚未创建时只要求需求已批准", async (t) => {
	const dir = await fixture(t, { plan: null, phase: "draft-plan" });
	let run = await readFile(join(dir, "run.md"), "utf8");
	run = run.replace("requirements_approval: pending", "requirements_approval: approved")
		.replace("requirements_hash: pending", `requirements_hash: ${sha(REQUIREMENTS)}`);
	await writeFile(join(dir, "run.md"), run);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("awaiting-gate-2 要求需求批准但不要求计划批准", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-2" });
	await approve(dir, { plan: false });
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true);
});

test("developing 在需求未批准时拒绝执行", async (t) => {
	const dir = await fixture(t);
	await approve(dir, { requirements: false });
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /requirements_approval/);
});

test("developing 在计划未批准时拒绝执行", async (t) => {
	const dir = await fixture(t);
	await approve(dir, { plan: false });
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /plan_approval/);
});

test("批准后的 requirements 改动会使哈希失效", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	await writeFile(join(dir, "requirements.md"), `${REQUIREMENTS}\n补充变化\n`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /requirements_hash/);
});

test("每条 AC 都必须映射到已定义任务", async (t) => {
	const dir = await fixture(t, { plan: PLAN.replace("| AC-2 | T2 | 模块内单测 | 重复写入 |\n", "") });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /AC-2.*未映射/);
});

test("重复 AC 编号会被拒绝", async (t) => {
	const dir = await fixture(t, { requirements: `${REQUIREMENTS}\n### AC-1 重复定义\n` });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /AC-1.*重复/);
});

test("缺失依赖与循环依赖都有明确错误", async (t) => {
	const missing = PLAN.replace("depends_on：T1", "depends_on：T9");
	const dir = await fixture(t, { plan: missing });
	await approve(dir);
	const missingResult = await checkWorkflow(dir);
	assert.match(missingResult.errors.join("\n"), /T9.*不存在/);

	const cyclic = PLAN.replace("depends_on：无", "depends_on：T2");
	await writeFile(join(dir, "plan.md"), cyclic);
	await approve(dir);
	const cyclicResult = await checkWorkflow(dir);
	assert.match(cyclicResult.errors.join("\n"), /循环/);
});

test("current_task 必须指向已定义任务", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	let run = await readFile(join(dir, "run.md"), "utf8");
	await writeFile(join(dir, "run.md"), run.replace("current_task: T1", "current_task: T9"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /current_task/);
});

test("plan 索引与 tasks 任务契约必须双向一致", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	await writeFile(join(dir, "tasks", "T3.md"), taskDoc("T3", "孤立任务", "无"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /tasks\/T3\.md 未在 plan\.md 任务索引中列出/);
});

test("门 2 前每个计划任务必须有 tasks/Tn.md 契约", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-2" });
	await approve(dir, { plan: false });
	await rm(join(dir, "tasks", "T2.md"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /T2 缺少 tasks\/T2\.md 任务契约/);
});

test("任务契约缺少必需章节或 Expected 时失败", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	const t1 = await readFile(join(dir, "tasks", "T1.md"), "utf8");
	await writeFile(
		join(dir, "tasks", "T1.md"),
		t1.replace("### Expected", "### 结果").replace("## 4. 接口与实现约束", "## 接口"),
	);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	const errors = result.errors.join("\n");
	assert.match(errors, /tasks\/T1\.md 缺少「接口与实现约束」/);
	assert.match(errors, /tasks\/T1\.md 缺少「Expected」/);
});

test("任务契约验证命令为空时失败", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	const t1 = await readFile(join(dir, "tasks", "T1.md"), "utf8");
	await writeFile(join(dir, "tasks", "T1.md"), t1.replace("cargo test", "   "));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /tasks\/T1\.md 的「命令」为空/);
});

test("plan 与任务契约 depends_on 不一致时失败", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	const t2 = await readFile(join(dir, "tasks", "T2.md"), "utf8");
	await writeFile(join(dir, "tasks", "T2.md"), t2.replace("- depends_on：T1", "- depends_on：无"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /T2 在 plan 与任务文件中的 depends_on 不一致/);
});

test("spec.md 存在且被 plan 引用时通过并纳入 plan_hash", async (t) => {
	const plan = `${PLAN}\n接口与数据契约见 spec.md。\n`;
	const dir = await fixture(t, { plan, spec: SPEC });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
	const hash = spawnSync(process.execPath, [CHECKER, "hash", dir], { encoding: "utf8" });
	assert.equal(hash.status, 0, hash.stderr);
	assert.match(hash.stdout, new RegExp(`plan_hash: ${hashPlanApproval(plan, SPEC)}`));
	assert.notEqual(hashPlanApproval(plan, SPEC), sha(plan));
});

test("plan 引用 spec.md 但文件缺失时失败", async (t) => {
	const plan = `${PLAN}\n接口与数据契约见 spec.md。\n`;
	const dir = await fixture(t, { plan });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /plan\.md 引用了 spec\.md，但缺少 spec\.md/);
});

test("spec.md 存在但 plan 未引用时失败", async (t) => {
	const dir = await fixture(t, { spec: SPEC });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /spec\.md 存在但 plan\.md 未引用它/);
});

test("spec.md 缺少必需章节时失败", async (t) => {
	const plan = `${PLAN}\n接口与数据契约见 spec.md。\n`;
	const spec = SPEC.replace("## 4. 兼容与演进", "## 4. 其他");
	const dir = await fixture(t, { plan, spec });
	await approve(dir);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /spec\.md 缺少「兼容与演进」/);
});

test("批准后修改 spec.md 会使 plan_hash 失效", async (t) => {
	const plan = `${PLAN}\n接口与数据契约见 spec.md。\n`;
	const dir = await fixture(t, { plan, spec: SPEC });
	await approve(dir);
	await writeFile(join(dir, "spec.md"), `${SPEC}\n追加契约变更。\n`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /plan_hash/);
});

test("awaiting-gate-3 接受有持久证据的逐项结果", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("通过的 AC 不允许引用缺失或临时证据", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT.replaceAll("verification/final.log", ".review/T1/tests.log"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /\.review/);
});

test("门 3 前每条 AC 都必须有唯一结果", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT.replace("| AC-2 | 通过 | verification/final.log | abc123 |\n", ""));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /AC-2.*缺少结果/);
});

test("存在未验证项时禁止声称全部通过", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `全部通过\n${RESULT.replace("| AC-2 | 通过 |", "| AC-2 | 未验证 |")}`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /全部通过/);
});

test("门 3 缺少 implementation.md 时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3", implementation: false });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /implementation\.md/);
});

test("implementation.md 为空时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3", implementation: false });
	await approve(dir);
	await writeFile(join(dir, "implementation.md"), "   \n");
	await writeFile(join(dir, "result.md"), RESULT);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /implementation\.md.*为空/);
});

test("result.md 未引用 implementation.md 时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT.replace("实现说明：implementation.md", "实现说明：无"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /必须引用 implementation\.md/);
});

test("门 3 缺少耗时账时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3", timing: false });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /耗时账/);
});

test("耗时账缺少任务耗时分节时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	let run = await readFile(join(dir, "run.md"), "utf8");
	await writeFile(join(dir, "run.md"), run.replace("### 任务耗时", "### 备注"));
	await writeFile(join(dir, "result.md"), RESULT);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /阶段耗时与任务耗时/);
});

test("result.md 缺少耗时摘要时失败", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), RESULT.replace("耗时摘要", "耗时汇总"));
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /result\.md 缺少耗时摘要/);
});

test("存在未验证项但说明任务全部完成时不应误报", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `T1~T4 全部完成。\n${RESULT.replace("| AC-2 | 通过 |", "| AC-2 | 未验证 |")}`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("如实的尚未全部通过不应被误判", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `尚未全部通过，AC-2 待验证。\n${RESULT.replace("| AC-2 | 通过 |", "| AC-2 | 未验证 |")}`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("人工测试行引用 manual-test.md 且文件存在时通过", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `${RESULT}\n## 3. 分层验证证据\n\n| 层 | 计划 | 实际 | 结果 | 证据 |\n|---|---|---|---|---|\n| 人工测试 | 2 | 0 | 未验证 | manual-test.md |\n`);
	await writeFile(join(dir, "manual-test.md"), "# 人工测试\n\n- [ ] **M1**\n");
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("人工测试未写不适用时必须引用 manual-test.md 且文件存在", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `${RESULT}\n## 3. 分层验证证据\n\n| 层 | 计划 | 实际 | 结果 | 证据 |\n|---|---|---|---|---|\n| 人工测试 | 2 | 0 | 未验证 | verification/manual-list.md |\n`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, false);
	assert.match(result.errors.join("\n"), /manual-test\.md/);
});

test("人工测试不适用时不要求 manual-test.md", async (t) => {
	const dir = await fixture(t, { phase: "awaiting-gate-3" });
	await approve(dir);
	await writeFile(join(dir, "result.md"), `${RESULT}\n## 3. 分层验证证据\n\n| 层 | 计划 | 实际 | 结果 | 证据 |\n|---|---|---|---|---|\n| 人工测试 | 不适用：无人工项 | - | 不适用 | - |\n`);
	const result = await checkWorkflow(dir);
	assert.equal(result.ok, true, result.errors.join("\n"));
});

test("CLI 对有效计划返回 0，对无效计划返回 1", async (t) => {
	const dir = await fixture(t);
	await approve(dir);
	const good = spawnSync(process.execPath, [CHECKER, dir], { encoding: "utf8" });
	assert.equal(good.status, 0, good.stderr);
	assert.match(good.stdout, /PASS/);

	let run = await readFile(join(dir, "run.md"), "utf8");
	await writeFile(join(dir, "run.md"), run.replace("plan_approval: approved", "plan_approval: pending"));
	const bad = spawnSync(process.execPath, [CHECKER, dir], { encoding: "utf8" });
	assert.equal(bad.status, 1);
	assert.match(bad.stdout, /FAIL/);
});

test("hash 子命令输出批准物实际 SHA-256", async (t) => {
	const dir = await fixture(t);
	const result = spawnSync(process.execPath, [CHECKER, "hash", dir], { encoding: "utf8" });
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, new RegExp(`requirements_hash: ${sha(REQUIREMENTS)}`));
	assert.match(result.stdout, new RegExp(`plan_hash: ${sha(PLAN)}`));
});
