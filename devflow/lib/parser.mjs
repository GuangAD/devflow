/**
 * devflow 文档解析、LF 归一化哈希与依赖图校验模块。
 *
 * 纯函数实现，无外部依赖、无文件系统副作用，供状态机、门控与渲染模块复用。
 */
import { createHash } from "node:crypto";

/** 允许的任务类型集合。 */
export const TASK_TYPES = new Set(["delivery", "support"]);

/** 允许的任务风险档位集合。 */
export const TASK_RISKS = new Set(["low", "medium", "high"]);

/** 风险档位中文别名到规范英文值的映射。 */
const RISK_ALIASES = new Map([
	["低", "low"],
	["普通", "medium"],
	["中", "medium"],
	["高", "high"],
	["low", "low"],
	["medium", "medium"],
	["high", "high"],
]);

/** 任务类型中文别名到规范英文值的映射。 */
const TYPE_ALIASES = new Map([
	["交付", "delivery"],
	["交付任务", "delivery"],
	["支撑", "support"],
	["支撑任务", "support"],
	["delivery", "delivery"],
	["support", "support"],
]);

/**
 * 将文本中的换行符统一归一化为 LF，消除 Windows CRLF 导致的哈希漂移。
 *
 * @param {string} text 原始文本。
 * @returns {string} LF 归一化后的文本。
 */
