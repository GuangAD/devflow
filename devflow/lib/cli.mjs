/**
 * devflow CLI 参数解析与子命令分发模块（零外部依赖）。
 */
import { resolve } from "node:path";
import {
	approveGate,
	checkPlan,
	completeTask,
	getNextTasks,
	getStatus,
	initPlan,
	markE2eNotApplicable,
	packReview,
	recordReview,
	recordRuling,
	reopenGate,
	requestGate,
	startTask,
} from "./gates.mjs";
import { runInstaller } from "./installer.mjs";
import { appendLogRecord, getLogFilePath, LOG_CHANNELS, readRecentLogs } from "./logger.mjs";
import { renderPlanArtifacts } from "./render.mjs";
import { readState } from "./state.mjs";
import { runVerification } from "./verify.mjs";

/** CLI 简洁帮助文本。 */
const HELP_TEXT = `devflow -- 轻量 CLI 驱动的验收工作流引擎（零依赖）

用法：
  devflow install [--targets codex,pi,claude] [--verify] [--uninstall] [--force] [--skip-codex-register] [--json]
  devflow init <slug> [--dir docs/plans] [--json]
  devflow gate <1|2|3> <request|approve> <planDir> [--allow-unverified] [--json]
  devflow gate <1|2> reopen <planDir> [--reason "..."] [--json]
  devflow next <planDir> [--json]
  devflow task start <planDir> <Tn> [--json]
  devflow task done <planDir> <Tn> [--json]
  devflow verify <planDir> <Tn|final> [--red] [--e2e] [--allow-zero-tests] -- <cmd...>
  devflow verify <planDir> final --e2e-na "<reason>"
  devflow pack <planDir> <Tn|final> [--json]
  devflow review <planDir> <Tn|final> --verdict <pass|changes> --reviewer <id> [--axis task|spec|standards] [--notes "..."]
  devflow ruling <planDir> <scope> --decision "..." --reason "..." [--cost "..."]
  devflow render <planDir> [--no-impl] [--json]
  devflow check <planDir> [--json]
  devflow status [planDir] [--json]
  devflow logs [--tail 20] [--channel cli|codex-adapter] [--json]
`;

/** 所有合法的布尔开关选项集合。 */
const BOOLEAN_FLAGS = new Set([
	"json",
	"red",
	"e2e",
	"help",
	"no-impl",
	"allow-zero-tests",
	"allow-unverified",
	"verify",
	"uninstall",
	"force",
	"skip-codex-register",
]);

/** 所有合法的键值选项集合（允许取值本身以 `--` 开头）。 */
const VALUE_FLAGS = new Set([
	"targets",
	"source",
	"home",
	"pi-home",
	"codex-home",
	"claude-home",
	"dir",
	"e2e-na",
	"verdict",
	"reviewer",
	"axis",
	"notes",
	"decision",
	"reason",
	"cost",
	"tail",
	"channel",
]);

/**
 * 解析命令行参数，支持 `--` 之后的透传命令片段、布尔开关与 `--key value` 键值对。
 *
 * 对未知 `--flag` 或缺少取值的键值选项直接抛错，避免拼写错误被静默吞掉；
 * 命中 `VALUE_FLAGS` 时直接消费下一项，允许值以 `--` 开头。
 *
 * @param {string[]} argv 原始参数数组（不含 node 与脚本路径）。
 * @returns {{ positionals: string[], flags: Record<string, string | boolean>, passthrough: string[] }} 解析结果。
 */
export function parseArgs(argv) {
	const dashIndex = argv.indexOf("--");
	const mainArgs = dashIndex === -1 ? argv : argv.slice(0, dashIndex);
	const passthrough = dashIndex === -1 ? [] : argv.slice(dashIndex + 1);

	const positionals = [];
	const flags = {};

	for (let i = 0; i < mainArgs.length; i += 1) {
		const token = mainArgs[i];
		if (token === "-h") {
			flags.help = true;
			continue;
		}
		if (token.startsWith("--")) {
			const eqIdx = token.indexOf("=");
			if (eqIdx !== -1) {
				const key = token.slice(2, eqIdx);
				if (!BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.has(key)) {
					throw new Error(`未知参数：--${key}（运行 devflow --help 查看用法）`);
				}
				flags[key] = token.slice(eqIdx + 1);
				continue;
			}
			const key = token.slice(2);
			if (BOOLEAN_FLAGS.has(key)) {
				flags[key] = true;
			} else if (VALUE_FLAGS.has(key)) {
				if (i + 1 >= mainArgs.length) {
					throw new Error(`参数 --${key} 缺少取值`);
				}
				flags[key] = mainArgs[i + 1];
				i += 1;
			} else {
				throw new Error(`未知参数：--${key}（运行 devflow --help 查看用法）`);
			}
		} else {
			positionals.push(token);
		}
	}

	return { positionals, flags, passthrough };
}

