#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PHASES = new Set([
	"draft-requirements",
	"awaiting-gate-1",
	"draft-plan",
	"awaiting-gate-2",
	"developing",
	"awaiting-gate-3",
	"accepted",
]);
const REQUIRES_REQUIREMENTS_APPROVAL = new Set([
	"draft-plan",
	"awaiting-gate-2",
	"developing",
	"awaiting-gate-3",
	"accepted",
]);
const REQUIRES_PLAN_APPROVAL = new Set(["developing", "awaiting-gate-3", "accepted"]);
const REQUIRES_PLAN = new Set(["awaiting-gate-2", ...REQUIRES_PLAN_APPROVAL]);
const CHECKS_TRACEABILITY = new Set(["awaiting-gate-2", ...REQUIRES_PLAN_APPROVAL]);
const CHECKS_RESULTS = new Set(["awaiting-gate-3", "accepted"]);
const RESULT_STATUSES = new Set(["通过", "失败", "未验证", "本机不可达"]);

/** 读取文本文件；文件不存在时返回 null，其他读取错误继续抛出。 */
async function readOptional(path) {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (error?.code === "ENOENT") return null;
		throw error;
	}
}

/** 计算批准文件的 SHA-256，用于发现批准后的静默修改。 */
function hashText(text) {
	return createHash("sha256").update(text).digest("hex");
}

/** 计算门 2 批准物哈希：存在 spec.md 时一并纳入。 */
export function hashPlanApproval(planText, specText) {
	return hashText(specText ? `${planText}\n\n--- spec.md ---\n${specText}` : planText);
}

/** 解析 run.md 的简单 key: value frontmatter，不引入 YAML 运行时依赖。 */
function parseRun(text) {
	const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
	if (!match) return { fields: {}, valid: false };
	const fields = {};
	for (const line of match[1].split(/\r?\n/)) {
		const field = line.match(/^([a-z_]+):\s*(.*)$/);
		if (field) fields[field[1]] = field[2].trim();
	}
	return { fields, valid: true };
}

