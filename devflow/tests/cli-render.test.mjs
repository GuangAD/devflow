import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const CLI_BIN = resolve("devflow/bin/devflow.mjs");

/** 在指定工作目录执行 devflow CLI 子进程（隔离诊断日志目录，避免污染本机 ~/.agents/devflow/logs）。 */
function runDevflow(args, cwd) {
	return spawnSync(process.execPath, [CLI_BIN, ...args], {
		cwd,
		env: { ...process.env, DEVFLOW_LOG_DIR: join(cwd, ".devflow-test-logs") },
		encoding: "utf8",
		windowsHide: true,
	});
}

/** 创建带可运行测试的临时 Git 仓库。 */
async function createRepo(t) {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-e2e-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const git = (args) => {
		const res = spawnSync("git", args, { cwd: dir, encoding: "utf8", windowsHide: true });
		assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr}`);
	};
	git(["init"]);
	git(["config", "user.email", "test@devflow.local"]);
	git(["config", "user.name", "Devflow Test"]);
	await writeFile(join(dir, ".gitignore"), ".devflow-test-logs/\n", "utf8");
	await writeFile(join(dir, "calc.mjs"), "export const double = (n) => n * 2;\n", "utf8");
	await writeFile(
		join(dir, "calc.test.mjs"),
		`import test from "node:test";\nimport assert from "node:assert/strict";\nimport { double } from "./calc.mjs";\ntest("double", () => { assert.equal(double(3), 6); });\n`,
		"utf8",
	);
	git(["add", "."]);
	git(["commit", "-m", "init"]);
	return { dir, git };
}

test("端到端三道门 + pack + manual-test 未勾选强绑定 + accepted 清理 .review", async (t) => {
	const { dir, git } = await createRepo(t);

	// 1. init & gate 1
	const initRes = runDevflow(["init", "calc-feature", "--json"], dir);
	assert.equal(initRes.status, 0, initRes.stderr);
	const { planDir } = JSON.parse(initRes.stdout);

	await writeFile(
		join(planDir, "requirements.md"),
		`# 计算器\n\n### AC-1 数值翻倍\n- **验证属性**：确定性-可自动化\n- **预期**：double(3) === 6\n\n### AC-2 界面观感\n- **验证属性**：主观或外部环境-需人工\n- **预期**：按钮对齐清晰\n`,
		"utf8",
	);
	assert.equal(runDevflow(["gate", "1", "request", planDir], dir).status, 0);
	assert.equal(runDevflow(["gate", "1", "approve", planDir], dir).status, 0);

	// 2. gate 2
	await writeFile(join(planDir, "plan.md"), "# 计划\n\n无独立 spec.md。\n", "utf8");
	await writeFile(
		join(planDir, "tasks", "T1.md"),
		`---\nid: T1\ntitle: 完善翻倍与展示\ntype: delivery\nac: [AC-1, AC-2]\ndepends_on: []\nrisk: low\nseam: "double(n)"\nverify_cmd: "node --test calc.test.mjs"\n---\n\n实现并验证。\n`,
		"utf8",
	);
	assert.equal(runDevflow(["gate", "2", "request", planDir], dir).status, 0);
	assert.equal(runDevflow(["gate", "2", "approve", planDir], dir).status, 0);
	git(["add", "docs"]);
	git(["commit", "-m", "docs: gate 2 approved"]);

	// 3. task start -> code -> commit -> pack -> verify -> review -> task done
	assert.equal(runDevflow(["task", "start", planDir, "T1"], dir).status, 0);
	await writeFile(join(dir, "calc.mjs"), "export const double = (n) => Number(n) * 2;\n", "utf8");
	await writeFile(join(dir, "route-$&-page.mjs"), "export const route = true;\n", "utf8");
	git(["add", "calc.mjs", "route-$&-page.mjs"]);
	git(["commit", "-m", "feat: coerce input in double"]);

	const packRes = runDevflow(["pack", planDir, "T1", "--json"], dir);
	assert.equal(packRes.status, 0, packRes.stderr);
	const packed = JSON.parse(packRes.stdout);
	const packContent = await readFile(packed.packagePath, "utf8");
	assert.match(packContent, /Review Package -- T1/);
	assert.match(packContent, /Number\(n\) \* 2/);

	// 即使仓库 .gitignore 未写 .review/，CLI 自动写入 .git/info/exclude，git status 不得暴露 .review/
	const gitStatusRes = spawnSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8", windowsHide: true });
	assert.equal(gitStatusRes.stdout.includes(".review/"), false, `临时 .review/ 应被自动忽略：${gitStatusRes.stdout}`);

	assert.equal(runDevflow(["verify", planDir, "T1", "--", "node", "--test", "calc.test.mjs"], dir).status, 0);
	assert.equal(
		runDevflow(["review", planDir, "T1", "--verdict", "pass", "--reviewer", "rev-subagent-1"], dir).status,
		0,
	);
	assert.equal(runDevflow(["task", "done", planDir, "T1"], dir).status, 0);

	// 4. 仅完成 final unit、尚未执行 final --e2e 时，render 必须保持 AC 为「未验证」
	assert.equal(runDevflow(["verify", planDir, "final", "--", "node", "--test", "calc.test.mjs"], dir).status, 0);
	assert.equal(runDevflow(["render", planDir], dir).status, 0);
	const resultWithoutE2e = await readFile(join(planDir, "result.md"), "utf8");
	assert.match(resultWithoutE2e, /\|\s*AC-1\s*\|\s*未验证\s*\|/);

	// 补齐 e2e + 两次 pack final 验证轮次递增不覆盖 + 双轴终审 + 渲染
	assert.equal(runDevflow(["verify", planDir, "final", "--e2e", "--", "node", "--test", "calc.test.mjs"], dir).status, 0);
	const packFinal1 = runDevflow(["pack", planDir, "final", "--json"], dir);
	assert.equal(packFinal1.status, 0, packFinal1.stderr);
	assert.equal(JSON.parse(packFinal1.stdout).relPath, ".review/final/review-package-r1.md");
	const packFinal2 = runDevflow(["pack", planDir, "final", "--json"], dir);
	assert.equal(packFinal2.status, 0, packFinal2.stderr);
	assert.equal(JSON.parse(packFinal2.stdout).relPath, ".review/final/review-package-r2.md");

	assert.equal(
		runDevflow(["review", planDir, "final", "--axis", "spec", "--verdict", "pass", "--reviewer", "rev-spec"], dir).status,
		0,
	);
	// 门 3 双轴终审禁止复用同一个 reviewer ID
	const dupReviewerRes = runDevflow(
		["review", planDir, "final", "--axis", "standards", "--verdict", "pass", "--reviewer", "rev-spec"],
		dir,
	);
	assert.notEqual(dupReviewerRes.status, 0);
	assert.match(dupReviewerRes.stderr, /禁止复用同一 reviewer/);

	assert.equal(
		runDevflow(["review", planDir, "final", "--axis", "standards", "--verdict", "pass", "--reviewer", "rev-std"], dir).status,
		0,
	);
	assert.equal(runDevflow(["render", planDir], dir).status, 0);

	// 5. manual-test.md 存在未勾选 M1（关联 AC-2）-> result.md 必须把 AC-2 标为「未验证」，且直接 gate 3 approve 必须被拦截！
	await writeFile(
		join(planDir, "manual-test.md"),
		`# 待测试文档\n\n- [ ] **M1 检查按钮对齐**（关联：AC-2）\n`,
		"utf8",
	);
	const gate3Req = runDevflow(["gate", "3", "request", planDir], dir);
	assert.equal(gate3Req.status, 0, gate3Req.stdout + gate3Req.stderr);

	const resultBeforeCheck = await readFile(join(planDir, "result.md"), "utf8");
	assert.match(resultBeforeCheck, /\|\s*AC-1\s*\|\s*通过\s*\|/);
	assert.match(resultBeforeCheck, /\|\s*AC-2\s*\|\s*未验证\s*\|/);
	assert.match(resultBeforeCheck, /尚未全部通过/);

	const blockedUncheckedApprove = runDevflow(["gate", "3", "approve", planDir], dir);
	assert.notEqual(blockedUncheckedApprove.status, 0);
	assert.match(blockedUncheckedApprove.stderr, /仍有未勾选人工项/);

	// 6. 勾选 M1 后若偷偷改了代码再直接 check 或 gate 3 approve -> 两者都必须因代码指纹变更拦截！
	await writeFile(
		join(planDir, "manual-test.md"),
		`# 待测试文档\n\n- [x] **M1 检查按钮对齐**（关联：AC-2）\n`,
		"utf8",
	);
	await writeFile(join(dir, "calc.mjs"), "export const double = (n) => Number(n) * 2 + 0;\n", "utf8");
	const checkDrift = runDevflow(["check", planDir], dir);
	assert.notEqual(checkDrift.status, 0);
	assert.match(checkDrift.stdout, /代码发生了变更|代码已变更/);

	const blockedDriftApprove = runDevflow(["gate", "3", "approve", planDir], dir);
	assert.notEqual(blockedDriftApprove.status, 0);
	assert.match(blockedDriftApprove.stderr, /代码发生了变更|代码已变更/);

	// 还原代码（指纹回到已验已审态），gate 3 approve 通过 -> AC-2 翻为通过、phase=accepted、.review 被清理
	await writeFile(join(dir, "calc.mjs"), "export const double = (n) => Number(n) * 2;\n", "utf8");
	assert.equal(runDevflow(["gate", "3", "approve", planDir], dir).status, 0);

	const resultAfterCheck = await readFile(join(planDir, "result.md"), "utf8");
	assert.match(resultAfterCheck, /\|\s*AC-2\s*\|\s*通过\s*\|/);
	assert.match(resultAfterCheck, /全部 2 条 AC/);

	const implAfterCheck = await readFile(join(planDir, "implementation.md"), "utf8");
	assert.ok(implAfterCheck.includes("`route-$&-page.mjs`"), "含 $& 的文件名在刷新 implementation.md 时不得被正则替换破坏");
	assert.equal(implAfterCheck.includes("state.json"), false, "implementation.md 改动表应过滤计划运行态簿记文件");
	assert.equal((implAfterCheck.match(/<!-- devflow:facts:start -->/g) ?? []).length, 1);

	await assert.rejects(() => stat(join(planDir, ".review")));
	assert.equal((await stat(join(planDir, "verification"))).isDirectory(), true);
	assert.equal(runDevflow(["check", planDir], dir).status, 0);
	// 从仓库外部目录跨目录调用 devflow check 也必须正确定位 planDir 所在仓库
	assert.equal(runDevflow(["check", planDir], tmpdir()).status, 0);
});
