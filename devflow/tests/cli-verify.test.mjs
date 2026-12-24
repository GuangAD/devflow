import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { parseArgs } from "../lib/cli.mjs";
import {
	approveGate,
	completeTask,
	initPlan,
	recordReview,
	requestGate,
	startTask,
} from "../lib/gates.mjs";
import { computeCodeFingerprint } from "../lib/git.mjs";
import { formatCommandString, parseTestCounts, runVerification, scanDiffAntiCheat } from "../lib/verify.mjs";

/** 创建带可运行 Node 测试的临时 Git 仓库。 */
async function createTestableRepo(t) {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-verify-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const git = (args) => {
		const res = spawnSync("git", args, { cwd: dir, encoding: "utf8", windowsHide: true });
		assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr}`);
	};
	git(["init"]);
	git(["config", "user.email", "test@devflow.local"]);
	git(["config", "user.name", "Devflow Test"]);
	await writeFile(join(dir, ".gitignore"), "**/.review/\n", "utf8");
	await writeFile(join(dir, "app.mjs"), "export function add(a, b) { return 0; }\n", "utf8");
	await writeFile(
		join(dir, "app.test.mjs"),
		`import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "./app.mjs";\ntest("add works", () => { assert.equal(add(1, 2), 3); });\n`,
		"utf8",
	);
	git(["add", "."]);
	git(["commit", "-m", "init"]);
	return { dir, git };
}

/** 将计划推进到 developing 并启动高风险任务 T1。 */
async function setupHighRiskTask(repoDir, git) {
	const { planDir } = await initPlan({ slug: "high-risk", cwd: repoDir });
	await writeFile(
		join(planDir, "requirements.md"),
		`# 加法\n\n### AC-1 正确求和\n- **验证属性**：确定性-可自动化\n- **预期**：add(1, 2) === 3\n`,
		"utf8",
	);
	await requestGate(planDir, 1, { cwd: repoDir });
	await approveGate(planDir, 1, { cwd: repoDir });
	await writeFile(join(planDir, "plan.md"), "# 计划\n\n无独立 spec.md。\n", "utf8");
	await writeFile(
		join(planDir, "tasks", "T1.md"),
		`---\nid: T1\ntitle: 实现加法\ntype: delivery\nac: [AC-1]\ndepends_on: []\nrisk: high\nseam: "add(a, b)"\nverify_cmd: "node --test app.test.mjs"\n---\n\n实现 add。\n`,
		"utf8",
	);
	await requestGate(planDir, 2, { cwd: repoDir });
	await approveGate(planDir, 2, { cwd: repoDir });
	git(["add", "docs"]);
	git(["commit", "-m", "plan approved"]);
	await startTask(planDir, "T1", { cwd: repoDir });
	return planDir;
}

test("parseTestCounts 解析多种主流测试运行器输出", () => {
	assert.deepEqual(
		parseTestCounts("ℹ tests 4\nℹ pass 3\nℹ fail 1\nℹ skipped 0\n"),
		{ runner: "node-test", passed: 3, failed: 1, skipped: 0, total: 4 },
	);
	assert.deepEqual(
		parseTestCounts("test result: ok. 5 passed; 0 failed; 1 ignored; 0 measured;"),
		{ runner: "cargo-test", passed: 5, failed: 0, skipped: 1, total: 6 },
	);
	assert.deepEqual(
		parseTestCounts("collected 0 items"),
		{ runner: "pytest", passed: 0, failed: 0, skipped: 0, total: 0 },
	);
	assert.deepEqual(
		parseTestCounts("      Tests  1 failed | 2 skipped | 5 passed (8)"),
		{ runner: "jest-vitest", passed: 5, failed: 1, skipped: 2, total: 8 },
	);
	assert.deepEqual(
		parseTestCounts("      Tests  0 passed (0)"),
		{ runner: "jest-vitest", passed: 0, failed: 0, skipped: 0, total: 0 },
	);
	// 真实 Vitest 带 ANSI 颜色转义码输出必须剥离后再解析，防止退化为 unknown
	assert.deepEqual(
		parseTestCounts("\u001b[2m      Tests  \u001b[22m  \u001b[1m\u001b[32m125 passed\u001b[39m\u001b[22m\u001b[90m (125)\u001b[39m"),
		{ runner: "jest-vitest", passed: 125, failed: 0, skipped: 0, total: 125 },
	);
	assert.deepEqual(
		parseTestCounts("\u001b[2m      Tests  \u001b[22m  \u001b[1m\u001b[32m0 passed\u001b[39m\u001b[22m\u001b[90m (0)\u001b[39m"),
		{ runner: "jest-vitest", passed: 0, failed: 0, skipped: 0, total: 0 },
	);
});

