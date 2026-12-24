import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
	approveGate,
	checkPlan,
	completeTask,
	getNextTasks,
	initPlan,
	reopenGate,
	requestGate,
	startTask,
} from "../lib/gates.mjs";
import { detectSpecReference, parseManualTest, sha256Lf } from "../lib/parser.mjs";

/** 在临时目录初始化一个带初始提交的真实 Git 仓库。 */
async function createTempRepo(t) {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-gates-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const git = (args) => {
		const res = spawnSync("git", args, { cwd: dir, encoding: "utf8", windowsHide: true });
		assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr}`);
	};
	git(["init"]);
	git(["config", "user.email", "test@devflow.local"]);
	git(["config", "user.name", "Devflow Test"]);
	await writeFile(join(dir, ".gitignore"), "**/.review/\n", "utf8");
	await writeFile(join(dir, "README.md"), "# temp repo\n", "utf8");
	git(["add", "."]);
	git(["commit", "-m", "init"]);
	return dir;
}

const VALID_REQ = `# 搜索过滤 · 需求方案

## 4. 细节评判标准（AC）

### AC-1 关键词过滤
- **验证属性**：确定性-可自动化
- **前置**：存在 3 条记录
- **操作**：输入关键词 foo
- **预期**：只返回包含 foo 的记录
- **判定依据**：手算匹配结果

### AC-2 空关键词返回全部
- **验证属性**：确定性-可自动化
- **前置**：存在 3 条记录
- **操作**：输入空字符串
- **预期**：返回全部 3 条记录
- **判定依据**：需求约定
`;

const VALID_PLAN = `# 开发计划

## 1. 技术方案
纯函数过滤模块。无独立 spec.md。

## 2. 架构与测试缝隙
导出 filterItems(items, query) 纯函数作为测试 seam。
`;

/** 构造合法的 v6 任务契约文件。 */
function makeTask({ id, title, type = "delivery", ac = ["AC-1"], dependsOn = [], risk = "low" }) {
	return `---
id: ${id}
title: ${title}
type: ${type}
ac: [${ac.join(", ")}]
depends_on: [${dependsOn.join(", ")}]
risk: ${risk}
seam: "filterItems"
verify_cmd: "node --test"
---

## 交付目标
实现 ${title}。
`;
}

test("detectSpecReference 区分否定说明与正向引用", () => {
	assert.equal(detectSpecReference("本次为单模块改动，无独立 spec.md。"), false);
	assert.equal(detectSpecReference("简单需求不需要 spec.md，直接写第 2 节。"), false);
	assert.equal(detectSpecReference("跨模块数据结构详见 [接口契约](./spec.md)。"), true);
	assert.equal(detectSpecReference("共享契约见 `spec.md` 第 3 节。"), true);
	assert.equal(detectSpecReference("本模块无额外设计稿，共享接口见 `spec.md`。"), true);
});

test("parseManualTest 同时支持同行与缩进子行声明关联 AC", () => {
	const parsed = parseManualTest(
		[
			"- [ ] **M1 同行写法**（关联：AC-1）",
			"- [ ] **M2 缩进子行写法**",
			"  - **关联**：AC-2, AC-3",
			"  - **步骤**：打开页面检查",
			"- [x] **M3 已勾项**（关联：AC-4）",
		].join("\n"),
	);
	assert.deepEqual(parsed.uncheckedByAc.get("AC-1"), ["M1"]);
	assert.deepEqual(parsed.uncheckedByAc.get("AC-2"), ["M2"]);
	assert.deepEqual(parsed.uncheckedByAc.get("AC-3"), ["M2"]);
	assert.deepEqual(parsed.checkedByAc.get("AC-4"), ["M3"]);
});

test("CRLF 与 LF 换行转换不击穿门 1 批准哈希，实质内容改动则立即失效", async (t) => {
	const repo = await createTempRepo(t);
	const { planDir } = await initPlan({ slug: "search", cwd: repo });
	await writeFile(join(planDir, "requirements.md"), VALID_REQ, "utf8");

	const req1 = await requestGate(planDir, 1, { cwd: repo });
	assert.equal(req1.ok, true, req1.errors.join("; "));
	const app1 = await approveGate(planDir, 1, { cwd: repo });
	assert.equal(app1.phase, "draft-plan");

	// 将 LF 全部替换为 Windows CRLF，哈希必须保持一致
	const crlfReq = VALID_REQ.replace(/\n/g, "\r\n");
	assert.equal(sha256Lf(VALID_REQ), sha256Lf(crlfReq));
	await writeFile(join(planDir, "requirements.md"), crlfReq, "utf8");
	const checkAfterCrlf = await checkPlan(planDir, { cwd: repo });
	assert.equal(checkAfterCrlf.ok, true, checkAfterCrlf.errors.join("; "));

	// 实质篡改需求正文，必须触发哈希失效拦截
	await writeFile(join(planDir, "requirements.md"), `${VALID_REQ}\n额外夹带需求\n`, "utf8");
	const checkAfterTamper = await checkPlan(planDir, { cwd: repo });
	assert.equal(checkAfterTamper.ok, false);
	assert.match(checkAfterTamper.errors.join("\n"), /批准已失效/);
});

test("门 2 校验任务 DAG 循环、未映射 AC 与 next 动态计算", async (t) => {
	const repo = await createTempRepo(t);
	const { planDir } = await initPlan({ slug: "dag-check", cwd: repo });
	await writeFile(join(planDir, "requirements.md"), VALID_REQ, "utf8");
	await requestGate(planDir, 1, { cwd: repo });
	await approveGate(planDir, 1, { cwd: repo });

	await writeFile(join(planDir, "plan.md"), VALID_PLAN, "utf8");
	// 制造 T1 <-> T2 循环依赖且漏掉 AC-2
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "A", ac: ["AC-1"], dependsOn: ["T2"] }), "utf8");
	await writeFile(join(planDir, "tasks", "T2.md"), makeTask({ id: "T2", title: "B", ac: ["AC-1"], dependsOn: ["T1"] }), "utf8");

	const badGate2 = await requestGate(planDir, 2, { cwd: repo });
	assert.equal(badGate2.ok, false);
	assert.match(badGate2.errors.join("\n"), /存在循环/);
	assert.match(badGate2.errors.join("\n"), /AC-2 未被任何任务承接/);

	// 修正为合法 DAG：T1 -> T2
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "过滤核心", ac: ["AC-1"], dependsOn: [] }), "utf8");
	await writeFile(join(planDir, "tasks", "T2.md"), makeTask({ id: "T2", title: "空查询处理", ac: ["AC-2"], dependsOn: ["T1"] }), "utf8");

	const okGate2 = await requestGate(planDir, 2, { cwd: repo });
	assert.equal(okGate2.ok, true, okGate2.errors.join("; "));
	const app2 = await approveGate(planDir, 2, { cwd: repo });
	assert.equal(app2.phase, "developing");

	const next = await getNextTasks(planDir);
	assert.deepEqual(next.ready, ["T1"]);
	assert.equal(next.blocked.length, 1);
	assert.equal(next.blocked[0].id, "T2");

	// 尝试跳过前置依赖启动 T2 或未 start 直接 task done 都必须拦截
	await assert.rejects(() => startTask(planDir, "T2", { cwd: repo }), /前置依赖尚未完成/);
	const prematureDone = await completeTask(planDir, "T2", { cwd: repo });
	assert.equal(prematureDone.ok, false);
	assert.match(prematureDone.errors.join("\n"), /尚未开始/);
	assert.match(prematureDone.errors.join("\n"), /前置依赖尚未完成/);

	const started = await startTask(planDir, "T1", { cwd: repo });
	assert.equal(started.task.status, "in_progress");
});

test("旧版 v5 计划目录只读识别为 legacy 而不崩溃", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-legacy-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "run.md"), "---\nphase: developing\n---\n", "utf8");

	const res = await checkPlan(dir);
	assert.equal(res.ok, false);
	assert.equal(res.legacy, true);
	assert.match(res.errors[0], /旧版 v5/);
});

test("门 2 批准窗口复检、偷增任务拦截与 gate 1/2 reopen 回门同步任务集合", async (t) => {
	const repo = await createTempRepo(t);
	const { planDir } = await initPlan({ slug: "reopen-flow", cwd: repo });
	await writeFile(join(planDir, "requirements.md"), VALID_REQ, "utf8");
	await requestGate(planDir, 1, { cwd: repo });
	await approveGate(planDir, 1, { cwd: repo });

	await writeFile(join(planDir, "plan.md"), VALID_PLAN, "utf8");
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "过滤核心", ac: ["AC-1"], dependsOn: [] }), "utf8");
	await writeFile(join(planDir, "tasks", "T2.md"), makeTask({ id: "T2", title: "空查询处理", ac: ["AC-2"], dependsOn: ["T1"] }), "utf8");
	assert.equal((await requestGate(planDir, 2, { cwd: repo })).ok, true);

	// 1. 窗口期篡改：在 request 与 approve 之间制造循环依赖 -> approveGate(2) 必须复检拦截
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "坏循环", ac: ["AC-1"], dependsOn: ["T2"] }), "utf8");
	await assert.rejects(() => approveGate(planDir, 2, { cwd: repo }), /门 2 批准复检失败.*存在循环/);

	// 恢复合法后正常批准进入 developing，记录首次 planBaselineCommit
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "过滤核心", ac: ["AC-1"], dependsOn: [] }), "utf8");
	const app2 = await approveGate(planDir, 2, { cwd: repo });
	assert.equal(app2.phase, "developing");
	const firstBaseline = app2.state.approvals.gate2.planBaselineCommit;
	assert.ok(firstBaseline);

	// 推进一个新 commit 模拟 T1 已有提交
	await writeFile(join(repo, "work.txt"), "step1\n", "utf8");
	spawnSync("git", ["add", "work.txt"], { cwd: repo, windowsHide: true });
	spawnSync("git", ["commit", "-m", "feat: t1 work"], { cwd: repo, windowsHide: true });

	// 2. 批准后偷塞未冻结的 T3.md -> checkFrozenHashes 必须拦截
	await writeFile(join(planDir, "tasks", "T3.md"), makeTask({ id: "T3", title: "夹带任务", type: "support", ac: [], dependsOn: [] }), "utf8");
	const checkAddedTask = await checkPlan(planDir, { cwd: repo });
	assert.equal(checkAddedTask.ok, false);
	assert.match(checkAddedTask.errors.join("\n"), /新增了 tasks\/T3\.md/);
	await rm(join(planDir, "tasks", "T3.md"));

	// 3. 正式回门 2：修改 T1 元数据并删除 T2 -> 重批后移除 T2、更新 T1，planBaselineCommit 保持首次基线，且不重叠计入 developing 耗时
	const gate2ExecBeforeReopen = app2.state.timing.phases.gate2.execMs;
	await new Promise((r) => setTimeout(r, 1100));
	const reopened2 = await reopenGate(planDir, 2, { reason: "合并 T2 进 T1" });
	assert.equal(reopened2.phase, "draft-plan");
	await rm(join(planDir, "tasks", "T2.md"));
	await writeFile(
		join(planDir, "tasks", "T1.md"),
		makeTask({ id: "T1", title: "合并过滤与空查询", ac: ["AC-1", "AC-2"], dependsOn: [], risk: "high" }),
		"utf8",
	);
	assert.equal((await requestGate(planDir, 2, { cwd: repo })).ok, true);
	const reApproved2 = await approveGate(planDir, 2, { cwd: repo });
	assert.equal(reApproved2.phase, "developing");
	assert.equal(reApproved2.state.approvals.gate2.planBaselineCommit, firstBaseline);
	// developing 期间等待的 1.1s 计入 developing，不得被重复算进 gate2.execMs
	assert.ok(reApproved2.state.timing.phases.developing.execMs >= 1000);
	assert.ok(
		reApproved2.state.timing.phases.gate2.execMs - gate2ExecBeforeReopen < 1000,
		"reopen 重批门 2 不得把 developing 时段重叠计入 gate2.execMs",
	);
	assert.deepEqual(Object.keys(reApproved2.state.tasks), ["T1"]);
	assert.equal(reApproved2.state.tasks.T1.risk, "high");
	assert.deepEqual(reApproved2.state.tasks.T1.ac, ["AC-1", "AC-2"]);

	// 4. 正式回门 1：回退到 draft-requirements；重批门 1 & 门 2 时即便 T1.md 未改字也必须重置为 pending（并保留首次基线）
	await startTask(planDir, "T1", { cwd: repo });
	const reopened1 = await reopenGate(planDir, 1, { reason: "新增 AC 需求变更" });
	assert.equal(reopened1.phase, "draft-requirements");
	await assert.rejects(() => reopenGate(planDir, 1), /无需回退门 1/);

	assert.equal((await requestGate(planDir, 1, { cwd: repo })).ok, true);
	await approveGate(planDir, 1, { cwd: repo });
	assert.equal((await requestGate(planDir, 2, { cwd: repo })).ok, true);
	const afterReopen1Gate2 = await approveGate(planDir, 2, { cwd: repo });
	assert.equal(afterReopen1Gate2.state.tasks.T1.status, "pending");
	assert.equal(afterReopen1Gate2.state.approvals.gate2.planBaselineCommit, firstBaseline);
});

test("单工作区串行硬门禁：已有进行中任务时拒绝并行 startTask，允许同任务幂等重入", async (t) => {
	const repo = await createTempRepo(t);
	const { planDir } = await initPlan({ slug: "serial-only", cwd: repo });
	await writeFile(join(planDir, "requirements.md"), VALID_REQ, "utf8");
	await requestGate(planDir, 1, { cwd: repo });
	await approveGate(planDir, 1, { cwd: repo });

	// T1 与 T2 互不依赖、同时处于 ready 集合
	await writeFile(join(planDir, "plan.md"), VALID_PLAN, "utf8");
	await writeFile(join(planDir, "tasks", "T1.md"), makeTask({ id: "T1", title: "过滤核心", ac: ["AC-1"], dependsOn: [] }), "utf8");
	await writeFile(join(planDir, "tasks", "T2.md"), makeTask({ id: "T2", title: "空查询处理", ac: ["AC-2"], dependsOn: [] }), "utf8");
	assert.equal((await requestGate(planDir, 2, { cwd: repo })).ok, true);
	await approveGate(planDir, 2, { cwd: repo });

	const nextBefore = await getNextTasks(planDir);
	assert.deepEqual(nextBefore.ready, ["T1", "T2"]);

	// 启动 T1 后，对 T1 幂等重入允许，但尝试并发启动 T2 必须被硬拦截
	await startTask(planDir, "T1", { cwd: repo });
	const reenter = await startTask(planDir, "T1", { cwd: repo });
	assert.equal(reenter.task.status, "in_progress");
	await assert.rejects(() => startTask(planDir, "T2", { cwd: repo }), /单工作区串行限制.*T1/);
});