/**
 * 输出 CLI 文本或 JSON 结果。
 *
 * @param {boolean} asJson 是否输出 JSON。
 * @param {object} payload 结构化数据。
 * @param {string} humanText 人类可读文本。
 * @returns {void}
 */
function emit(asJson, payload, humanText) {
	if (asJson) console.log(JSON.stringify(payload, null, 2));
	else console.log(humanText);
}

/**
 * 记录一次 CLI 门禁拦截日志（`exitCode = 1`），用于事后回溯排障。
 *
 * @param {{ command: string, argv: string[], cwd: string, planDir?: string | null, phase?: string | null, errors: string[], details?: Record<string, unknown> }} info 失败上下文。
 * @returns {void}
 */
function logGateFailure({ command, argv, cwd, planDir = null, phase = null, errors, details = undefined }) {
	appendLogRecord("cli", {
		level: "warn",
		kind: "gate-fail",
		command,
		argv,
		cwd: resolve(cwd),
		planDir: planDir ? resolve(planDir) : null,
		phase,
		exitCode: 1,
		message: errors[0] ?? `${command} 门禁未通过`,
		errors,
		...(details ? { details } : {}),
	});
}

/**
 * 尝试从计划目录读取当前 `phase`（仅用于补充错误日志上下文，读取失败返回 null）。
 *
 * @param {string | null | undefined} planDir 计划目录。
 * @returns {Promise<string | null>} 当前阶段或 null。
 */
async function tryReadPhase(planDir) {
	if (!planDir) return null;
	try {
		const state = await readState(resolve(planDir));
		return state?.phase ?? null;
	} catch {
		return null;
	}
}

/**
 * 执行 devflow CLI 主分发逻辑并返回进程退出码（自动将门禁失败与异常写入诊断日志）。
 *
 * @param {string[]} argv 命令行参数。
 * @param {{ cwd?: string }} [options] 执行上下文。
 * @returns {Promise<number>} 进程退出码（0 成功，1 门禁失败，2 参数/运行错误）。
 */
export async function runCli(argv, { cwd = process.cwd() } = {}) {
	const logCtx = { command: argv[0] ?? null, planDir: null };
	try {
		return await dispatchCli(argv, { cwd, logCtx });
	} catch (error) {
		const phase = await tryReadPhase(logCtx.planDir);
		appendLogRecord("cli", {
			level: "error",
			kind: "runtime-error",
			command: logCtx.command,
			argv,
			cwd: resolve(cwd),
			planDir: logCtx.planDir ? resolve(logCtx.planDir) : null,
			phase,
			exitCode: 2,
			message: error?.message ?? String(error),
			stack: typeof error?.stack === "string" ? error.stack : null,
		});
		throw error;
	}
}

/**
 * 将单条 JSONL 诊断日志格式化为便于终端排障的多行可读文本。
 *
 * @param {Record<string, unknown>} entry 日志记录对象。
 * @returns {string} 可读文本块。
 */
function formatLogEntryText(entry) {
	const time = entry.time ?? "-";
	const kind = entry.kind ?? entry.level ?? "log";
	const target = entry.command ?? entry.source ?? "-";
	const msg = entry.message ?? entry.raw ?? "";
	const lines = [`[${time}] ${kind} (${target}): ${msg}`];

	if (entry.planDir) lines.push(`  planDir: ${entry.planDir}${entry.phase ? ` (phase=${entry.phase})` : ""}`);
	if (Array.isArray(entry.errors) && entry.errors.length > 1) {
		for (const extraErr of entry.errors.slice(1)) {
			lines.push(`  - ${extraErr}`);
		}
	}
	if (entry.details?.verifyLog) {
		lines.push(`  verifyLog: ${entry.details.verifyLog}`);
	}
	if (typeof entry.stack === "string" && entry.stack.trim()) {
		const stackFrames = entry.stack
			.split(/\r?\n/)
			.slice(1, 4)
			.map((line) => line.trim())
			.filter(Boolean);
		for (const frame of stackFrames) {
			lines.push(`  ${frame}`);
		}
	}
	return lines.join("\n");
}