test("scanDiffAntiCheat 拦截测试文件新增 skip 并忽略文档/普通源码误报", () => {
	const diff = [
		"diff --git a/README.md b/README.md",
		"--- a/README.md",
		"+++ b/README.md",
		"@@ -1,1 +1,2 @@",
		"+禁止在测试中使用 test.skip() 或 #[ignore]。",
		"diff --git a/src/scanner.mjs b/src/scanner.mjs",
		"--- a/src/scanner.mjs",
		"+++ b/src/scanner.mjs",
		"@@ -1,1 +1,2 @@",
		"+const rule = /test.skip\\(/;",
		"diff --git a/app.test.mjs b/app.test.mjs",
		"--- a/app.test.mjs",
		"+++ b/app.test.mjs",
		"@@ -1,4 +1,4 @@",
		"-assert.equal(add(1, 2), 3);",
		"-assert.equal(add(2, 2), 4);",
		"+test.skip('broken', () => {});",
		"diff --git a/test_auth.py b/test_auth.py",
		"--- a/test_auth.py",
		"+++ b/test_auth.py",
		"@@ -1,2 +1,3 @@",
		"+@pytest.mark.skip(reason='later')",
	].join("\n");
	const res = scanDiffAntiCheat(diff);
	assert.equal(res.errors.length, 2);
	assert.match(res.errors[0], /app\.test\.mjs.*\.skip/);
	assert.match(res.errors[1], /test_auth\.py.*pytest skip/);
	assert.equal(res.warnings.length, 1);
	assert.match(res.warnings[0], /净删减既有断言/);
});

test("parseArgs 支持 -- 开头取值并拦截未知选项和缺值选项", () => {
	const parsed = parseArgs([
		"review",
		"docs/plans/demo",
		"T1",
		"--verdict",
		"pass",
		"--reviewer",
		"rev-1",
		"--notes",
		"--strict 边界已覆盖",
	]);
	assert.equal(parsed.flags.notes, "--strict 边界已覆盖");
	assert.throws(() => parseArgs(["gate", "1", "request", "docs/plans/demo", "--alow-unverified"]), /未知参数/);
	assert.throws(() => parseArgs(["review", "docs/plans/demo", "T1", "--reviewer"]), /缺少取值/);
});

test("formatCommandString 透传单字符串复合命令而不套外层双引号", () => {
	assert.equal(formatCommandString(["npm test && npm run typecheck"]), "npm test && npm run typecheck");
	assert.equal(formatCommandString(["node", "--test", "my file.test.mjs"]), 'node --test "my file.test.mjs"');
});

test("computeCodeFingerprint 感知未跟踪新目录内部文件及中文路径变动", async (t) => {
	const { dir } = await createTestableRepo(t);
	const baseFp = (await computeCodeFingerprint(dir)).fingerprint;

	await mkdir(join(dir, "newdir"), { recursive: true });
	await writeFile(join(dir, "newdir", "中文模块.mjs"), "export const v = 1;\n", "utf8");
	const fp1 = (await computeCodeFingerprint(dir)).fingerprint;
	assert.notEqual(fp1, baseFp);

	// 仅修改未跟踪目录内文件内容，指纹必须随之变化（避免 -uall 缺失导致的 EISDIR 隐身）
	await writeFile(join(dir, "newdir", "中文模块.mjs"), "export const v = 2;\n", "utf8");
	const fp2 = (await computeCodeFingerprint(dir)).fingerprint;
	assert.notEqual(fp2, fp1);
});

