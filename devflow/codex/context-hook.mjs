#!/usr/bin/env node
/**
 * devflow Codex hook：把当前会话最新上下文读数写入快照，供 MCP 工具读取。
 *
 * 读取 stdin 的 hook JSON（含 session_id、transcript_path 等），从 rollout
 * 尾部找最后一条 `token_count` 并原子写入 `<scriptDir>/state/latest.json`
 * 与按会话隔离的快照。任何失败都静默退出 0，不阻塞 Codex 主流程。
 *
 * 调试日志默认写入 `<stateDir>/hook.log`，主目录不可写时回退到系统临时目录
 * 的 `devflow-codex-hook.log`；超过 256KB 自动截断。只记录事件名、会话 id、
 * 路径与错误栈，不记录提示词正文。
 */
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSnapshot, readLatestTokenCount, writeSnapshot } from "./context-usage.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const stateDir = process.env.DEVFLOW_CODEX_STATE_DIR || join(scriptDir, "state");
const LOG_LIMIT_BYTES = 256 * 1024;

/**
 * 把错误对象格式化为可记录的字符串。
 *
 * @param {unknown} error 捕获到的错误。
 * @returns {string} 错误消息或堆栈。
 */
function formatError(error) {
	if (error instanceof Error) return error.stack ?? error.message;
	return String(error);
}

/**
 * 向指定日志文件追加一行，超过上限时先截断。
 *
 * @param {string} logPath 日志文件路径。
 * @param {string} line 日志内容。
 * @returns {void}
 */
function appendLogLine(logPath, line) {
	mkdirSync(dirname(logPath), { recursive: true });
	try {
		if (statSync(logPath).size > LOG_LIMIT_BYTES) writeFileSync(logPath, "", "utf8");
	} catch {
		// 文件不存在或无法 stat 时直接追加。
	}
	appendFileSync(logPath, `${line}\n`, "utf8");
}

/**
 * 写入调试日志；主 state 目录写失败时回退到系统临时目录。
 *
 * @param {string} message 日志消息。
 * @returns {void}
 */
function logDebug(message) {
	const line = `${new Date().toISOString()} pid=${process.pid} ${message}`;
	const targets = [join(stateDir, "hook.log"), join(tmpdir(), "devflow-codex-hook.log")];
	for (const target of targets) {
		try {
			appendLogLine(target, line);
			return;
		} catch {
			// 尝试下一个日志位置。
		}
	}
}

/**
 * 在 Codex 会话目录中按 session id 查找 rollout 文件。
 *
 * @param {string} sessionId 会话 id。
 * @param {string} codexHome Codex 配置目录。
 * @returns {string | null} 找到的 rollout 文件路径。
 */
function findRolloutBySessionId(sessionId, codexHome) {
	if (!sessionId) return null;
	const sessionsDir = join(codexHome, "sessions");
	if (!existsSync(sessionsDir)) return null;
	const stack = [sessionsDir];
	while (stack.length > 0) {
		const dir = stack.pop();
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			const fullPath = join(dir, entry.name);
			if (entry.isDirectory()) stack.push(fullPath);
			else if (entry.isFile() && entry.name.includes(sessionId) && entry.name.endsWith(".jsonl")) return fullPath;
		}
	}
	return null;
}

/**
 * 从 hook 输入解析 rollout 文件路径。
 *
 * @param {Record<string, unknown>} payload hook 输入。
 * @returns {string | null} rollout 文件路径。
 */
function resolveTranscriptPath(payload) {
	if (typeof payload.transcript_path === "string" && payload.transcript_path) {
		try {
			if (existsSync(payload.transcript_path)) return payload.transcript_path;
			logDebug(`transcript_path does not exist: ${payload.transcript_path}`);
		} catch (error) {
			logDebug(`transcript_path check failed: ${formatError(error)}`);
		}
	}
	const sessionId = typeof payload.session_id === "string" ? payload.session_id : "";
	const codexHome = process.env.CODEX_HOME || join(process.env.USERPROFILE || process.env.HOME || "", ".codex");
	const found = findRolloutBySessionId(sessionId, codexHome);
	logDebug(`fallback session lookup session=${sessionId} codexHome=${codexHome} found=${found ?? "null"}`);
	return found;
}

/**
 * 为 SessionStart 构造带 devflow session_id 的 additionalContext。
 *
 * 会话启动时输出一次，供模型调用 context_usage 时作为 session_id 参数回传。
 *
 * @param {Record<string, unknown>} payload hook 输入。
 * @returns {{hookSpecificOutput: {hookEventName: string, additionalContext: string}} | null} Codex hook 输出。
 */
function buildSessionStartContext(payload) {
	if (payload?.hook_event_name !== "SessionStart") return null;
	const sessionId = typeof payload.session_id === "string" ? payload.session_id.trim() : "";
	if (!sessionId) return null;
	return {
		hookSpecificOutput: {
			hookEventName: "SessionStart",
			additionalContext: `devflow session_id: ${sessionId}；调用 context_usage 工具时作为 session_id 参数传入。`,
		},
	};
}

/**
 * hook 入口。
 *
 * @returns {void}
 */
function main() {
	logDebug(
		`hook start stateDir=${stateDir} execPath=${process.execPath} cwd=${process.cwd()} argv=${process.argv.slice(1).join(",")}`,
	);
	let raw = "";
	try {
		raw = readFileSync(0, "utf8");
	} catch (error) {
		logDebug(`stdin read failed: ${formatError(error)}`);
		return;
	}
	if (!raw.trim()) {
		logDebug("empty stdin; exit");
		return;
	}
	let payload;
	try {
		payload = JSON.parse(raw);
	} catch (error) {
		logDebug(`invalid stdin JSON length=${raw.length}: ${formatError(error)}`);
		return;
	}
	logDebug(
		`parsed hook event=${payload?.hook_event_name ?? "null"} session=${payload?.session_id ?? "null"} transcript=${payload?.transcript_path ?? "null"}`,
	);
	const sessionContext = buildSessionStartContext(payload);
	if (sessionContext) {
		process.stdout.write(`${JSON.stringify(sessionContext)}\n`);
		logDebug("emitted SessionStart session_id additionalContext");
	}
	const transcriptPath = resolveTranscriptPath(payload);
	if (!transcriptPath) {
		logDebug("transcript not found; exit");
		return;
	}
	let latest;
	try {
		latest = readLatestTokenCount(transcriptPath);
	} catch (error) {
		logDebug(`readLatestTokenCount failed: ${formatError(error)}`);
		return;
	}
	if (!latest) {
		logDebug("no token_count event in transcript; exit");
		return;
	}
	try {
		writeSnapshot(stateDir, buildSnapshot(payload, latest, transcriptPath));
		logDebug(`snapshot written tokens=${latest.tokens} window=${latest.contextWindow} percent=${latest.percent}`);
	} catch (error) {
		logDebug(`writeSnapshot failed: ${formatError(error)}`);
	}
}

try {
	main();
} catch (error) {
	logDebug(`fatal: ${formatError(error)}`);
	if (process.env.DEVFLOW_CODEX_DEBUG) {
		process.stderr.write(`devflow codex context hook: ${error?.message ?? error}\n`);
	}
	process.exitCode = 0;
}
