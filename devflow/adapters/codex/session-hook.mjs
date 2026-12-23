#!/usr/bin/env node
/**
 * devflow Codex 轻量 SessionStart hook（每会话仅触发一次，零高频写盘）。
 *
 * 职责：
 * 1. 向 Codex 输出一次 `additionalContext`，告知模型本会话的 `devflow session_id`；
 * 2. 将 `session_id -> transcript_path` 映射记录到 `<stateDir>/session-map.json`，
 *    并顺手清理超过 7 天的过期映射条目；
 * 3. 任何失败静默退出 0，绝不阻塞 Codex 主流程。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { logAdapterError } from "./rollout-usage.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const stateDir = process.env.DEVFLOW_CODEX_STATE_DIR || join(scriptDir, "state");

/** 会话映射保留天数（7 天），防止 `session-map.json` 无限增长。 */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 清理超过 TTL 的过期会话映射并写入当前会话记录。
 *
 * @param {string} targetStateDir 状态目录。
 * @param {{ sessionId: string, transcriptPath: string | null, cwd?: string | null }} entry 当前会话映射。
 * @param {number} [nowMs] 当前毫秒时间戳（便于测试注入）。
 * @returns {Record<string, { transcriptPath: string | null, cwd: string | null, updatedAt: number }>} 更新后的映射表。
 */
export function upsertSessionMap(targetStateDir, entry, nowMs = Date.now()) {
	const mapPath = join(targetStateDir, "session-map.json");
	let sessions = {};
	if (existsSync(mapPath)) {
		try {
			const parsed = JSON.parse(readFileSync(mapPath, "utf8"));
			if (parsed && typeof parsed.sessions === "object" && parsed.sessions !== null) {
				sessions = parsed.sessions;
			}
		} catch (error) {
			logAdapterError("session-hook", "read-session-map", error, { mapPath });
			sessions = {};
		}
	}

	const pruned = {};
	for (const [id, info] of Object.entries(sessions)) {
		const updatedAt = typeof info?.updatedAt === "number" ? info.updatedAt : 0;
		if (nowMs - updatedAt <= SESSION_TTL_MS) {
			pruned[id] = info;
		}
	}

	pruned[entry.sessionId] = {
		transcriptPath: entry.transcriptPath ?? null,
		cwd: entry.cwd ?? null,
		updatedAt: nowMs,
	};

	mkdirSync(targetStateDir, { recursive: true });
	const tempPath = `${mapPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
	writeFileSync(tempPath, `${JSON.stringify({ schema: 1, sessions: pruned }, null, 2)}\n`, "utf8");
	try {
		renameSync(tempPath, mapPath);
	} catch (error) {
		try {
			rmSync(tempPath, { force: true });
		} catch {
			// 忽略清理失败。
		}
		throw error;
	}
	return pruned;
}

/**
 * 构造 SessionStart 的 `additionalContext` 输出。
 *
 * @param {Record<string, unknown>} payload Codex hook 输入。
 * @returns {{ hookSpecificOutput: { hookEventName: string, additionalContext: string } } | null} 输出对象。
 */
export function buildSessionStartOutput(payload) {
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

/** hook 入口。 */
function main() {
	let raw = "";
	try {
		raw = readFileSync(0, "utf8");
	} catch (error) {
		logAdapterError("session-hook", "read-stdin", error);
		return;
	}
	if (!raw.trim()) return;

	let payload;
	try {
		payload = JSON.parse(raw);
	} catch (error) {
		logAdapterError("session-hook", "parse-stdin-json", error, { sample: raw.slice(0, 120) });
		return;
	}

	const output = buildSessionStartOutput(payload);
	if (output) {
		process.stdout.write(`${JSON.stringify(output)}\n`);
	}

	const sessionId = typeof payload.session_id === "string" ? payload.session_id.trim() : "";
	if (!sessionId) return;
	const transcriptPath = typeof payload.transcript_path === "string" && payload.transcript_path ? payload.transcript_path : null;
	const cwd = typeof payload.cwd === "string" ? payload.cwd : null;

	try {
		upsertSessionMap(stateDir, { sessionId, transcriptPath, cwd });
	} catch (error) {
		logAdapterError("session-hook", "upsert-session-map", error, { stateDir, sessionId });
	}
}

/**
 * 判断当前模块是否作为 CLI 入口直接执行（兼容相对路径与 Windows 盘符大小写）。
 *
 * @param {string} metaUrl 当前模块 `import.meta.url`。
 * @param {string | undefined} argv1 `process.argv[1]`。
 * @returns {boolean} 是否为直接执行。
 */
export function isDirectExecution(metaUrl, argv1) {
	if (!argv1) return false;
	const selfPath = resolve(fileURLToPath(metaUrl));
	const entryPath = resolve(argv1);
	return process.platform === "win32"
		? selfPath.toLowerCase() === entryPath.toLowerCase()
		: selfPath === entryPath;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
	try {
		main();
	} catch (error) {
		logAdapterError("session-hook", "uncaught-main", error);
		process.exitCode = 0;
	}
}
