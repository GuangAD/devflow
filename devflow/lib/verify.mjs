/**
 * devflow 真命令执行、日志落盘、多测试框架条数提取与静态 diff 反作弊扫描模块。
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { computeCodeFingerprint, getDiffSinceBase, resolveGitCwd } from "./git.mjs";
import { normalizeLf } from "./parser.mjs";
import { atomicWriteFile, formatLocalIso, readState, writeState } from "./state.mjs";

/** 命令执行输出最大缓冲（32 MB）。 */
const VERIFY_MAX_BUFFER = 32 * 1024 * 1024;

/** 匹配终端 ANSI 颜色与光标控制转义码（Vitest/Jest 等彩色输出必须先剥离再解析）。 */
const ANSI_ESCAPE_PATTERN = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g;

/**
 * 剥离文本中的终端 ANSI 颜色与控制转义序列。
 *
 * @param {string} text 原始输出文本。
 * @returns {string} 纯文本内容。
 */
export function stripAnsi(text) {
	return String(text).replace(ANSI_ESCAPE_PATTERN, "");
}

/** 识别测试文件路径的正则集合（含 JS/TS/Go/Rust/Java 后缀及 Python `test_*.py` 前缀）。 */
const TEST_FILE_PATTERN =
	/(?:^|\/)(?:tests?|__tests__|spec)\/|(?:^|\/)(?:test|spec)_[^/]+\.[A-Za-z0-9]+$|(?:\.|_)(?:test|spec)\.[A-Za-z0-9]+$/i;

