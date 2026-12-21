/**
 * devflow Codex 上下文读数共享逻辑。
 *
 * 从 Codex rollout JSONL 的 `token_count` 事件读取最新上下文用量，并生成
 * hook 快照。零运行时依赖，只使用 Node 内置模块。
 *
 * 口径：`tokens / context_window` 的原始占比，与 pi 的 `context_usage` 一致；
 * Codex TUI 状态栏另外采用扣 12000 基线后的有效窗口百分比，这里同时算出
 * 该值供对照，但工具主读数使用原始占比。
 */
import { closeSync, fstatSync, mkdirSync, openSync, readSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Codex 状态栏用于扣除系统提示与固定工具说明的基线 token 数。 */
export const CODEX_BASELINE_TOKENS = 12000;

/**
 * 判断一个值是否为可用数字。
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
 * @param {number} contextWindow 当前模型的上下文窗口。
 * @returns {{percent: number, codexStatusLineUsedPercent: number}} 两种口径的百分比。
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
 * 从 JSONL 文本中解析最后一条可用 `token_count` 事件。
 *
 * @param {string} text rollout 文本或文本尾部片段。
 * @param {{ partialFirstLine?: boolean }} [options] 片段首行是否为被截断的半行。
 * @returns {{ tokens: number, contextWindow: number, percent: number, codexStatusLineUsedPercent: number } | null} 最新读数，找不到时为 null。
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
 * 从 rollout 文件尾部向前分块读取，找到最新 `token_count` 即停止。
 *
 * @param {string} filePath rollout JSONL 文件路径。
 * @param {{ chunkSize?: number }} [options] 首次读取块大小。
 * @returns {{ tokens: number, contextWindow: number, percent: number, codexStatusLineUsedPercent: number } | null} 最新读数，找不到时为 null。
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
 * 构造写入快照的会话读数。
 *
 * @param {Record<string, unknown>} payload Codex hook 输入。
 * @param {{ tokens: number, contextWindow: number, percent: number, codexStatusLineUsedPercent: number }} latest 最新 token_count 读数。
 * @param {string} transcriptPath 当前 rollout 文件路径。
 * @param {Date} [now] 当前时间。
 * @returns {Record<string, unknown>} 快照对象。
 */
export function buildSnapshot(payload, latest, transcriptPath, now = new Date()) {
	return {
		schema: 1,
		updated_at: now.toISOString(),
		source: "codex-hook",
		event: typeof payload.hook_event_name === "string" ? payload.hook_event_name : null,
		session_id: typeof payload.session_id === "string" ? payload.session_id : null,
		turn_id: typeof payload.turn_id === "string" ? payload.turn_id : null,
		cwd: typeof payload.cwd === "string" ? payload.cwd : null,
		transcript_path: transcriptPath,
		tokens: latest.tokens,
		context_window: latest.contextWindow,
		percent: latest.percent,
		codex_status_line_used_percent: latest.codexStatusLineUsedPercent,
	};
}

/**
 * 将会话 id 规范为安全文件名片段。
 *
 * @param {string} sessionId 会话 id。
 * @returns {string} 仅含字母、数字、点、下划线、连字符的文件名片段。
 */
export function sanitizeSessionId(sessionId) {
	return String(sessionId).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 200);
}

/**
 * 将快照原子写入最新文件与按会话隔离的文件。
 *
 * @param {string} stateDir 快照目录。
 * @param {Record<string, unknown>} snapshot 快照对象。
 * @returns {void}
 */
export function writeSnapshot(stateDir, snapshot) {
	const sessionsDir = join(stateDir, "sessions");
	mkdirSync(sessionsDir, { recursive: true });
	const text = `${JSON.stringify(snapshot, null, 2)}\n`;
	atomicWrite(join(stateDir, "latest.json"), text);
	if (typeof snapshot.session_id === "string" && snapshot.session_id) {
		const safeName = sanitizeSessionId(snapshot.session_id);
		atomicWrite(join(sessionsDir, `${safeName}.json`), text);
	}
}

/**
 * 通过临时文件 + rename 原子替换目标文件。
 *
 * @param {string} target 目标文件路径。
 * @param {string} text 文件内容。
 * @returns {void}
 */
function atomicWrite(target, text) {
	const tempPath = `${target}.${process.pid}.tmp`;
	writeFileSync(tempPath, text, "utf8");
	renameSync(tempPath, target);
}