/**
 * 内部 CLI 子命令分发器。
 *
 * @param {string[]} argv 命令行参数。
 * @param {{ cwd: string, logCtx: { command: string | null, planDir: string | null } }} context 执行上下文。
 * @returns {Promise<number>} 退出码。
 */
async function dispatchCli(argv, { cwd, logCtx }) {
	const { positionals, flags, passthrough } = parseArgs(argv);
	const asJson = Boolean(flags.json);
	const cmd = positionals[0];
	logCtx.command = cmd ?? null;

	if (!cmd || flags.help || cmd === "help") {
		console.log(HELP_TEXT);
		return 0;
	}

	if (cmd === "logs") {
		const channel = typeof flags.channel === "string" ? flags.channel.trim() : "cli";
		if (!LOG_CHANNELS.has(channel)) {
			throw new Error(`无效日志通道：${channel}（仅支持 cli 或 codex-adapter）`);
		}
		const tail = typeof flags.tail === "string" ? Number.parseInt(flags.tail, 10) : 20;
		if (!Number.isFinite(tail) || tail <= 0) {
			throw new Error(`无效 --tail 参数：${flags.tail}（须为正整数）`);
		}
		const res = readRecentLogs({ channel, tail });
		const text = res.entries.length
			? [`日志文件：${res.logFile}（显示最近 ${res.entries.length} 条）`, ...res.entries.map(formatLogEntryText)].join("\n")
			: `暂无日志记录（${res.logFile}）`;
		emit(asJson, { ok: true, ...res }, text);
		return 0;
	}

	if (cmd === "install") {
		const targets =
			typeof flags.targets === "string"
				? flags.targets.split(",").map((t) => t.trim()).filter(Boolean)
				: ["codex", "pi", "claude"];
		const res = await runInstaller({
			source: typeof flags.source === "string" ? flags.source : null,
			homeDir: typeof flags.home === "string" ? flags.home : null,
			piHome: typeof flags["pi-home"] === "string" ? flags["pi-home"] : null,
			codexHome: typeof flags["codex-home"] === "string" ? flags["codex-home"] : null,
			claudeHome: typeof flags["claude-home"] === "string" ? flags["claude-home"] : null,
			targets,
			verify: Boolean(flags.verify),
			uninstall: Boolean(flags.uninstall),
			force: Boolean(flags.force),
			skipCodexRegister: Boolean(flags["skip-codex-register"]),
		});
		if (!res.ok) {
			logGateFailure({ command: "install", argv, cwd, errors: res.failures });
		}
		const text = res.ok
			? `OK ${res.action} (cli: ${res.cliPath})${res.warnings.length ? `\n${res.warnings.map((w) => `WARN ${w}`).join("\n")}` : ""}`
			: `FAIL ${res.action}:\n${res.failures.map((f) => `  - ${f}`).join("\n")}\nLOG ${getLogFilePath("cli")}`;
		emit(asJson, res, text);
		return res.ok ? 0 : 1;
	}

	if (cmd === "init") {
		const slug = positionals[1];
		const baseDir = typeof flags.dir === "string" ? flags.dir : "docs/plans";
		const res = await initPlan({ slug, baseDir, cwd });
		emit(asJson, { ok: true, planDir: res.planDir, slug: res.slug, phase: res.state.phase }, `OK init ${res.planDir}`);
		return 0;
	}

	if (cmd === "gate") {
		const gateNum = Number.parseInt(positionals[1], 10);
		const action = positionals[2];
		const planDir = positionals[3];
		logCtx.planDir = planDir ?? null;
		if (![1, 2, 3].includes(gateNum) || !["request", "approve", "reopen"].includes(action) || !planDir) {
			throw new Error("用法：devflow gate <1|2|3> <request|approve|reopen> <planDir>");
		}
		if (action === "request") {
			const res = await requestGate(planDir, gateNum, { cwd });
			if (!res.ok) {
				logGateFailure({ command: `gate ${gateNum} request`, argv, cwd, planDir, phase: res.phase, errors: res.errors });
			}
			emit(
				asJson,
				res,
				res.ok
					? `OK gate ${gateNum} request -> phase=${res.phase}`
					: `FAIL gate ${gateNum} request:\n${res.errors.map((e) => `  - ${e}`).join("\n")}\nLOG ${getLogFilePath("cli")}`,
			);
			return res.ok ? 0 : 1;
		}
		if (action === "reopen") {
			const res = await reopenGate(planDir, gateNum, {
				reason: typeof flags.reason === "string" ? flags.reason : "",
			});
			emit(asJson, { ok: true, phase: res.phase }, `OK gate ${gateNum} reopen -> phase=${res.phase}`);
			return 0;
		}
		const res = await approveGate(planDir, gateNum, {
			cwd,
			allowUnverified: Boolean(flags["allow-unverified"]),
		});
		emit(asJson, { ok: true, phase: res.phase }, `OK gate ${gateNum} approve -> phase=${res.phase}`);
		return 0;
	}

	if (cmd === "next") {
		const planDir = positionals[1];
		logCtx.planDir = planDir ?? null;
		if (!planDir) throw new Error("用法：devflow next <planDir>");
		const res = await getNextTasks(planDir);
		const lines = [
			`ready: ${res.ready.join(", ") || "无"}`,
			`in_progress: ${res.inProgress.join(", ") || "无"}`,
			`done: ${res.done.join(", ") || "无"}`,
			`blocked: ${res.blocked.map((b) => `${b.id}(等待 ${b.waitingOn.join(",")})`).join(", ") || "无"}`,
		];
		if (res.inProgress.length > 0) {
			lines.push(`hint: 单工作区严格串行，请先完成 ${res.inProgress.join(", ")} 并执行 task done 后再开新任务`);
		}
		emit(asJson, res, lines.join("\n"));
		return 0;
	}

	if (cmd === "task") {
		const action = positionals[1];
		const planDir = positionals[2];
		const taskId = positionals[3];
		logCtx.planDir = planDir ?? null;
		if (!["start", "done"].includes(action) || !planDir || !taskId) {
			throw new Error("用法：devflow task <start|done> <planDir> <Tn>");
		}
		if (action === "start") {
			const res = await startTask(planDir, taskId, { cwd });
			emit(asJson, { ok: true, taskId, baseCommit: res.task.baseCommit }, `OK task start ${taskId}`);
			return 0;
		}
		const res = await completeTask(planDir, taskId, { cwd });
		if (!res.ok) {
			logGateFailure({
				command: `task done ${taskId}`,
				argv,
				cwd,
				planDir,
				phase: await tryReadPhase(planDir),
				errors: res.errors,
			});
		}
		emit(
			asJson,
			{ ok: res.ok, taskId, errors: res.errors },
			res.ok
				? `OK task done ${taskId}`
				: `FAIL task done ${taskId}:\n${res.errors.map((e) => `  - ${e}`).join("\n")}\nLOG ${getLogFilePath("cli")}`,
		);
		return res.ok ? 0 : 1;
	}

	if (cmd === "verify") {
		const planDir = positionals[1];
		const scope = positionals[2];
		logCtx.planDir = planDir ?? null;
		if (!planDir || !scope) throw new Error("用法：devflow verify <planDir> <Tn|final> [--red] [--e2e] -- <cmd...>");
		if (scope === "final" && typeof flags["e2e-na"] === "string") {
			await markE2eNotApplicable(planDir, flags["e2e-na"]);
			emit(asJson, { ok: true, scope, e2eNotApplicableReason: flags["e2e-na"] }, `OK final e2e marked N/A`);
			return 0;
		}
		const command = passthrough.length > 0 ? passthrough : positionals.slice(3);
		const res = await runVerification({
			planDir,
			scope,
			command,
			red: Boolean(flags.red),
			e2e: Boolean(flags.e2e),
			allowZeroTests: Boolean(flags["allow-zero-tests"]),
			cwd,
		});
		if (!res.ok) {
			logGateFailure({
				command: `verify ${scope}`,
				argv,
				cwd,
				planDir,
				phase: await tryReadPhase(planDir),
				errors: res.errors,
				details: { verifyLog: res.record.log, cmdExitCode: res.record.exitCode },
			});
		}
		emit(
			asJson,
			res,
			res.ok
				? `OK verify ${scope} (exit=${res.record.exitCode}, log=${res.record.log})`
				: `FAIL verify ${scope}:\n${res.errors.map((e) => `  - ${e}`).join("\n")}\nLOG ${getLogFilePath("cli")}`,
		);
		return res.ok ? 0 : 1;
	}

	if (cmd === "pack") {
		const planDir = positionals[1];
		const scope = positionals[2];
		logCtx.planDir = planDir ?? null;
		if (!planDir || !scope) throw new Error("用法：devflow pack <planDir> <Tn|final>");
		const res = await packReview(planDir, scope, { cwd });
		emit(asJson, { ok: true, ...res }, `OK pack ${scope} -> ${res.relPath} (${res.commits} commits, ${res.bytes} bytes)`);
		return 0;
	}

	if (cmd === "review") {
		const planDir = positionals[1];
		const scope = positionals[2];
		logCtx.planDir = planDir ?? null;
		if (!planDir || !scope) {
			throw new Error("用法：devflow review <planDir> <Tn|final> --verdict <pass|changes> --reviewer <id>");
		}
		const res = await recordReview(planDir, scope, {
			verdict: String(flags.verdict ?? ""),
			reviewer: String(flags.reviewer ?? ""),
			axis: typeof flags.axis === "string" ? flags.axis : null,
			notes: typeof flags.notes === "string" ? flags.notes : "",
			cwd,
		});
		emit(asJson, { ok: true, review: res.review }, `OK review ${scope} verdict=${res.review.verdict}`);
		return 0;
	}

	if (cmd === "ruling") {
		const planDir = positionals[1];
		const scope = positionals[2];
		logCtx.planDir = planDir ?? null;
		if (!planDir || !scope) {
			throw new Error("用法：devflow ruling <planDir> <scope> --decision \"...\" --reason \"...\" [--cost \"...\"]");
		}
		const res = await recordRuling(planDir, scope, {
			decision: String(flags.decision ?? ""),
			reason: String(flags.reason ?? ""),
			costIfWrong: typeof flags.cost === "string" ? flags.cost : "",
		});
		emit(asJson, { ok: true, ruling: res.ruling }, `OK ruling ${res.ruling.id} (${scope})`);
		return 0;
	}

	if (cmd === "render") {
		const planDir = positionals[1];
		logCtx.planDir = planDir ?? null;
		if (!planDir) throw new Error("用法：devflow render <planDir>");
		const state = await readState(resolve(planDir));
		if (!state) throw new Error(`找不到 state.json：${planDir}`);
		const res = await renderPlanArtifacts({
			planDir,
			state,
			cwd,
			refreshImplementation: !flags["no-impl"],
		});
		emit(
			asJson,
			{ ok: true, ...res },
			`OK render result.md (pass=${res.acSummary.passed}/${res.acSummary.total})`,
		);
		return 0;
	}

	if (cmd === "check") {
		const planDir = positionals[1];
		logCtx.planDir = planDir ?? null;
		if (!planDir) throw new Error("用法：devflow check <planDir>");
		const res = await checkPlan(planDir, { cwd });
		if (!res.ok) {
			logGateFailure({ command: "check", argv, cwd, planDir, phase: res.summary?.phase ?? null, errors: res.errors });
		}
		emit(
			asJson,
			res,
			res.ok
				? `PASS phase=${res.summary.phase} AC=${res.summary.acCount} tasks=${res.summary.doneTasks}/${res.summary.tasks}`
				: `FAIL:\n${res.errors.map((e) => `  - ${e}`).join("\n")}\nLOG ${getLogFilePath("cli")}`,
		);
		return res.ok ? 0 : 1;
	}

	if (cmd === "status") {
		const planDir = positionals[1] ?? null;
		logCtx.planDir = planDir;
		const res = await getStatus(planDir, { cwd });
		const text = planDir
			? `phase=${res.summary?.phase} ok=${res.ok} tasks=${res.summary?.doneTasks ?? 0}/${res.summary?.tasks ?? 0}`
			: res.plans.length
				? res.plans.map((p) => `${p.name}  phase=${p.phase}${p.tasks ? `  tasks=${p.tasks}` : ""}`).join("\n")
				: "暂无计划记录";
		emit(asJson, res, text);
		return 0;
	}

	throw new Error(`未知子命令：${cmd}（运行 devflow --help 查看用法）`);
}