/** 禁止在本次改动中新增的测试跳过指令正则表。 */
const SKIP_PATTERNS = [
	{ label: "JS/TS .skip()", pattern: /\b(?:it|test|describe|suite)\.skip\s*\(/ },
	{ label: "JS/TS xit/xdescribe/xtest", pattern: /\b(?:xit|xdescribe|xtest)\s*\(/ },
	{ label: "Rust #[ignore]", pattern: /#\[ignore(?:\s*\([^\)]*\))?\]/ },
	{ label: "pytest skip", pattern: /(?:@pytest\.mark\.skip\b|\bpytest\.skip\s*\()/ },
	{ label: "Go t.Skip", pattern: /\b[a-zA-Z_][a-zA-Z0-9_]*\.Skip(?:f|Now)?\s*\(/ },
	{ label: "Java/JUnit @Disabled/@Ignore", pattern: /@(?:Disabled|Ignore)\b/ },
];

/** 识别常见断言语句的正则（用于评估测试文件中是否净删减既有断言）。 */
const ASSERTION_PATTERN = /\b(?:assert(?:_[a-z]+)?!?\s*\(|assert\.[a-zA-Z]+\s*\(|expect\s*\(|should\.|t\.(?:Error|Fatal))/;

/**
 * 从常见测试运行器输出中提取通过/失败/跳过条数。
 *
 * 支持 Node `--test`、Jest / Vitest、pytest、Rust `cargo test`、Go `go test`；
 * 未识别框架返回 `runner: "unknown"`，避免误伤自定义脚本。
 *
 * @param {string} output 合并后的 stdout/stderr 文本。
 * @returns {{ runner: string, passed: number | null, failed: number | null, skipped: number | null, total: number | null }} 解析结果。
 */
export function parseTestCounts(output) {
	const text = stripAnsi(normalizeLf(output));

	// Node built-in test runner (`node --test`)
	const nodePass = text.match(/^[ℹ#]\s*pass\s+(\d+)\s*$/m);
	const nodeFail = text.match(/^[ℹ#]\s*fail\s+(\d+)\s*$/m);
	const nodeSkip = text.match(/^[ℹ#]\s*skipped\s+(\d+)\s*$/m);
	if (nodePass && nodeFail) {
		const passed = Number.parseInt(nodePass[1], 10);
		const failed = Number.parseInt(nodeFail[1], 10);
		const skipped = nodeSkip ? Number.parseInt(nodeSkip[1], 10) : 0;
		return { runner: "node-test", passed, failed, skipped, total: passed + failed + skipped };
	}

	// Rust `cargo test` (may print multiple test result lines across binaries — sum them)
	const cargoMatches = [...text.matchAll(/test result:\s*(?:ok|FAILED)\.\s*(\d+)\s+passed;\s*(\d+)\s+failed;\s*(\d+)\s+ignored;/g)];
	if (cargoMatches.length > 0) {
		let passed = 0;
		let failed = 0;
		let skipped = 0;
		for (const m of cargoMatches) {
			passed += Number.parseInt(m[1], 10);
			failed += Number.parseInt(m[2], 10);
			skipped += Number.parseInt(m[3], 10);
		}
		return { runner: "cargo-test", passed, failed, skipped, total: passed + failed + skipped };
	}

	// Jest (`Tests:  1 failed, 2 skipped, 10 passed, 13 total`) & Vitest (`Tests  1 failed | 5 passed (6)`)
	const jestLine = text.match(/^\s*Tests:?\s+((?:\d+\s+(?:failed|skipped|todo|passed|total)[^\n]*)+)$/im);
	if (jestLine) {
		const summary = jestLine[1];
		const passed = Number.parseInt(summary.match(/(\d+)\s+passed/i)?.[1] ?? "0", 10);
		const failed = Number.parseInt(summary.match(/(\d+)\s+failed/i)?.[1] ?? "0", 10);
		const skipped = Number.parseInt(summary.match(/(\d+)\s+(?:skipped|todo)/i)?.[1] ?? "0", 10);
		const total = Number.parseInt(summary.match(/(\d+)\s+total/i)?.[1] ?? String(passed + failed + skipped), 10);
		return { runner: "jest-vitest", passed, failed, skipped, total };
	}

	// pytest (`=== 5 passed, 1 failed, 2 skipped in 0.42s ===` or `collected 0 items`)
	if (/collected\s+0\s+items/i.test(text) || /no tests ran/i.test(text)) {
		return { runner: "pytest", passed: 0, failed: 0, skipped: 0, total: 0 };
	}
	const pytestLine = text.match(/=+\s*((?:\d+\s+(?:passed|failed|skipped|error|xfailed)[^=]*)+)\s+in\s+[\d.]+s\s*=+/i);
	if (pytestLine) {
		const summary = pytestLine[1];
		const passed = Number.parseInt(summary.match(/(\d+)\s+passed/i)?.[1] ?? "0", 10);
		const failed = Number.parseInt(summary.match(/(\d+)\s+failed/i)?.[1] ?? "0", 10);
		const skipped = Number.parseInt(summary.match(/(\d+)\s+skipped/i)?.[1] ?? "0", 10);
		return { runner: "pytest", passed, failed, skipped, total: passed + failed + skipped };
	}

	// Go `go test -v`
	const goPasses = [...text.matchAll(/^---\s+PASS:/gm)].length;
	const goFails = [...text.matchAll(/^---\s+FAIL:/gm)].length;
	const goSkips = [...text.matchAll(/^---\s+SKIP:/gm)].length;
	if (goPasses + goFails + goSkips > 0) {
		return { runner: "go-test", passed: goPasses, failed: goFails, skipped: goSkips, total: goPasses + goFails + goSkips };
	}
	if (/\[no test files\]/.test(text) || /testing: warning: no tests to run/.test(text)) {
		return { runner: "go-test", passed: 0, failed: 0, skipped: 0, total: 0 };
	}

	return { runner: "unknown", passed: null, failed: null, skipped: null, total: null };
}

/**
 * 对统一 diff 执行静态测试反作弊扫描。
 *
 * - 硬拦截（`errors`）：新增测试跳过标记（`.skip` / `#[ignore]` / `xit` / `pytest.skip` / `t.Skip` 等）。
 * - 显式告警（`warnings`）：测试文件中净删除既有断言行。
 *
 * @param {string} diffText Git 统一 diff 文本。
 * @returns {{ errors: string[], warnings: string[] }} 反作弊检查结果。
 */
export function scanDiffAntiCheat(diffText) {
	const errors = [];
	const warnings = [];
	if (!diffText) return { errors, warnings };

	let currentFile = "";
	const fileAssertionDelta = new Map();

	for (const line of normalizeLf(diffText).split("\n")) {
		const fileMatch = line.match(/^\+\+\+\s+b\/(.+)$/);
		if (fileMatch) {
			currentFile = fileMatch[1].trim();
			continue;
		}
		if (line.startsWith("+++") || line.startsWith("---")) continue;

		if (line.startsWith("+")) {
			const addedContent = line.slice(1);
			if (TEST_FILE_PATTERN.test(currentFile)) {
				for (const { label, pattern } of SKIP_PATTERNS) {
					if (pattern.test(addedContent)) {
						errors.push(`反作弊拦截：${currentFile} 新增跳过测试标记 ${label}：${addedContent.trim().slice(0, 80)}`);
					}
				}
				if (ASSERTION_PATTERN.test(addedContent)) {
					const stats = fileAssertionDelta.get(currentFile) ?? { added: 0, removed: 0 };
					stats.added += 1;
					fileAssertionDelta.set(currentFile, stats);
				}
			}
		} else if (line.startsWith("-")) {
			const removedContent = line.slice(1);
			if (TEST_FILE_PATTERN.test(currentFile) && ASSERTION_PATTERN.test(removedContent)) {
				const stats = fileAssertionDelta.get(currentFile) ?? { added: 0, removed: 0 };
				stats.removed += 1;
				fileAssertionDelta.set(currentFile, stats);
			}
		}
	}

	for (const [file, stats] of fileAssertionDelta) {
		if (stats.removed > stats.added) {
			warnings.push(`测试文件 ${file} 净删减既有断言（删 ${stats.removed} / 增 ${stats.added}），需独立评审重点核查`);
		}
	}

	return { errors, warnings };
}

/**
 * 将命令参数格式化为用于展示与 shell 执行的命令行字符串。
 *
 * 当传入长度为 1 的数组（如 `-- "npm test && npm run lint"`）且该项不是已存在的本地可执行文件路径时，
 * 视为完整 shell 命令字符串原样透传，避免被外包双引号导致 shell 找不到命令。
 *
 * @param {string | string[]} command 待执行命令。
 * @returns {string} 命令行字符串。
 */
export function formatCommandString(command) {
	if (typeof command === "string") return command.trim();
	if (!Array.isArray(command) || command.length === 0) return "";
	if (command.length === 1) {
		const single = String(command[0] ?? "").trim();
		if (!single) return "";
		if (!existsSync(single)) return single;
		return /[\s"&|<>^()]/.test(single) ? `"${single.replace(/"/g, '\\"')}"` : single;
	}
	return command
		.map((part) => (/[\s"&|<>^()]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part))
		.join(" ");
}

/**
 * 构造日志文件名时间戳片段（含毫秒，避免同秒连跑覆盖日志）。
 *
 * @param {Date} date 当前时间。
 * @returns {string} 形如 `20261222-180501-042` 的时间戳。
 */
function logTimestamp(date) {
	const pad = (value, width = 2) => String(value).padStart(width, "0");
	return (
		`${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
		`${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-` +
		`${pad(date.getMilliseconds(), 3)}`
	);
}

/**
 * 由 CLI 亲自执行验证命令、落盘完整日志、扫描反作弊并将结果写入 `state.json`。
 *
 * @param {{
 *   planDir: string,
 *   scope: string,
 *   command: string | string[],
 *   red?: boolean,
 *   e2e?: boolean,
 *   layer?: "unit" | "e2e",
 *   allowZeroTests?: boolean,
 *   cwd: string
 * }} options 验证执行参数。
 * @returns {Promise<{ ok: boolean, record: object, errors: string[] }>} 验证执行结论。
 */
export async function runVerification({
	planDir,
	scope,
	command,
	red = false,
	e2e = false,
	layer = e2e ? "e2e" : "unit",
	allowZeroTests = false,
	cwd,
}) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const cmdText = formatCommandString(command);
	if (!cmdText) throw new Error("验证命令不能为空；请使用 -- <command>");

	const isFinal = scope === "final";
	if (!isFinal && !state.tasks[scope]) {
		throw new Error(`未在 state.json 中找到任务 ${scope}；请先完成门 2 批准`);
	}
	if (isFinal && red) {
		throw new Error("final 最终验证不支持 --red 模式");
	}

	const started = Date.now();
	const now = new Date();
	const childEnv = { ...process.env };
	delete childEnv.NODE_TEST_CONTEXT;
	const child = spawnSync(cmdText, {
		cwd: repoCwd,
		env: childEnv,
		shell: true,
		encoding: "utf8",
		maxBuffer: VERIFY_MAX_BUFFER,
		windowsHide: true,
	});
	const durationMs = Math.max(1, Date.now() - started);
	const exitCode = child.status ?? 1;
	const stdout = child.stdout ?? "";
	const stderr = child.stderr ?? "";
	const combinedOutput = `${stdout}\n${stderr}`;

	const kind = red ? "red" : isFinal ? layer : "verify";
	const logName = `${scope}-${kind}-${logTimestamp(now)}.log`;
	const logRel = `verification/${logName}`;
	const logAbs = join(dir, "verification", logName);

	const logBody = [
		`# devflow verification log`,
		`scope: ${scope}`,
		`kind: ${kind}`,
		`time: ${formatLocalIso(now)}`,
		`cwd: ${resolve(repoCwd)}`,
		`command: ${cmdText}`,
		`exitCode: ${exitCode}`,
		`durationMs: ${durationMs}`,
		"",
		"--- STDOUT ---",
		stdout,
		"",
		"--- STDERR ---",
		stderr,
		"",
	].join("\n");
	await atomicWriteFile(logAbs, logBody);

	const { fingerprint, head } = await computeCodeFingerprint(repoCwd, dir);
	const tests = parseTestCounts(combinedOutput);
	const baseCommit = isFinal
		? state.approvals.gate2.planBaselineCommit ?? state.baseline.commit
		: state.tasks[scope].baseCommit ?? state.approvals.gate2.planBaselineCommit;
	const diffText = getDiffSinceBase(baseCommit, repoCwd);
	const antiCheat = scanDiffAntiCheat(diffText);

	const errors = [];
	if (red) {
		if (exitCode === 0) {
			errors.push("红测失败：--red 模式下命令退出码为 0，测试未先失败，不能证明有效红测");
		}
	} else {
		if (exitCode !== 0) {
			errors.push(`验证命令失败（退出码 ${exitCode}），详见 ${logRel}`);
		}
		if (!allowZeroTests && tests.runner !== "unknown" && tests.passed === 0) {
			errors.push(`验证拦截：检测到 ${tests.runner} 通过条数为 0，0 条测试不算通过`);
		}
		if (antiCheat.errors.length > 0) {
			errors.push(...antiCheat.errors);
		}
	}

	const record = {
		cmd: cmdText,
		log: logRel,
		exitCode,
		durationMs,
		at: formatLocalIso(now),
		atMs: now.getTime(),
		head,
		fingerprint,
		tests,
		antiCheatErrors: antiCheat.errors,
		antiCheatWarnings: antiCheat.warnings,
		ok: errors.length === 0,
	};

	if (isFinal) {
		if (layer === "e2e") state.finalVerify.e2e = record;
		else state.finalVerify.unit = record;
	} else if (red) {
		if (record.ok) state.tasks[scope].redCheck = record;
	} else {
		state.tasks[scope].lastVerify = record;
		state.tasks[scope].timing.verifyMs = (state.tasks[scope].timing.verifyMs ?? 0) + durationMs;
	}

	await writeState(dir, state);
	return { ok: errors.length === 0, record, errors };
}