/** 从 requirements.md 提取 AC 标题并报告重复编号。 */
function parseAcceptanceCriteria(text, errors) {
	const ids = [];
	for (const match of text.matchAll(/^###\s+(AC-\d+)\b/gim)) {
		if (ids.includes(match[1])) errors.push(`AC ${match[1]} 重复定义`);
		else ids.push(match[1]);
	}
	return ids;
}

/** 从 plan.md 任务索引提取任务及 depends_on。 */
function parseTasks(text, pattern, tasks, errors) {
	const headings = [...text.matchAll(pattern)];
	for (let index = 0; index < headings.length; index += 1) {
		const heading = headings[index];
		const id = heading[1];
		const end = index + 1 < headings.length ? headings[index + 1].index : text.length;
		const body = text.slice(heading.index + heading[0].length, end);
		const dependencyLine = body.match(/^\s*-\s*depends_on\s*[:：]\s*(.+)$/im);
		const dependencies = dependencyLine ? [...dependencyLine[1].matchAll(/\bT\d+\b/g)].map((m) => m[0]) : [];
		if (tasks.has(id)) {
			const previous = tasks.get(id);
			if (JSON.stringify(previous) !== JSON.stringify(dependencies)) {
				errors.push(`任务 ${id} 在 plan 中的 depends_on 重复且不一致`);
			}
		} else {
			tasks.set(id, dependencies);
		}
	}
}

/** 从单个任务契约读取 depends_on。 */
function taskDependencies(text) {
	const dependencyLine = text.match(/^\s*-\s*depends_on\s*[:：]\s*(.+)$/im);
	return dependencyLine ? [...dependencyLine[1].matchAll(/\bT\d+\b/g)].map((match) => match[0]) : [];
}

/** 返回某个标题到下一个标题之间的正文，标题不存在时返回 null。 */
function sectionBody(text, headingPattern) {
	const match = headingPattern.exec(text);
	if (!match) return null;
	const rest = text.slice(match.index + match[0].length);
	const level = match[0].match(/^#+/)[0].length;
	const nextHeading = rest.search(new RegExp(`^#{2,${level}}\\s+`, "m"));
	return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
}

/** 校验任务契约文件包含模板必需章节，且命令与 Expected 非空。 */
function checkTaskContract(fileName, text, errors) {
	const required = [
		["交付目标", /^##\s+(?:\d+\.\s*)?交付目标\s*$/m],
		["上游与全局约束", /^##\s+(?:\d+\.\s*)?上游与全局约束\s*$/m],
		["涉及文件与修改边界", /^##\s+(?:\d+\.\s*)?涉及文件与修改边界\s*$/m],
		["接口与实现约束", /^##\s+(?:\d+\.\s*)?接口与实现约束\s*$/m],
		["验证步骤", /^##\s+(?:\d+\.\s*)?验证步骤\s*$/m],
		["命令", /^###\s+(?:\d+\.\s*)?命令\s*$/m],
		["Expected", /^###\s+(?:\d+\.\s*)?Expected\s*$/m],
		["完成条件", /^##\s+(?:\d+\.\s*)?完成条件\s*$/m],
	];
	for (const [label, pattern] of required) {
		if (!pattern.test(text)) errors.push(`tasks/${fileName} 缺少「${label}」`);
	}
	for (const [label, pattern] of required.filter(([name]) => name === "命令" || name === "Expected")) {
		const body = sectionBody(text, pattern);
		if (body === null) continue;
		const meaningful = body.split(/\r?\n/).some((line) => {
			const trimmed = line.trim();
			return trimmed && !trimmed.startsWith("```");
		});
		if (!meaningful) errors.push(`tasks/${fileName} 的「${label}」为空`);
	}
}

/** 校验 spec.md 的必需章节与各节非空。 */
function checkSpecContract(text, errors) {
	if (!text.trim()) {
		errors.push("spec.md 不能为空");
		return;
	}
	const required = [
		["适用范围", /^##\s+(?:\d+\.\s*)?适用范围\s*$/m],
		["共享数据结构", /^##\s+(?:\d+\.\s*)?共享数据结构\s*$/m],
		["跨模块接口契约", /^##\s+(?:\d+\.\s*)?跨模块接口契约\s*$/m],
		["兼容与演进", /^##\s+(?:\d+\.\s*)?兼容与演进\s*$/m],
	];
	for (const [label, pattern] of required) {
		if (!pattern.test(text)) {
			errors.push(`spec.md 缺少「${label}」`);
			continue;
		}
		const body = sectionBody(text, pattern);
		if (!body) errors.push(`spec.md 的「${label}」为空`);
	}
}

/** 读取 plan 任务索引与 tasks/Tn.md 任务契约，校验两者一一对应。 */
async function collectTasks(planDir, planText, phase, errors) {
	const planTasks = new Map();
	if (planText) parseTasks(planText, /^###\s+(T\d+)\b/gim, planTasks, errors);
	const requireContracts = REQUIRES_PLAN.has(phase);
	const fileTasks = new Map();
	const tasksDir = join(planDir, "tasks");
	let entries = [];
	try {
		entries = await readdir(tasksDir, { withFileTypes: true });
	} catch (error) {
		if (error?.code !== "ENOENT") throw error;
	}
	for (const entry of entries.filter((item) => item.isFile() && /^T\d+\.md$/.test(item.name)).sort((a, b) => a.name.localeCompare(b.name))) {
		const text = await readFile(join(tasksDir, entry.name), "utf8");
		const expectedId = entry.name.slice(0, -3);
		const heading = text.match(/^#\s+(T\d+)\b/im);
		if (!heading) errors.push(`tasks/${entry.name} 缺少 # ${expectedId} 任务标题`);
		else if (heading[1] !== expectedId) errors.push(`tasks/${entry.name} 的任务标题 ${heading[1]} 与文件名不一致`);
		fileTasks.set(expectedId, taskDependencies(text));
		if (requireContracts) checkTaskContract(entry.name, text, errors);
	}
	const tasks = new Map(planTasks);
	for (const [id, dependencies] of fileTasks) {
		if (planTasks.has(id)) {
			if (JSON.stringify(planTasks.get(id)) !== JSON.stringify(dependencies)) {
				errors.push(`任务 ${id} 在 plan 与任务文件中的 depends_on 不一致`);
			}
		} else {
			tasks.set(id, dependencies);
			if (planText) errors.push(`任务文件 tasks/${id}.md 未在 plan.md 任务索引中列出`);
		}
	}
	if (requireContracts && planText) {
		for (const id of planTasks.keys()) {
			if (!fileTasks.has(id)) errors.push(`任务 ${id} 缺少 tasks/${id}.md 任务契约`);
		}
	}
	return tasks;
}

/** 校验 AC 追溯表的双向引用，并返回 AC 到任务的映射。 */
function parseMappings(text, acceptanceIds, tasks, errors) {
	const mappings = new Map();
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim().startsWith("|")) continue;
		const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
		if (!cells[0]?.match(/^AC-\d+$/)) continue;
		const acId = cells[0];
		const taskIds = [...(cells[1] ?? "").matchAll(/\bT\d+\b/g)].map((match) => match[0]);
		if (!acceptanceIds.includes(acId)) errors.push(`追溯表引用了未定义 ${acId}`);
		if (taskIds.length === 0) errors.push(`${acId} 未映射任务`);
		mappings.set(acId, [...(mappings.get(acId) ?? []), ...taskIds]);
		for (const taskId of taskIds) {
			if (!tasks.has(taskId)) errors.push(`${acId} 映射到未定义任务 ${taskId}`);
		}
	}
	for (const acId of acceptanceIds) {
		if (!mappings.has(acId)) errors.push(`${acId} 未映射任务与验证方式`);
	}
	return mappings;
}

/** 检查依赖存在性、自依赖与 DAG 循环。 */
function checkDependencies(tasks, errors) {
	for (const [taskId, dependencies] of tasks) {
		for (const dependency of dependencies) {
			if (dependency === taskId) errors.push(`任务 ${taskId} 依赖自身`);
			if (!tasks.has(dependency)) errors.push(`任务 ${taskId} 的依赖 ${dependency} 不存在`);
		}
	}
	const visiting = new Set();
	const visited = new Set();
	function visit(taskId, path) {
		if (visiting.has(taskId)) {
			errors.push(`任务依赖存在循环：${[...path, taskId].join(" → ")}`);
			return;
		}
		if (visited.has(taskId) || !tasks.has(taskId)) return;
		visiting.add(taskId);
		for (const dependency of tasks.get(taskId)) visit(dependency, [...path, taskId]);
		visiting.delete(taskId);
		visited.add(taskId);
	}
	for (const taskId of tasks.keys()) visit(taskId, []);
}

/** 校验批准字段与文件当前哈希是否一致。 */
function checkApproval(fields, name, text, required, errors, actualHash = text ? hashText(text) : null) {
	const approvalKey = `${name}_approval`;
	const hashKey = `${name}_hash`;
	if (required && fields[approvalKey] !== "approved") {
		errors.push(`${approvalKey} 必须为 approved，当前为 ${fields[approvalKey] ?? "缺失"}`);
	}
	if (fields[approvalKey] === "approved") {
		if (!text) errors.push(`${approvalKey} 已批准但文件不存在`);
		else if (fields[hashKey] !== actualHash) {
			errors.push(`${hashKey} 与文件当前 SHA-256 不一致，批准已失效`);
		}
	}
}

/** 检查证据路径位于当前计划的 verification 内且真实存在。 */
async function checkEvidence(planDir, acId, rawPath, errors) {
	const evidence = rawPath.replace(/[`\s]/g, "");
	if (!evidence) {
		errors.push(`${acId} 标记通过但缺少证据`);
		return;
	}
	if (evidence.includes(".review")) {
		errors.push(`${acId} 的证据不得引用临时 .review/：${evidence}`);
		return;
	}
	if (!evidence.startsWith("verification/")) {
		errors.push(`${acId} 的证据必须位于 verification/：${evidence}`);
		return;
	}
	const target = resolve(planDir, evidence);
	const rel = relative(resolve(planDir), target);
	if (isAbsolute(evidence) || rel.startsWith("..") || isAbsolute(rel)) {
		errors.push(`${acId} 的证据路径越出计划目录：${evidence}`);
		return;
	}
	try {
		const info = await stat(target);
		if (!info.isFile()) errors.push(`${acId} 的证据不是文件：${evidence}`);
	} catch (error) {
		if (error?.code === "ENOENT") errors.push(`${acId} 的证据不存在：${evidence}`);
		else throw error;
	}
}

/** 校验人工测试行：未标记不适用时必须引用 manual-test.md 且文件存在。 */
async function checkManualTest(planDir, text, errors) {
	const row = text.split(/\r?\n/).find((line) => {
		if (!line.trim().startsWith("|")) return false;
		const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
		return cells[0] === "人工测试";
	});
	if (!row || row.includes("不适用")) return;
	if (!/manual-test\.md/.test(row)) {
		errors.push("人工测试行必须在证据列引用 manual-test.md；无人工项时写不适用并给理由");
		return;
	}
	const manual = await readOptional(join(planDir, "manual-test.md"));
	if (manual === null) errors.push("缺少 manual-test.md：人工测试未标记不适用时必须提供");
	else if (!manual.trim()) errors.push("manual-test.md 不能为空");
}

/** 校验门 3 实现说明：文件存在非空，且 result.md 引用它。 */
async function checkImplementation(planDir, resultText, errors) {
	const text = await readOptional(join(planDir, "implementation.md"));
	if (text === null) {
		errors.push("缺少 implementation.md：门 3 前必须生成实现说明");
		return;
	}
	if (!text.trim()) {
		errors.push("implementation.md 不能为空");
		return;
	}
	if (!resultText.includes("implementation.md")) {
		errors.push("result.md 必须引用 implementation.md");
	}
}

/** 校验门 3 耗时账：run.md 含阶段/任务耗时，result.md 含耗时摘要。 */
function checkTiming(runText, resultText, errors) {
	const text = runText ?? "";
	if (!text.includes("## 耗时账")) {
		errors.push("run.md 缺少耗时账：门 3 前必须记录阶段与任务耗时");
		return;
	}
	if (!text.includes("### 阶段耗时") || !text.includes("### 任务耗时")) {
		errors.push("run.md 耗时账必须同时包含阶段耗时与任务耗时");
	}
	if (!resultText || !resultText.includes("耗时摘要")) {
		errors.push("result.md 缺少耗时摘要");
	}
}

/** 校验 result.md 中每条 AC 的唯一结果与持久证据。 */
async function checkResults(planDir, text, acceptanceIds, errors) {
	if (!text) {
		errors.push("缺少 result.md，无法进入门 3 或 accepted");
		return;
	}
	const rows = new Map();
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim().startsWith("|")) continue;
		const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
		if (!cells[0]?.match(/^AC-\d+$/)) continue;
		const [acId, status, evidence = ""] = cells;
		if (rows.has(acId)) errors.push(`${acId} 在 result.md 中重复出现`);
		rows.set(acId, { status, evidence });
		if (!acceptanceIds.includes(acId)) errors.push(`result.md 引用了未定义 ${acId}`);
		if (!RESULT_STATUSES.has(status)) errors.push(`${acId} 的结果状态无效：${status || "空"}`);
		if (status === "通过") await checkEvidence(planDir, acId, evidence, errors);
	}
	for (const acId of acceptanceIds) {
		if (!rows.has(acId)) errors.push(`${acId} 缺少结果`);
	}
	await checkManualTest(planDir, text, errors);
	await checkImplementation(planDir, text, errors);
	const hasNonPass = [...rows.values()].some((row) => row.status !== "通过");
	// 只拦未加否定的「全部通过」断言；「全部完成」可能指任务，不当作 AC 结论。
	const claimsAllPassed = text.split(/\r?\n/).some((line) =>
		/全部通过/.test(line) && !/(未|非|不|没|尚未|并非|不是|没有)[^，。；\n]{0,6}全部通过/.test(line));
	if (hasNonPass && claimsAllPassed) {
		errors.push("存在未通过项时不得声称全部通过");
	}
}

/**
 * 检查一个标准路径计划目录。
 * 返回 { ok, errors, summary }，不修改任何文件。
 */
export async function checkWorkflow(planDir) {
	const dir = resolve(planDir);
	const errors = [];
	const [runText, requirementsText, planText, specText] = await Promise.all([
		readOptional(join(dir, "run.md")),
		readOptional(join(dir, "requirements.md")),
		readOptional(join(dir, "plan.md")),
		readOptional(join(dir, "spec.md")),
	]);
	if (!runText) errors.push("缺少 run.md");
	if (!requirementsText) errors.push("缺少 requirements.md");
	const { fields, valid } = runText ? parseRun(runText) : { fields: {}, valid: false };
	if (runText && !valid) errors.push("run.md 缺少合法 frontmatter");
	const phase = fields.phase ?? "缺失";
	if (!PHASES.has(phase)) errors.push(`phase 无效：${phase}`);
	if (!planText && REQUIRES_PLAN.has(phase)) errors.push(`phase ${phase} 缺少 plan.md`);
	const referencesSpec = Boolean(planText && planText.includes("spec.md"));
	if (REQUIRES_PLAN.has(phase)) {
		if (referencesSpec && !specText) errors.push("plan.md 引用了 spec.md，但缺少 spec.md");
		if (specText && !referencesSpec) errors.push("spec.md 存在但 plan.md 未引用它");
		if (specText) checkSpecContract(specText, errors);
	}

	const acceptanceIds = requirementsText ? parseAcceptanceCriteria(requirementsText, errors) : [];
	if (requirementsText && acceptanceIds.length === 0) errors.push("requirements.md 未定义任何 ### AC-<编号> 标题");
	checkApproval(fields, "requirements", requirementsText, REQUIRES_REQUIREMENTS_APPROVAL.has(phase), errors);
	checkApproval(fields, "plan", planText, REQUIRES_PLAN_APPROVAL.has(phase), errors, planText ? hashPlanApproval(planText, specText) : null);

	const tasks = planText ? await collectTasks(dir, planText, phase, errors) : new Map();
	if (CHECKS_TRACEABILITY.has(phase) && planText) {
		parseMappings(planText, acceptanceIds, tasks, errors);
		checkDependencies(tasks, errors);
		if (tasks.size === 0) errors.push("plan.md 与 tasks/ 未定义任何任务");
	}
	if (phase === "developing" && fields.current_task && fields.current_task !== "none" && !tasks.has(fields.current_task)) {
		errors.push(`current_task 指向未定义任务 ${fields.current_task}`);
	}
	if (CHECKS_RESULTS.has(phase)) {
		const resultText = await readOptional(join(dir, "result.md"));
		await checkResults(dir, resultText, acceptanceIds, errors);
		checkTiming(runText, resultText, errors);
	}
	return {
		ok: errors.length === 0,
		errors,
		summary: { phase, acceptanceCriteria: acceptanceIds.length, tasks: tasks.size },
	};
}

/** 输出批准物当前哈希，供门 1、门 2 批准后写入 run.md；plan_hash 含存在时的 spec.md。 */
async function printHashes(planDir) {
	const dir = resolve(planDir);
	const requirements = await readFile(join(dir, "requirements.md"), "utf8");
	console.log(`requirements_hash: ${hashText(requirements)}`);
	const plan = await readOptional(join(dir, "plan.md"));
	const spec = await readOptional(join(dir, "spec.md"));
	if (plan) console.log(`plan_hash: ${hashPlanApproval(plan, spec)}`);
}

/** CLI：默认只读检查；hash 子命令计算批准哈希。 */
async function main(args) {
	if (args[0] === "hash") {
		if (!args[1]) throw new Error("用法：workflow-check.mjs hash <计划目录>");
		await printHashes(args[1]);
		return 0;
	}
	if (!args[0]) throw new Error("用法：workflow-check.mjs <计划目录> | hash <计划目录>");
	const result = await checkWorkflow(args[0]);
	for (const error of result.errors) console.error(`ERROR ${error}`);
	const summary = `phase=${result.summary.phase} AC=${result.summary.acceptanceCriteria} tasks=${result.summary.tasks}`;
	console.log(`${result.ok ? "PASS" : "FAIL"} ${summary}`);
	return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main(process.argv.slice(2)).then((code) => {
		process.exitCode = code;
	}).catch((error) => {
		console.error(`ERROR ${error.message}`);
		process.exitCode = 2;
	});
}