export function normalizeLf(text) {
	return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/**
 * 计算文本经 LF 归一化后的 SHA-256 十六进制摘要。
 *
 * @param {string} text 待哈希文本。
 * @returns {string} 64 位小写 SHA-256 十六进制字符串。
 */
export function sha256Lf(text) {
	return createHash("sha256").update(normalizeLf(text), "utf8").digest("hex");
}

/**
 * 去除字符串首尾成对单引号或双引号。
 *
 * @param {string} raw 原始标量文本。
 * @returns {string} 去除外层引号后的字符串。
 */
function stripQuotes(raw) {
	const trimmed = raw.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

/**
 * 解析内联方括号数组（如 `[AC-1, AC-2]` 或 `[]`）。
 *
 * @param {string} raw 方括号包裹的文本。
 * @returns {string[]} 解析出的非空字符串列表。
 */
function parseInlineArray(raw) {
	const inner = raw.slice(1, -1).trim();
	if (!inner) return [];
	return inner
		.split(",")
		.map((item) => stripQuotes(item))
		.filter(Boolean);
}

/**
 * 解析文档顶部的轻量 YAML 风格 frontmatter（支持标量、内联数组与多行短横线列表）。
 *
 * @param {string} text Markdown 全文。
 * @returns {{ valid: boolean, data: Record<string, string | string[]>, body: string }} 解析结果。
 */
export function parseFrontmatter(text) {
	const normalized = normalizeLf(text);
	const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
	if (!match) return { valid: false, data: {}, body: normalized };

	const data = {};
	const lines = match[1].split("\n");
	let activeListKey = null;

	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;

		if (activeListKey && /^\s*-\s+(.+)$/.test(line)) {
			const itemMatch = line.match(/^\s*-\s+(.+)$/);
			if (itemMatch) data[activeListKey].push(stripQuotes(itemMatch[1]));
			continue;
		}

		activeListKey = null;
		const fieldMatch = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
		if (!fieldMatch) continue;

		const key = fieldMatch[1].trim();
		const value = fieldMatch[2].trim();
		if (value === "") {
			data[key] = [];
			activeListKey = key;
		} else if (value.startsWith("[") && value.endsWith("]")) {
			data[key] = parseInlineArray(value);
		} else {
			data[key] = stripQuotes(value);
		}
	}

	const body = normalized.slice(match[0].length);
	return { valid: true, data, body };
}

/**
 * 提取指定 Markdown 标题到下一个同级或更高级标题之间的正文。
 *
 * @param {string} text Markdown 文本。
 * @param {RegExp} headingPattern 匹配目标标题行的正则。
 * @returns {string | null} 节正文；标题不存在时返回 null。
 */
export function extractSectionBody(text, headingPattern) {
	const normalized = normalizeLf(text);
	const match = headingPattern.exec(normalized);
	if (!match) return null;
	const rest = normalized.slice(match.index + match[0].length);
	const level = match[0].match(/^#+/)[0].length;
	const nextHeading = rest.search(new RegExp(`^#{1,${level}}\\s+`, "m"));
	return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
}

/**
 * 解析 `requirements.md` 中的全部 AC 标题并校验唯一性。
 *
 * @param {string} text `requirements.md` 全文。
 * @returns {{ acIds: string[], items: Array<{ id: string, title: string, mode: string }>, errors: string[] }} 解析结果。
 */
export function parseRequirements(text) {
	const normalized = normalizeLf(text);
	const errors = [];
	const acIds = [];
	const items = [];
	const headings = [...normalized.matchAll(/^###\s+(AC-\d+)\b(.*)$/gim)];

	for (let index = 0; index < headings.length; index += 1) {
		const heading = headings[index];
		const id = heading[1].toUpperCase();
		const title = heading[2].trim();
		const end = index + 1 < headings.length ? headings[index + 1].index : normalized.length;
		const body = normalized.slice(heading.index + heading[0].length, end);

		if (acIds.includes(id)) {
			errors.push(`AC ${id} 重复定义`);
			continue;
		}
		acIds.push(id);

		const modeMatch = body.match(/^\s*-\s*\*{0,2}验证属性\*{0,2}\s*[:：]\s*(.+)$/m);
		const rawMode = modeMatch ? modeMatch[1].trim() : "";
		const mode = /人工|主观|外部/.test(rawMode) ? "manual" : "automated";
		items.push({ id, title, mode });
	}

	if (acIds.length === 0) {
		errors.push("requirements.md 未定义任何 ### AC-<编号> 验收标准");
	}

	return { acIds, items, errors };
}

/**
 * 规范化 frontmatter 字段为字符串数组。
 *
 * @param {string | string[] | undefined} value 字段原始值。
 * @returns {string[]} 规范化后的字符串数组。
 */
function toStringArray(value) {
	if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (!trimmed || trimmed === "无" || trimmed.toLowerCase() === "none") return [];
		return trimmed
			.split(/[,，\s]+/)
			.map((item) => item.trim())
			.filter(Boolean);
	}
	return [];
}

/**
 * 解析并校验单个任务契约文件 `tasks/Tn.md`（结构化 frontmatter 为唯一元数据真源）。
 *
 * @param {string} fileName 文件名（如 `T1.md`）。
 * @param {string} text 任务契约全文。
 * @returns {{ task: object | null, errors: string[] }} 解析出的任务元数据与错误列表。
 */
export function parseTaskContract(fileName, text) {
	const errors = [];
	const expectedId = fileName.replace(/\.md$/i, "");
	const { valid, data, body } = parseFrontmatter(text);

	if (!valid) {
		errors.push(`tasks/${fileName} 缺少合法 frontmatter 元数据`);
		return { task: null, errors };
	}

	const id = typeof data.id === "string" ? data.id.trim() : "";
	if (!id) errors.push(`tasks/${fileName} frontmatter 缺少 id`);
	else if (id !== expectedId) errors.push(`tasks/${fileName} 的 id (${id}) 与文件名 (${expectedId}) 不一致`);

	const title = typeof data.title === "string" ? data.title.trim() : "";
	if (!title) errors.push(`tasks/${fileName} frontmatter 缺少 title`);

	const rawType = typeof data.type === "string" ? data.type.trim().toLowerCase() : "";
	const type = TYPE_ALIASES.get(rawType) ?? "";
	if (!TASK_TYPES.has(type)) {
		errors.push(`tasks/${fileName} 的 type 无效：${rawType || "缺失"}（应为 delivery 或 support）`);
	}

	const rawRisk = typeof data.risk === "string" ? data.risk.trim().toLowerCase() : "";
	const risk = RISK_ALIASES.get(rawRisk) ?? "";
	if (!TASK_RISKS.has(risk)) {
		errors.push(`tasks/${fileName} 的 risk 无效：${rawRisk || "缺失"}（应为 low / medium / high）`);
	}

	const ac = toStringArray(data.ac).map((item) => item.toUpperCase());
	for (const acId of ac) {
		if (!/^AC-\d+$/.test(acId)) errors.push(`tasks/${fileName} 包含非法 AC 编号：${acId}`);
	}
	if (type === "delivery" && ac.length === 0) {
		errors.push(`tasks/${fileName} 为交付任务，必须声明至少一条承接 AC`);
	}

	const dependsOn = toStringArray(data.depends_on);
	for (const dep of dependsOn) {
		if (!/^T\d+$/.test(dep)) errors.push(`tasks/${fileName} 包含非法 depends_on：${dep}`);
	}

	const verifyCmd = typeof data.verify_cmd === "string" ? data.verify_cmd.trim() : "";
	if (!verifyCmd) errors.push(`tasks/${fileName} frontmatter 缺少 verify_cmd`);

	const seam = typeof data.seam === "string" ? data.seam.trim() : "";
	if (!body.trim()) errors.push(`tasks/${fileName} 正文为空`);

	const task = {
		id: id || expectedId,
		fileName,
		title,
		type: type || "delivery",
		ac,
		dependsOn,
		risk: risk || "medium",
		seam,
		verifyCmd,
	};
	return { task, errors };
}

/**
 * 判断 `plan.md` 是否真正引用了 `spec.md` 作为生效契约，避免把「无需 spec.md」误判为引用。
 *
 * @param {string} planText `plan.md` 全文。
 * @returns {boolean} 是否正向引用了 `spec.md`。
 */
export function detectSpecReference(planText) {
	const normalized = normalizeLf(planText);
	const lines = normalized.split("\n");
	const negationPattern = /(?:无需|不需要|不创建|不拆|没有|无独立|无|省略|不适用)[^。\n；;，,]{0,12}`?(?:\.\/)?spec\.md`?/i;
	const positivePattern =
		/\]\(\s*(?:\.\/)?spec\.md(?:#[^)]+)?\s*\)|(?:契约|接口|数据结构|定义|详见|参见|见|引用|spec)\s*[:：]?\s*`?(?:\.\/)?spec\.md`?/i;

	for (const line of lines) {
		if (!line.includes("spec.md")) continue;
		if (negationPattern.test(line)) continue;
		if (positivePattern.test(line)) return true;
	}
	return false;
}

/**
 * 校验可选 `spec.md` 的必需章节且各节非空。
 *
 * @param {string} text `spec.md` 全文。
 * @returns {string[]} 错误列表。
 */
export function validateSpecContract(text) {
	const errors = [];
	if (!text.trim()) {
		errors.push("spec.md 不能为空");
		return errors;
	}
	const required = [
		["适用范围", /^##\s+(?:\d+\.\s*)?适用范围\s*$/m],
		["共享数据结构", /^##\s+(?:\d+\.\s*)?共享数据结构\s*$/m],
		["跨模块接口契约", /^##\s+(?:\d+\.\s*)?跨模块接口契约\s*$/m],
		["兼容与演进", /^##\s+(?:\d+\.\s*)?兼容与演进\s*$/m],
	];
	for (const [label, pattern] of required) {
		const body = extractSectionBody(text, pattern);
		if (body === null) errors.push(`spec.md 缺少「${label}」`);
		else if (!body) errors.push(`spec.md 的「${label}」为空`);
	}
	return errors;
}

/**
 * 校验任务 DAG 完整性与 AC 双向追溯（无缺失依赖、无自依赖、无环、每条 AC 均有交付任务承接）。
 *
 * @param {Map<string, { id: string, type: string, ac: string[], dependsOn: string[] }>} tasksMap 任务映射。
 * @param {string[]} acIds `requirements.md` 中定义的 AC 列表。
 * @returns {{ errors: string[], acToTasks: Map<string, string[]> }} 校验错误与 AC 映射。
 */
export function validateTaskGraph(tasksMap, acIds) {
	const errors = [];
	const acSet = new Set(acIds);
	const acToTasks = new Map();

	if (tasksMap.size === 0) {
		errors.push("tasks/ 未定义任何任务契约");
		return { errors, acToTasks };
	}

	for (const [taskId, task] of tasksMap) {
		for (const dep of task.dependsOn) {
			if (dep === taskId) errors.push(`任务 ${taskId} 依赖自身`);
			else if (!tasksMap.has(dep)) errors.push(`任务 ${taskId} 的前置依赖 ${dep} 不存在`);
		}
		for (const acId of task.ac) {
			if (!acSet.has(acId)) errors.push(`任务 ${taskId} 引用了未定义 ${acId}`);
			else {
				const list = acToTasks.get(acId) ?? [];
				list.push(taskId);
				acToTasks.set(acId, list);
			}
		}
	}

	for (const acId of acIds) {
		if (!acToTasks.has(acId)) errors.push(`${acId} 未被任何任务承接`);
	}

	const visiting = new Set();
	const visited = new Set();
	const cycleReported = new Set();

	/** 深度优先检测有向依赖环。 */
	function visit(taskId, stack) {
		if (visiting.has(taskId)) {
			const startIdx = stack.indexOf(taskId);
			const cycle = [...stack.slice(startIdx), taskId].join(" -> ");
			if (!cycleReported.has(cycle)) {
				cycleReported.add(cycle);
				errors.push(`任务依赖存在循环：${cycle}`);
			}
			return;
		}
		if (visited.has(taskId) || !tasksMap.has(taskId)) return;
		visiting.add(taskId);
		for (const dep of tasksMap.get(taskId).dependsOn) {
			visit(dep, [...stack, taskId]);
		}
		visiting.delete(taskId);
		visited.add(taskId);
	}

	for (const taskId of tasksMap.keys()) visit(taskId, []);
	return { errors, acToTasks };
}

/**
 * 按数字序号比较任务 ID（保证 T2 排在 T10 前面）。
 *
 * @param {string} a 任务 ID。
 * @param {string} b 任务 ID。
 * @returns {number} 排序比较值。
 */
export function compareTaskIds(a, b) {
	const numA = Number.parseInt(a.replace(/^T/i, ""), 10);
	const numB = Number.parseInt(b.replace(/^T/i, ""), 10);
	if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) return numA - numB;
	return a.localeCompare(b);
}

/**
 * 结合任务依赖图与执行状态计算当前可开工任务集。
 *
 * @param {Map<string, { id: string, dependsOn: string[] }>} tasksMap 任务契约映射。
 * @param {Record<string, { status: string }>} taskStates `state.json` 中的任务状态。
 * @returns {{ ready: string[], inProgress: string[], done: string[], blocked: Array<{ id: string, waitingOn: string[] }> }} 任务分类结果。
 */
export function computeReadyTasks(tasksMap, taskStates = {}) {
	const ready = [];
	const inProgress = [];
	const done = [];
	const blocked = [];

	const orderedIds = [...tasksMap.keys()].sort(compareTaskIds);
	for (const id of orderedIds) {
		const status = taskStates[id]?.status ?? "pending";
		if (status === "done") {
			done.push(id);
			continue;
		}
		if (status === "in_progress") {
			inProgress.push(id);
			continue;
		}
		const waitingOn = tasksMap.get(id).dependsOn.filter((dep) => taskStates[dep]?.status !== "done");
		if (waitingOn.length === 0) ready.push(id);
		else blocked.push({ id, waitingOn });
	}
	return { ready, inProgress, done, blocked };
}

/**
 * 解析 `manual-test.md` 中的人工测试勾选项及其关联 AC。
 *
 * 识别格式如 `- [ ] **M1 标题**（关联：AC-1, AC-2）` 或 `- [x] M2 标题 (AC-3)`。
 *
 * @param {string} text `manual-test.md` 全文。
 * @returns {{ items: Array<{ id: string, checked: boolean, acIds: string[], line: string }>, uncheckedByAc: Map<string, string[]>, checkedByAc: Map<string, string[]> }} 解析结果。
 */
export function parseManualTest(text) {
	const normalized = normalizeLf(text);
	const items = [];
	const uncheckedByAc = new Map();
	const checkedByAc = new Map();
	let autoIndex = 0;

	const lines = normalized.split("\n");
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		const boxMatch = line.match(/^\s*-\s+\[([ xX])\]\s+(.+)$/);
		if (!boxMatch) continue;
		const checked = boxMatch[1].toLowerCase() === "x";
		const content = boxMatch[2].trim();
		autoIndex += 1;
		const idMatch = content.match(/\b(M\d+)\b/i);
		const id = idMatch ? idMatch[1].toUpperCase() : `M${autoIndex}`;

		// 聚合本行及其紧邻缩进子行（如 `  - **关联**：AC-2`）中的 AC 引用
		const acMatches = [...content.matchAll(/\bAC-\d+\b/gi)].map((m) => m[0].toUpperCase());
		for (let j = i + 1; j < lines.length; j += 1) {
			const subLine = lines[j];
			if (!subLine.trim()) break;
			if (!/^(?:\s{2,}|\t)/.test(subLine)) break;
			if (/^\s*-\s+\[[ xX]\]\s+/.test(subLine)) break;
			for (const m of subLine.matchAll(/\bAC-\d+\b/gi)) {
				acMatches.push(m[0].toUpperCase());
			}
		}
		const acIds = [...new Set(acMatches)];
		items.push({ id, checked, acIds, line: content });

		for (const acId of acIds) {
			const bucket = checked ? checkedByAc : uncheckedByAc;
			const list = bucket.get(acId) ?? [];
			list.push(id);
			bucket.set(acId, list);
		}
	}

	return { items, uncheckedByAc, checkedByAc };
}