test("computeCodeFingerprint 提交计划簿记文档不击穿代码指纹，提交源码立即变化", async (t) => {
	const { dir, git } = await createTestableRepo(t);
	const planDir = await setupHighRiskTask(dir, git);

	const beforeBookkeeping = (await computeCodeFingerprint(dir, planDir)).fingerprint;

	// 修改并真正 commit 计划目录内的运行态簿记/渲染文档（HEAD 提交号会变，但代码树未变）
	await writeFile(join(planDir, "implementation.md"), "# 技术实现文档\n", "utf8");
	await writeFile(join(planDir, "result.md"), "# 验收结果\n", "utf8");
	git(["add", "docs"]);
	git(["commit", "-m", "docs: bookkeeping only"]);

	const afterBookkeeping = (await computeCodeFingerprint(dir, planDir)).fingerprint;
	assert.equal(afterBookkeeping, beforeBookkeeping);

	// 哪怕只改一行源码并 commit，指纹必须立刻变化
	await writeFile(join(dir, "app.mjs"), "export function add(a, b) { return a + b; }\n", "utf8");
	git(["add", "app.mjs"]);
	git(["commit", "-m", "feat: real code change"]);
	const afterCodeChange = (await computeCodeFingerprint(dir, planDir)).fingerprint;
	assert.notEqual(afterCodeChange, beforeBookkeeping);
});

test("高风险先红后绿、独立评审防自审、以及评审后改代码触发指纹失效硬拦截", async (t) => {
	const { dir, git } = await createTestableRepo(t);
	const planDir = await setupHighRiskTask(dir, git);

	// 1. 先跑红测：此时 add 返回 0，测试失败（exitCode !== 0），红测记录有效
	const redRes = await runVerification({
		planDir,
		scope: "T1",
		command: ["node", "--test", "app.test.mjs"],
		red: true,
		cwd: dir,
	});
	assert.equal(redRes.ok, true, redRes.errors.join("; "));
	assert.notEqual(redRes.record.exitCode, 0);
	const redLog = await readFile(join(planDir, redRes.record.log), "utf8");
	assert.match(redLog, /exitCode:/);

	// 2. 修复实现并提交，运行绿测
	await writeFile(join(dir, "app.mjs"), "export function add(a, b) { return a + b; }\n", "utf8");
	git(["add", "app.mjs"]);
	git(["commit", "-m", "feat: implement add"]);

	// 等待极短时间确保绿测时间戳晚于红测（ISO 秒级精度）
	await new Promise((r) => setTimeout(r, 1100));

	const greenRes = await runVerification({
		planDir,
		scope: "T1",
		command: ["node", "--test", "app.test.mjs"],
		cwd: dir,
	});
	assert.equal(greenRes.ok, true, greenRes.errors.join("; "));
	assert.equal(greenRes.record.tests.passed, 1);

	// 3. 禁止自审
	await assert.rejects(
		() => recordReview(planDir, "T1", { verdict: "pass", reviewer: "controller", cwd: dir }),
		/禁止自审/,
	);

	// 4. 独立 reviewer 通过
	await recordReview(planDir, "T1", { verdict: "pass", reviewer: "reviewer-subagent-1", cwd: dir });

	// 5. 在评审通过后又偷偷改代码并提交 -> 原 verify 与原 review 指纹全部失效，task done 必须硬拦截！
	await writeFile(join(dir, "app.mjs"), "export function add(a, b) { return a + b + 0; }\n", "utf8");
	git(["add", "app.mjs"]);
	git(["commit", "-m", "tweak after review"]);

	const blockedDone = await completeTask(planDir, "T1", { cwd: dir });
	assert.equal(blockedDone.ok, false);
	assert.match(blockedDone.errors.join("\n"), /重新运行 devflow verify/);
	assert.match(blockedDone.errors.join("\n"), /原评审已失效/);

	// 6. 用单字符串复合命令重新验证 + 重新复审后，task done 通过（真实演练 -- "cmd1 && cmd2" 透传）
	const reVerify = await runVerification({
		planDir,
		scope: "T1",
		command: ['node --test app.test.mjs && node -e "console.log(\'ok\')"'],
		cwd: dir,
	});
	assert.equal(reVerify.ok, true, reVerify.errors.join("; "));
	await recordReview(planDir, "T1", { verdict: "pass", reviewer: "reviewer-subagent-2", cwd: dir });
	const okDone = await completeTask(planDir, "T1", { cwd: dir });
	assert.equal(okDone.ok, true, okDone.errors.join("; "));
});
