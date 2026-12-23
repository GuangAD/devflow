/**
 * devflow Codex rollout 上下文读数共享解析模块（零外部依赖）。
 *
 * 按需从 Codex rollout JSONL 文件尾部向前分块读取最新 `token_count` 事件，
 * 计算与 pi 扩展一致的原始占比 `tokens / context_window`，同时提供 Codex
 * 状态栏扣除 12000 基线后的有效窗口占比供对照。
 */
import {
	appendFileSync,
	closeSync,
	existsSync,
	fstatSync,
	mkdirSync,
	openSync,
	readdirSync,
	readSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** 适配器诊断日志单文件轮转上限（2 MB）与备份数。 */
const ADAPTER_MAX_LOG_BYTES = 2 * 1024 * 1024;
const ADAPTER_MAX_LOG_BACKUPS = 3;

/** Codex 状态栏扣除系统提示与固定工具说明的基线 token 数。 */
export const CODEX_BASELINE_TOKENS = 12000;

/**
 * 判断值是否为有限数字。
 *
 * @param {unknown} value 待检查值。
 * @returns {boolean} 是否为有限数字。
 */
function isFiniteNumber(value) {
	return typeof value === "number" && Number.isFinite(value);
}

/**
 * 计算原始上下文占比与 Codex 状态栏口径的已用百分比。
 *
 * @param {number} tokens 最新 `last_token_usage.total_tokens`。
 * @param {number} contextWindow 模型上下文窗口大小。
 * @returns {{ percent: number, codexStatusLineUsedPercent: number }} 双口径百分比。
 */
export function computeContextPercentages(tokens, contextWindow) {
	const percent = (tokens / contextWindow) * 100;
	let codexUsedPercent;
	if (contextWindow <= CODEX_BASELINE_TOKENS) {
		codexUsedPercent = 100;
	} else {
		const effectiveWindow = contextWindow - CODEX_BASELINE_TOKENS;
		const used = Math.max(tokens - CODEX_BASELINE_TOKENS, 0);
		const remaining = Math.max(effectiveWindow - used, 0);
		const remainingPercent = Math.min(100, Math.max(0, Math.round((remaining / effectiveWindow) * 100)));
		codexUsedPercent = 100 - remainingPercent;
	}
	return { percent, codexStatusLineUsedPercent: codexUsedPercent };
}

/**
 * 从 rollout JSONL 文本片段中倒序提取最后一条有效 `token_count` 事件。
 *
 * @param {string} text rollout 文本或尾部片段。
 * @param {{ partialFirstLine?: boolean }} [options] 首行是否可能被截断。
 * @returns {{ tokens: number, contextWindow: number, percent: number, codexStatusLineUsedPercent: number } | null} 最新读数。
 */
export function extractLatestTokenCount(text, options = {}) {
	const lines = text.split("\n");
	const start = options.partialFirstLine ? 1 : 0;
	for (let index = lines.length - 1; index >= start; index -= 1) {
		const line = lines[index].trim();
		if (!line || !line.includes('"token_count"')) continue;
		let entry;
		try {
			entry = JSON.parse(line);
		} catch {
			continue;
		}
		if (entry?.type !== "event_msg" || entry?.payload?.type !== "token_count") continue;
		const info = entry.payload.info;
		const tokens = info?.last_token_usage?.total_tokens;
		const contextWindow = info?.model_context_window;
		if (!isFiniteNumber(tokens) || tokens < 0) continue;
		if (!isFiniteNumber(contextWindow) || contextWindow <= 0) continue;
		const percentages = computeContextPercentages(tokens, contextWindow);
		return {
			tokens,
			contextWindow,
			percent: percentages.percent,
			codexStatusLineUsedPercent: percentages.codexStatusLineUsedPercent,
		};
	}
	return null;
}

/**
 * 从 rollout JSONL 文件尾部向前分块读取，找到最新 `token_count` 即停止。
 *
 * @param {string} filePath rollout 文件路径。
 * @param {{ chunkSize?: number }} [options] 首次读取块大小（默认 256 KB）。
 * @returns {{ tokens: number, contextWindow: number, percent: number, codexStatusLineUsedPercent: number } | null} 最新读数。
 */
export function readLatestTokenCount(filePath, options = {}) {
	const chunkSize = options.chunkSize ?? 256 * 1024;
	const fd = openSync(filePath, "r");
	try {
		const size = fstatSync(fd).size;
		let position = size;
		let buffer = Buffer.alloc(0);
		while (position > 0) {
			const length = Math.min(position, Math.max(chunkSize, buffer.length || chunkSize));
			position -= length;
			const chunk = Buffer.alloc(length);
			readSync(fd, chunk, 0, length, position);
			buffer = Buffer.concat([chunk, buffer]);
			const parsed = extractLatestTokenCount(buffer.toString("utf8"), {
				partialFirstLine: position > 0,
			});
			if (parsed) return parsed;
		}
		return null;
	} finally {
		closeSync(fd);
	}
}

/**
 * 在 Codex 会话目录中按 `sessionId` 查找 rollout `.jsonl` 文件。
 *
 * @param {string} sessionId 会话标识。
 * @param {string} codexHome Codex 配置根目录。
 * @returns {string | null} 找到的 rollout 文件路径。
 */
export function findRolloutBySessionId(sessionId, codexHome) {
	if (!sessionId || !codexHome) return null;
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
			else if (entry.isFile() && entry.name.includes(sessionId) && entry.name.endsWith(".jsonl")) {
				return fullPath;
			}
		}
	}
	return null;
}

