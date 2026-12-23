/**
 * devflow 诊断错误日志模块（零外部依赖）。
 *
 * 默认写入用户级目录 `~/.agents/devflow/logs/`（可通过 `DEVFLOW_LOG_DIR` 覆盖），
 * 避免污染任何业务仓库的工作区与代码指纹；单文件超限自动轮转，所有写盘失败静默兜底，绝不阻塞主流程。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { formatLocalIso } from "./state.mjs";

/** 默认单日志文件轮转阈值（2 MB）。 */
export const DEFAULT_MAX_LOG_BYTES = 2 * 1024 * 1024;

/** 默认保留的历史轮转备份份数。 */
export const DEFAULT_MAX_LOG_BACKUPS = 3;

/** 允许的日志通道集合。 */
export const LOG_CHANNELS = new Set(["cli", "codex-adapter"]);

/**
 * 解析诊断日志目录路径（优先显式参数 -> `DEVFLOW_LOG_DIR` -> `~/.agents/devflow/logs`）。
 *
 * @param {string | null | undefined} [overrideDir] 可选目录覆盖。
 * @returns {string} 日志目录绝对路径。
 */
export function resolveLogDir(overrideDir = null) {
	if (overrideDir && String(overrideDir).trim()) return resolve(String(overrideDir).trim());
	if (process.env.DEVFLOW_LOG_DIR && process.env.DEVFLOW_LOG_DIR.trim()) {
		return resolve(process.env.DEVFLOW_LOG_DIR.trim());
	}
	return join(homedir(), ".agents", "devflow", "logs");
}

/**
 * 获取指定日志通道的当前 JSONL 文件路径。
 *
 * @param {string} [channel] 日志通道名（`cli` 或 `codex-adapter`）。
 * @param {{ logDir?: string | null }} [options] 可选目录覆盖。
 * @returns {string} 日志文件绝对路径。
 */
export function getLogFilePath(channel = "cli", options = {}) {
	const safeChannel = LOG_CHANNELS.has(channel) ? channel : "cli";
	return join(resolveLogDir(options.logDir), `${safeChannel}.jsonl`);
}

/**
 * 当单个日志文件体积达到上限时滚动轮转（`.jsonl` -> `.1.jsonl` -> `.2.jsonl` -> `.3.jsonl`）。
 *
 * @param {string} filePath 当前日志文件路径。
 * @param {number} [maxBytes] 轮转阈值字节数。
 * @param {number} [maxBackups] 最多保留的备份份数。
 * @returns {void}
 */
export function rotateLogFileIfNeeded(
	filePath,
	maxBytes = DEFAULT_MAX_LOG_BYTES,
	maxBackups = DEFAULT_MAX_LOG_BACKUPS,
) {
	if (!existsSync(filePath)) return;
	let size = 0;
	try {
		size = statSync(filePath).size;
	} catch {
		return;
	}
	if (size < maxBytes) return;

	const base = filePath.replace(/\.jsonl$/i, "");
	for (let idx = maxBackups; idx >= 1; idx -= 1) {
		const target = `${base}.${idx}.jsonl`;
		const source = idx === 1 ? filePath : `${base}.${idx - 1}.jsonl`;
		if (!existsSync(source)) continue;
		try {
			if (idx === maxBackups && existsSync(target)) {
				rmSync(target, { force: true });
			}
			renameSync(source, target);
		} catch {
			// 忽略 Windows 瞬时文件锁，下一次写入再尝试轮转。
		}
	}
}

/**
 * 向指定通道追加一条结构化 JSONL 诊断日志。
 *
 * 任何写盘异常均被内部吞掉并返回 `null`，保证日志系统永远不会中断 CLI 或适配器主流程。
 *
 * @param {string} channel 日志通道（`cli` / `codex-adapter`）。
 * @param {Record<string, unknown>} fields 日志内容字段。
 * @param {{ logDir?: string | null, maxBytes?: number, maxBackups?: number }} [options] 轮转与目录参数。
 * @returns {string | null} 实际写入的日志文件路径；写入失败时返回 null。
 */
export function appendLogRecord(channel, fields, options = {}) {
	try {
		const filePath = getLogFilePath(channel, { logDir: options.logDir });
		mkdirSync(resolveLogDir(options.logDir), { recursive: true });
		rotateLogFileIfNeeded(
			filePath,
			options.maxBytes ?? DEFAULT_MAX_LOG_BYTES,
			options.maxBackups ?? DEFAULT_MAX_LOG_BACKUPS,
		);
		const entry = {
			time: formatLocalIso(),
			pid: process.pid,
			channel: LOG_CHANNELS.has(channel) ? channel : "cli",
			...fields,
		};
		appendFileSync(filePath, `${JSON.stringify(entry)}\n`, "utf8");
		return filePath;
	} catch {
		return null;
	}
}

/**
 * 读取指定通道最近的若干条结构化诊断日志（当前文件不足时自动向前补读轮转备份）。
 *
 * @param {{ channel?: string, tail?: number, logDir?: string | null, maxBackups?: number }} [options] 读取参数。
 * @returns {{ channel: string, logFile: string, entries: Array<Record<string, unknown>> }} 日志读取结果。
 */
export function readRecentLogs({
	channel = "cli",
	tail = 20,
	logDir = null,
	maxBackups = DEFAULT_MAX_LOG_BACKUPS,
} = {}) {
	const safeChannel = LOG_CHANNELS.has(channel) ? channel : "cli";
	const limit = Math.max(1, Number.isFinite(tail) ? Math.floor(tail) : 20);
	const currentFile = getLogFilePath(safeChannel, { logDir });
	const base = currentFile.replace(/\.jsonl$/i, "");

	// 按从新到旧顺序收集：当前文件 -> .1 -> .2 -> ...
	const candidateFiles = [currentFile];
	for (let idx = 1; idx <= maxBackups; idx += 1) {
		candidateFiles.push(`${base}.${idx}.jsonl`);
	}

	const collectedNewestFirst = [];
	for (const file of candidateFiles) {
		if (!existsSync(file)) continue;
		let raw = "";
		try {
			raw = readFileSync(file, "utf8");
		} catch {
			continue;
		}
		const lines = raw.split(/\r?\n/).filter((line) => line.trim());
		for (let i = lines.length - 1; i >= 0; i -= 1) {
			try {
				collectedNewestFirst.push(JSON.parse(lines[i]));
			} catch {
				collectedNewestFirst.push({ raw: lines[i] });
			}
			if (collectedNewestFirst.length >= limit) break;
		}
		if (collectedNewestFirst.length >= limit) break;
	}

	return {
		channel: safeChannel,
		logFile: currentFile,
		entries: collectedNewestFirst.reverse(),
	};
}
