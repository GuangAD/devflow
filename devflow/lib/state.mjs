/**
 * devflow 机器真源 `state.json` 读写、原子落盘、本地时钟与旧版计划识别模块。
 */
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** 当前 `state.json` 结构版本号。 */
export const SCHEMA_VERSION = 1;

/** 合法的工作流阶段顺序集合。 */
export const PHASES = new Set([
	"draft-requirements",
	"awaiting-gate-1",
	"draft-plan",
	"awaiting-gate-2",
	"developing",
	"awaiting-gate-3",
	"accepted",
]);

/** Windows 上原子替换文件遇到瞬时文件锁时的最大重试次数。 */
const RENAME_MAX_RETRIES = 6;

/**
 * 格式化带本机时区偏移的 ISO 8601 时间戳（如 `2026-12-22T17:55:10+08:00`）。
 *
 * @param {Date} [date] 目标时间，默认为当前本机时间。
 * @returns {string} 带时区的 ISO 8601 字符串。
 */
export function formatLocalIso(date = new Date()) {
	const pad = (value) => String(value).padStart(2, "0");
	const offsetMinutes = -date.getTimezoneOffset();
	const sign = offsetMinutes >= 0 ? "+" : "-";
	const absOffset = Math.abs(offsetMinutes);
	const offsetHours = pad(Math.floor(absOffset / 60));
	const offsetMins = pad(absOffset % 60);
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
		`T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
		`${sign}${offsetHours}:${offsetMins}`
	);
}

/**
 * 格式化本地日期字符串 `YYYY-MM-DD`。
 *
 * @param {Date} [date] 目标时间。
 * @returns {string} 日期前缀。
 */
export function formatLocalDate(date = new Date()) {
	const pad = (value) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 计算两个 ISO 时间戳之间的非负毫秒差。
 *
 * @param {string | null | undefined} startIso 开始时间。
 * @param {string | null | undefined} endIso 结束时间。
 * @returns {number} 毫秒差；任一无效时返回 0。
 */
export function elapsedMs(startIso, endIso) {
	if (!startIso || !endIso) return 0;
	const start = Date.parse(startIso);
	const end = Date.parse(endIso);
	if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
	return Math.max(0, end - start);
}

/**
 * 同步/异步读取可选 UTF-8 文本文件；不存在时返回 null。
 *
 * @param {string} filePath 文件路径。
 * @returns {Promise<string | null>} 文件文本或 null。
 */
export async function readOptionalText(filePath) {
	try {
		return await readFile(filePath, "utf8");
	} catch (error) {
		if (error?.code === "ENOENT") return null;
		throw error;
	}
}

/**
 * 检查路径是否存在且为文件。
 *
 * @param {string} filePath 文件路径。
 * @returns {Promise<boolean>} 是否为已存在文件。
 */
export async function fileExists(filePath) {
	try {
		return (await stat(filePath)).isFile();
	} catch {
		return false;
	}
}

/**
 * 休眠指定毫秒数，供 Windows 文件重命名短暂退避使用。
 *
 * @param {number} ms 毫秒数。
 * @returns {Promise<void>}
 */
function sleep(ms) {
	return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/**
 * 通过临时文件 + 重命名原子写入文件，兼容 Windows 短暂 `EPERM`/`EBUSY` 锁定。
 *
 * @param {string} targetPath 目标路径。
 * @param {string} content UTF-8 文本内容。
 * @returns {Promise<void>}
 */
export async function atomicWriteFile(targetPath, content) {
	await mkdir(dirname(targetPath), { recursive: true });
	const tempPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
	await writeFile(tempPath, content, "utf8");
	try {
		for (let attempt = 0; attempt <= RENAME_MAX_RETRIES; attempt += 1) {
			try {
				await rename(tempPath, targetPath);
				return;
			} catch (error) {
				const retryable = error?.code === "EPERM" || error?.code === "EBUSY" || error?.code === "EACCES";
				if (!retryable || attempt === RENAME_MAX_RETRIES) throw error;
				await sleep(15 * (attempt + 1));
			}
		}
	} catch (error) {
		await rm(tempPath, { force: true }).catch(() => {});
		throw error;
	}
}

/**
 * 创建初始 `state.json` 对象，并启动门 1 计时。
 *
 * @param {{ slug: string, baseCommit: string | null, now?: Date }} options 初始化参数。
 * @returns {object} 初始状态对象。
 */
export function createInitialState({ slug, baseCommit = null, now = new Date() }) {
	const startedAt = formatLocalIso(now);
	return {
		schemaVersion: SCHEMA_VERSION,
		slug,
		phase: "draft-requirements",
		baseline: {
			commit: baseCommit,
			createdAt: startedAt,
		},
		approvals: {
			gate1: { status: "pending", requestedAt: null, approvedAt: null, hashes: {} },
			gate2: { status: "pending", requestedAt: null, approvedAt: null, planBaselineCommit: null, hashes: {} },
			gate3: { status: "pending", requestedAt: null, approvedAt: null },
		},
		timing: {
			phases: {
				gate1: { startedAt, endedAt: null, waitMs: 0, execMs: 0 },
				gate2: { startedAt: null, endedAt: null, waitMs: 0, execMs: 0 },
				developing: { startedAt: null, endedAt: null, waitMs: 0, execMs: 0 },
				finalVerify: { startedAt: null, endedAt: null, waitMs: 0, execMs: 0 },
				gate3: { startedAt: null, endedAt: null, waitMs: 0, execMs: 0 },
			},
		},
		tasks: {},
		finalVerify: {
			unit: null,
			e2e: null,
			e2eNotApplicableReason: null,
			reviews: {
				spec: null,
				standards: null,
			},
		},
		rulings: [],
	};
}

/**
 * 识别是否为未迁移的旧版 devflow 计划目录（仅有 v5 `run.md` 或 v4 `brief.md` 而无 `state.json`）。
 *
 * @param {string} planDir 计划目录。
 * @returns {Promise<{ isLegacy: boolean, kind: string | null, message: string | null }>} 识别结果。
 */
export async function detectLegacyPlan(planDir) {
	if (await fileExists(join(planDir, "state.json"))) {
		return { isLegacy: false, kind: null, message: null };
	}
	if (await fileExists(join(planDir, "run.md"))) {
		return {
			isLegacy: true,
			kind: "v5-run",
			message: "检测到旧版 v5 计划目录（含 run.md 但缺少 state.json）；v6 CLI 不做双轨状态兼容，请按旧流程收尾或新建 v6 计划。",
		};
	}
	if (await fileExists(join(planDir, "brief.md"))) {
		return {
			isLegacy: true,
			kind: "v4-brief",
			message: "检测到旧版 v4 计划目录（含 brief.md 但缺少 state.json）；请以只读历史参考，勿直接混用 v6 CLI。",
		};
	}
	return { isLegacy: false, kind: null, message: null };
}

/**
 * 读取并基础校验计划目录下的 `state.json`。
 *
 * @param {string} planDir 计划目录。
 * @returns {Promise<object | null>} 解析后的状态对象；不存在返回 null。
 */
export async function readState(planDir) {
	const raw = await readOptionalText(join(planDir, "state.json"));
	if (raw === null) return null;
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new Error(`state.json 不是合法 JSON：${error.message}`);
	}
	if (!parsed || typeof parsed !== "object") throw new Error("state.json 根节点必须为对象");
	if (parsed.schemaVersion !== SCHEMA_VERSION) {
		throw new Error(`不支持的 state.json schemaVersion：${parsed.schemaVersion}`);
	}
	if (!PHASES.has(parsed.phase)) {
		throw new Error(`state.json 包含非法 phase：${parsed.phase}`);
	}
	return parsed;
}

/**
 * 将状态对象原子写回 `<planDir>/state.json`。
 *
 * @param {string} planDir 计划目录。
 * @param {object} state 状态对象。
 * @returns {Promise<void>}
 */
export async function writeState(planDir, state) {
	const text = `${JSON.stringify(state, null, 2)}\n`;
	await atomicWriteFile(join(planDir, "state.json"), text);
}