/**
 * 在 Codex 会话目录中查找最近修改的 rollout `.jsonl` 文件（未传 `session_id` 时的兜底）。
 *
 * @param {string} codexHome Codex 配置根目录。
 * @returns {string | null} 最新 mtime 的 rollout 文件路径。
 */
export function findLatestRollout(codexHome) {
	if (!codexHome) return null;
	const sessionsDir = join(codexHome, "sessions");
	if (!existsSync(sessionsDir)) return null;
	let latestPath = null;
	let latestMtime = -1;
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
			if (entry.isDirectory()) {
				stack.push(fullPath);
			} else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
				try {
					const mtime = statSync(fullPath).mtimeMs;
					if (mtime > latestMtime) {
						latestMtime = mtime;
						latestPath = fullPath;
					}
				} catch {
					// 忽略并发消失的文件。
				}
			}
		}
	}
	return latestPath;
}

/** 格式化带本机时区偏移的 ISO 8601 时间戳（供适配器诊断日志使用）。 */
function formatAdapterIso(date = new Date()) {
	const pad = (value) => String(value).padStart(2, "0");
	const offsetMinutes = -date.getTimezoneOffset();
	const sign = offsetMinutes >= 0 ? "+" : "-";
	const absOffset = Math.abs(offsetMinutes);
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
		`${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`
	);
}

/**
 * 将 Codex 适配器静默吞掉的错误追加到统一诊断日志（`~/.agents/devflow/logs/codex-adapter.jsonl`）。
 *
 * 与 CLI 日志共享 `DEVFLOW_LOG_DIR` 覆盖约定，内部全量兜底，绝不阻塞 Codex 主流程。
 *
 * @param {string} source 来源模块（`session-hook` / `context-mcp`）。
 * @param {string} stage 发生错误的阶段标识。
 * @param {unknown} error 捕获到的异常对象。
 * @param {Record<string, unknown>} [details] 可选排查上下文。
 * @returns {void}
 */
export function logAdapterError(source, stage, error, details = {}) {
	try {
		const logDir =
			process.env.DEVFLOW_LOG_DIR && process.env.DEVFLOW_LOG_DIR.trim()
				? resolve(process.env.DEVFLOW_LOG_DIR.trim())
				: join(homedir(), ".agents", "devflow", "logs");
		mkdirSync(logDir, { recursive: true });
		const filePath = join(logDir, "codex-adapter.jsonl");

		if (existsSync(filePath) && statSync(filePath).size >= ADAPTER_MAX_LOG_BYTES) {
			const base = filePath.replace(/\.jsonl$/i, "");
			for (let idx = ADAPTER_MAX_LOG_BACKUPS; idx >= 1; idx -= 1) {
				const target = `${base}.${idx}.jsonl`;
				const src = idx === 1 ? filePath : `${base}.${idx - 1}.jsonl`;
				if (!existsSync(src)) continue;
				try {
					if (idx === ADAPTER_MAX_LOG_BACKUPS && existsSync(target)) rmSync(target, { force: true });
					renameSync(src, target);
				} catch {
					// 忽略瞬时文件锁，保证后续仍可追加写入当条日志。
				}
			}
		}

		const entry = {
			time: formatAdapterIso(),
			pid: process.pid,
			channel: "codex-adapter",
			level: "error",
			kind: "adapter-error",
			source,
			stage,
			message: error instanceof Error ? error.message : String(error),
			stack: error instanceof Error ? error.stack ?? null : null,
			details,
		};
		appendFileSync(filePath, `${JSON.stringify(entry)}\n`, "utf8");
	} catch {
		// 诊断日志写盘失败时静默忽略，确保绝不影响 Codex 运行。
	}
}
