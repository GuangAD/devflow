/**
 * devflow 状态机流转、三道门硬门禁、任务生命周期与只读状态检查模块。
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
	buildReviewPackage,
	computeCodeFingerprint,
	ensureReviewExcluded,
	getHeadCommit,
	resolveGitCwd,
} from "./git.mjs";
import {
	compareTaskIds,
	computeReadyTasks,
	detectSpecReference,
	parseManualTest,
	parseRequirements,
	parseTaskContract,
	sha256Lf,
	validateSpecContract,
	validateTaskGraph,
} from "./parser.mjs";
import { renderPlanArtifacts } from "./render.mjs";
import {
	atomicWriteFile,
	createInitialState,
	detectLegacyPlan,
	elapsedMs,
	fileExists,
	formatLocalDate,
	formatLocalIso,
	readOptionalText,
	readState,
	writeState,
} from "./state.mjs";

/** 禁止充当独立 reviewer 的保留自审标识集合。 */
const FORBIDDEN_REVIEWER_IDS = new Set(["controller", "self", "implementer", "me", "auto"]);

/**
 * 开启或续接某个阶段的计时片段（支持多次回门后增量累计，避免耗时重叠翻倍）。
 *
 * @param {object} phaseTiming `state.timing.phases.<stage>` 对象。
 * @param {string} nowIso 当前本地 ISO 时间戳。
 * @returns {void}
 */
function startPhaseSegment(phaseTiming, nowIso) {
	if (!phaseTiming.startedAt) phaseTiming.startedAt = nowIso;
	if (!phaseTiming.segmentStartedAt) phaseTiming.segmentStartedAt = nowIso;
	phaseTiming.endedAt = null;
}

/**
 * 结算某个阶段的当前计时片段并增量累加到 `execMs` / `waitMs`。
 *
 * @param {object} phaseTiming `state.timing.phases.<stage>` 对象。
 * @param {string} nowIso 当前本地 ISO 时间戳。
 * @param {number} [waitMs] 本片段内的用户等待毫秒数。
 * @returns {void}
 */
function closePhaseSegment(phaseTiming, nowIso, waitMs = 0) {
	const anchor = phaseTiming.segmentStartedAt ?? (!phaseTiming.endedAt ? phaseTiming.startedAt : null);
	if (!anchor) return;
	const safeWait = Math.max(0, waitMs);
	const total = elapsedMs(anchor, nowIso);
	phaseTiming.waitMs = (phaseTiming.waitMs ?? 0) + safeWait;
	phaseTiming.execMs = (phaseTiming.execMs ?? 0) + Math.max(0, total - safeWait);
	phaseTiming.endedAt = nowIso;
	phaseTiming.segmentStartedAt = null;
}

/**
 * 读取 `<planDir>/tasks/T*.md` 全部任务契约并校验结构。
 *
 * @param {string} planDir 计划目录。
 * @returns {Promise<{ tasksMap: Map<string, object>, taskTexts: Map<string, string>, errors: string[] }>} 解析结果。
 */
export async function loadTaskContracts(planDir) {
	const dir = resolve(planDir);
	const tasksDir = join(dir, "tasks");
	const tasksMap = new Map();
	const taskTexts = new Map();
	const errors = [];

	let entries = [];
	try {
		entries = await readdir(tasksDir, { withFileTypes: true });
	} catch (error) {
		if (error?.code !== "ENOENT") throw error;
	}

	const taskFiles = entries
		.filter((entry) => entry.isFile() && /^T\d+\.md$/i.test(entry.name))
		.sort((a, b) => compareTaskIds(a.name.replace(/\.md$/i, ""), b.name.replace(/\.md$/i, "")));

	for (const entry of taskFiles) {
		const text = (await readOptionalText(join(tasksDir, entry.name))) ?? "";
		const { task, errors: taskErrors } = parseTaskContract(entry.name, text);
		errors.push(...taskErrors);
		if (task) {
			tasksMap.set(task.id, task);
			taskTexts.set(`tasks/${entry.name}`, text);
		}
	}

	return { tasksMap, taskTexts, errors };
}

/**
 * 计算门 2 批准物集合的 LF 归一化 SHA-256 映射（`plan.md` + 所有 `tasks/*.md` + 可选 `spec.md`）。
 *
 * @param {string} planText `plan.md` 文本。
 * @param {string | null} specText 可选 `spec.md` 文本。
 * @param {Map<string, string>} taskTexts 任务契约文本映射。
 * @returns {Record<string, string | null>} 文件相对路径到哈希的映射。
 */
function computeGate2Hashes(planText, specText, taskTexts) {
	const hashes = {
		"plan.md": sha256Lf(planText),
		"spec.md": specText !== null ? sha256Lf(specText) : null,
	};
	for (const [relPath, text] of [...taskTexts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
		hashes[relPath] = sha256Lf(text);
	}
	return hashes;
}

/**
 * 校验已批准文档的 LF 归一化哈希是否仍然匹配，防止批准后静默漂移。
 *
 * @param {string} planDir 计划目录。
 * @param {object} state 当前状态。
 * @param {string[]} errors 错误收集数组。
 * @returns {Promise<void>}
 */
async function checkFrozenHashes(planDir, state, errors) {
	const dir = resolve(planDir);
	if (state.approvals?.gate1?.status === "approved") {
		const reqText = await readOptionalText(join(dir, "requirements.md"));
		const expected = state.approvals.gate1.hashes?.["requirements.md"];
		if (reqText === null) errors.push("门 1 已批准但 requirements.md 不存在");
		else if (sha256Lf(reqText) !== expected) {
			errors.push("requirements.md 内容相对门 1 批准快照已变更，批准已失效，请回门 1 重新确认");
		}
	}

	if (state.approvals?.gate2?.status === "approved") {
		const frozen = state.approvals.gate2.hashes ?? {};
		for (const [relPath, expectedHash] of Object.entries(frozen)) {
			const currentText = await readOptionalText(join(dir, relPath));
			if (expectedHash === null) {
				if (currentText !== null) errors.push(`门 2 批准后新增了 ${relPath}，需回门 2 重新批准`);
				continue;
			}
			if (currentText === null) {
				errors.push(`门 2 批准物 ${relPath} 已缺失，批准已失效`);
			} else if (sha256Lf(currentText) !== expectedHash) {
				errors.push(`门 2 批准物 ${relPath} 内容已变更，批准已失效，请回门 2 重新确认`);
			}
		}

		// 检查门 2 批准后是否在 tasks/ 中新增了未冻结的任务契约文件
		try {
			const taskEntries = await readdir(join(dir, "tasks"), { withFileTypes: true });
			for (const entry of taskEntries) {
				if (!entry.isFile() || !/^T\d+\.md$/i.test(entry.name)) continue;
				const relPath = `tasks/${entry.name}`;
				if (!(relPath in frozen)) {
					errors.push(`门 2 批准后新增了 ${relPath}，批准已失效，请回门 2 重新确认`);
				}
			}
		} catch (error) {
			if (error?.code !== "ENOENT") throw error;
		}
	}
}

/**
 * 复用门 2 全部产物与任务图校验逻辑（供 `requestGate(2)` 与 `approveGate(2)` 共用，杜绝窗口期绕过）。
 *
 * @param {string} dir 计划目录绝对路径。
 * @param {object} state 当前状态。
 * @param {string[]} errors 错误收集数组。
 * @returns {Promise<{ planText: string | null, specText: string | null, tasksMap: Map<string, object>, taskTexts: Map<string, string> }>} 解析产物。
 */
async function validateGate2Artifacts(dir, state, errors) {
	await checkFrozenHashes(dir, state, errors);
	const reqText = await readOptionalText(join(dir, "requirements.md"));
	const planText = await readOptionalText(join(dir, "plan.md"));
	const specText = await readOptionalText(join(dir, "spec.md"));
	if (reqText === null) errors.push("缺少 requirements.md");
	if (planText === null) errors.push("缺少 plan.md");
	else {
		const refsSpec = detectSpecReference(planText);
		if (refsSpec && specText === null) errors.push("plan.md 引用了 spec.md，但 spec.md 不存在");
		if (!refsSpec && specText !== null) errors.push("spec.md 存在但 plan.md 未引用它");
		if (specText !== null) errors.push(...validateSpecContract(specText));
	}

	const req = reqText !== null ? parseRequirements(reqText) : { acIds: [], errors: [] };
	errors.push(...req.errors);
	const { tasksMap, taskTexts, errors: taskErrors } = await loadTaskContracts(dir);
	errors.push(...taskErrors);
	errors.push(...validateTaskGraph(tasksMap, req.acIds).errors);
	return { planText, specText, tasksMap, taskTexts };
}

/**
 * 复用门 3 全部硬门禁校验（供 `requestGate(3)` 与 `approveGate(3)` 共用，防止微调后未复验/未勾人工项即 accepted）。
 *
 * @param {string} dir 计划目录绝对路径。
 * @param {object} state 当前状态。
 * @param {{ cwd: string, requireManualChecked?: boolean }} options 校验选项。
 * @param {string[]} errors 错误收集数组。
 * @returns {Promise<void>}
 */
async function validateGate3Artifacts(dir, state, { cwd, requireManualChecked = false }, errors) {
	await checkFrozenHashes(dir, state, errors);
	const taskEntries = Object.entries(state.tasks ?? {});
	if (taskEntries.length === 0) errors.push("计划中没有任何任务");
	for (const [id, task] of taskEntries) {
		if (task.status !== "done") errors.push(`任务 ${id} 未完成（当前：${task.status}）`);
	}

	const { fingerprint } = await computeCodeFingerprint(cwd, dir);
	if (!state.finalVerify?.unit?.ok) errors.push("缺少通过的最终全量验证（devflow verify <dir> final -- <cmd>）");
	else if (state.finalVerify.unit.fingerprint !== fingerprint) {
		errors.push("最终全量验证后代码发生了变更，请重新运行 final verify");
	}
	if (!state.finalVerify?.e2e?.ok && !state.finalVerify?.e2eNotApplicableReason) {
		errors.push("缺少通过的黑盒集成 / E2E 验证（devflow verify <dir> final --e2e -- <cmd>）");
	} else if (state.finalVerify?.e2e?.ok && state.finalVerify.e2e.fingerprint !== fingerprint) {
		errors.push("最终黑盒 / E2E 验证后代码发生了变更，请重新运行 final --e2e verify");
	}

	const specRev = state.finalVerify?.reviews?.spec;
	const stdRev = state.finalVerify?.reviews?.standards;
	if (specRev?.verdict !== "pass") errors.push("缺少通过的门 3 Spec 轴独立终审");
	else if (specRev.fingerprint !== fingerprint) errors.push("Spec 轴终审后代码已变更，必须重新复审");
	if (stdRev?.verdict !== "pass") errors.push("缺少通过的门 3 Standards 轴独立终审");
	else if (stdRev.fingerprint !== fingerprint) errors.push("Standards 轴终审后代码已变更，必须重新复审");

	const implText = await readOptionalText(join(dir, "implementation.md"));
	if (!implText || !implText.trim()) errors.push("缺少非空的 implementation.md 技术文档");

	if (requireManualChecked) {
		const manualText = await readOptionalText(join(dir, "manual-test.md"));
		if (manualText !== null) {
			const manual = parseManualTest(manualText);
			const unchecked = manual.items.filter((item) => !item.checked);
			if (unchecked.length > 0) {
				errors.push(
					`manual-test.md 仍有未勾选人工项（${unchecked.map((i) => i.id).join(", ")}）；请完成勾选后再批准门 3，或显式传 --allow-unverified`,
				);
			}
		}
	}
}

/**
 * 初始化一个新的 v6 计划目录、需求骨架与 `state.json`。
 *
 * @param {{ slug: string, baseDir?: string, cwd: string }} options 初始化参数。
 * @returns {Promise<{ planDir: string, slug: string, state: object }>} 创建结果。
 */
export async function initPlan({ slug, baseDir = "docs/plans", cwd }) {
	const cleanSlug = String(slug ?? "").trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
	if (!cleanSlug) throw new Error("请提供合法的计划短名 <slug>");

	const folderName = /^\d{4}-\d{2}-\d{2}-/.test(cleanSlug) ? cleanSlug : `${formatLocalDate()}-${cleanSlug}`;
	const planDir = resolve(cwd, baseDir, folderName);
	if (await fileExists(join(planDir, "state.json"))) {
		throw new Error(`计划已存在：${planDir}`);
	}

	await mkdir(join(planDir, "tasks"), { recursive: true });
	await mkdir(join(planDir, "verification"), { recursive: true });
	await ensureReviewExcluded(cwd);

	const baseCommit = getHeadCommit(cwd);
	const state = createInitialState({ slug: folderName, baseCommit });
	await writeState(planDir, state);

	const reqPath = join(planDir, "requirements.md");
	if (!(await fileExists(reqPath))) {
		const reqTemplate = [
			`# ${folderName} · 需求方案与评判标准`,
			"",
			"## 1. 背景与现状",
			"",
			"<待填写>",
			"",
			"## 2. 目标与非目标",
			"",
			"- **目标**：<待填写>",
			"- **非目标**：<待填写>",
			"",
			"## 3. 关键决策与约束",
			"",
			"1. <待填写>",
			"",
			"## 4. 细节评判标准（AC）",
			"",
			"### AC-1 <行为名称>",
			"",
			"- **验证属性**：确定性-可自动化",
			"- **前置**：<系统与数据状态>",
			"- **操作**：<动作与输入>",
			"- **预期**：<可观察的确定结果>",
			"- **判定依据**：<独立手算/外部规范/需求约定>",
			"",
			"## 5. 剩余风险",
			"",
			"1. <无则写无>",
			"",
		].join("\n");
		await atomicWriteFile(reqPath, reqTemplate);
	}

	return { planDir, slug: folderName, state };
}

/**
 * 零副作用只读校验一个计划目录的完整一致性与硬门禁状态。
 *
 * @param {string} planDir 计划目录。
 * @param {{ cwd?: string }} [options] 可选上下文目录。
 * @returns {Promise<{ ok: boolean, legacy: boolean, errors: string[], summary: object }>} 校验结论。
 */
export async function checkPlan(planDir, { cwd = planDir } = {}) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const legacy = await detectLegacyPlan(dir);
	if (legacy.isLegacy) {
		return {
			ok: false,
			legacy: true,
			errors: [legacy.message],
			summary: { phase: "legacy", kind: legacy.kind },
		};
	}

	const errors = [];
	let state;
	try {
		state = await readState(dir);
	} catch (error) {
		return { ok: false, legacy: false, errors: [error.message], summary: { phase: "invalid" } };
	}
	if (!state) {
		return { ok: false, legacy: false, errors: ["缺少 state.json"], summary: { phase: "missing" } };
	}

	const reqText = await readOptionalText(join(dir, "requirements.md"));
	if (reqText === null) errors.push("缺少 requirements.md");
	const req = reqText !== null ? parseRequirements(reqText) : { acIds: [], items: [], errors: [] };
	errors.push(...req.errors);

	await checkFrozenHashes(dir, state, errors);

	const phase = state.phase;
	const requiresPlan = ["awaiting-gate-2", "developing", "awaiting-gate-3", "accepted"].includes(phase);
	const requiresResults = ["awaiting-gate-3", "accepted"].includes(phase);

	let taskCount = Object.keys(state.tasks ?? {}).length;
	if (requiresPlan) {
		const planText = await readOptionalText(join(dir, "plan.md"));
		const specText = await readOptionalText(join(dir, "spec.md"));
		if (planText === null) errors.push("缺少 plan.md");
		else {
			const refsSpec = detectSpecReference(planText);
			if (refsSpec && specText === null) errors.push("plan.md 正向引用了 spec.md，但 spec.md 不存在");
			if (!refsSpec && specText !== null) errors.push("spec.md 存在但 plan.md 未引用它");
			if (specText !== null) errors.push(...validateSpecContract(specText));
		}

		const { tasksMap, errors: taskErrors } = await loadTaskContracts(dir);
		errors.push(...taskErrors);
		const graph = validateTaskGraph(tasksMap, req.acIds);
		errors.push(...graph.errors);
		taskCount = tasksMap.size;
	}

	if (requiresResults) {
		const taskEntries = Object.entries(state.tasks ?? {});
		if (taskEntries.length === 0) errors.push("计划中没有任何任务");
		for (const [id, task] of taskEntries) {
			if (task.status !== "done") errors.push(`任务 ${id} 尚未完成（当前：${task.status}）`);
		}
		if (!state.finalVerify?.unit?.ok) errors.push("缺少通过的最终全量验证（final unit）");
		if (!state.finalVerify?.e2e?.ok && !state.finalVerify?.e2eNotApplicableReason) {
			errors.push("缺少通过的黑盒集成 / E2E 验证（或明确的不适用理由）");
		}
		if (state.finalVerify?.reviews?.spec?.verdict !== "pass") errors.push("缺少通过的门 3 Spec 轴独立终审");
		if (state.finalVerify?.reviews?.standards?.verdict !== "pass") errors.push("缺少通过的门 3 Standards 轴独立终审");

		// awaiting-gate-3 尚未归档，同步校验代码指纹避免与 gate 3 门禁口径冲突（accepted 归档态允许后续新特性提交）
		if (phase === "awaiting-gate-3") {
			try {
				const { fingerprint } = await computeCodeFingerprint(repoCwd, dir);
				if (state.finalVerify?.unit?.ok && state.finalVerify.unit.fingerprint !== fingerprint) {
					errors.push("最终全量验证后代码发生了变更，请重新运行 final verify");
				}
				if (state.finalVerify?.e2e?.ok && state.finalVerify.e2e.fingerprint !== fingerprint) {
					errors.push("最终黑盒 / E2E 验证后代码发生了变更，请重新运行 final --e2e verify");
				}
				if (
					state.finalVerify?.reviews?.spec?.verdict === "pass" &&
					state.finalVerify.reviews.spec.fingerprint !== fingerprint
				) {
					errors.push("Spec 轴终审后代码已变更，必须重新复审");
				}
				if (
					state.finalVerify?.reviews?.standards?.verdict === "pass" &&
					state.finalVerify.reviews.standards.fingerprint !== fingerprint
				) {
					errors.push("Standards 轴终审后代码已变更，必须重新复审");
				}
			} catch {
				// 非 Git 仓库场景跳过指纹校验。
			}
		}

		const implText = await readOptionalText(join(dir, "implementation.md"));
		if (!implText || !implText.trim()) errors.push("缺少非空的 implementation.md 技术文档");
		if (!(await fileExists(join(dir, "result.md")))) errors.push("缺少 CLI 渲染的 result.md");
	}

	return {
		ok: errors.length === 0,
		legacy: false,
		errors,
		summary: {
			phase,
			acCount: req.acIds.length,
			tasks: taskCount,
			doneTasks: Object.values(state.tasks ?? {}).filter((t) => t.status === "done").length,
		},
	};
}

/**
 * 申请进入门 1 / 门 2 / 门 3 等待用户确认，并开始记录用户等待时间。
 *
 * @param {string} planDir 计划目录。
 * @param {1 | 2 | 3} gateNum 门编号。
 * @param {{ cwd: string }} options 上下文参数。
 * @returns {Promise<{ ok: boolean, phase: string, errors: string[] }>} 申请结果。
 */
export async function requestGate(planDir, gateNum, { cwd }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const errors = [];
	const nowIso = formatLocalIso();

	if (gateNum === 1) {
		if (!["draft-requirements", "awaiting-gate-1"].includes(state.phase)) {
			errors.push(`当前阶段 ${state.phase} 不能申请门 1`);
		}
		const reqText = await readOptionalText(join(dir, "requirements.md"));
		if (reqText === null) errors.push("缺少 requirements.md");
		else errors.push(...parseRequirements(reqText).errors);
		if (errors.length > 0) return { ok: false, phase: state.phase, errors };

		state.phase = "awaiting-gate-1";
		state.approvals.gate1.status = "awaiting";
		state.approvals.gate1.requestedAt = nowIso;
		await writeState(dir, state);
		return { ok: true, phase: state.phase, errors: [] };
	}

	if (gateNum === 2) {
		if (!["draft-plan", "awaiting-gate-2"].includes(state.phase)) {
			errors.push(`当前阶段 ${state.phase} 不能申请门 2`);
		}
		await validateGate2Artifacts(dir, state, errors);

		if (errors.length > 0) return { ok: false, phase: state.phase, errors };

		state.phase = "awaiting-gate-2";
		state.approvals.gate2.status = "awaiting";
		state.approvals.gate2.requestedAt = nowIso;
		await writeState(dir, state);
		return { ok: true, phase: state.phase, errors: [] };
	}

	if (gateNum === 3) {
		if (!["developing", "awaiting-gate-3"].includes(state.phase)) {
			errors.push(`当前阶段 ${state.phase} 不能申请门 3`);
		}
		await validateGate3Artifacts(dir, state, { cwd: repoCwd, requireManualChecked: false }, errors);

		if (errors.length > 0) return { ok: false, phase: state.phase, errors };

		closePhaseSegment(state.timing.phases.finalVerify, nowIso, 0);
		startPhaseSegment(state.timing.phases.gate3, nowIso);
		state.phase = "awaiting-gate-3";
		state.approvals.gate3.status = "awaiting";
		state.approvals.gate3.requestedAt = nowIso;
		await writeState(dir, state);
		await renderPlanArtifacts({ planDir: dir, state, cwd: repoCwd, refreshImplementation: true });
		return { ok: true, phase: state.phase, errors: [] };
	}

	throw new Error(`无效门编号：${gateNum}（仅支持 1 / 2 / 3）`);
}

/**
 * 合法回退状态机至门 1（需求草稿）或门 2（方案草稿），用于开发期突破已批准边界后的正式回门流程。
 *
 * @param {string} planDir 计划目录。
 * @param {1 | 2} gateNum 目标回退门编号（1 或 2）。
 * @param {{ reason?: string }} [options] 回门原因。
 * @returns {Promise<{ ok: boolean, phase: string, state: object }>} 回退结果。
 */
export async function reopenGate(planDir, gateNum, { reason = "" } = {}) {
	const dir = resolve(planDir);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	if (state.phase === "accepted") {
		throw new Error("计划已验收归档（accepted），不可回门；请新建迭代计划");
	}

	const nowIso = formatLocalIso();
	const cleanReason = String(reason ?? "").trim();

	if (gateNum === 1) {
		if (!["draft-plan", "awaiting-gate-2", "developing", "awaiting-gate-3"].includes(state.phase)) {
			throw new Error(`当前阶段 ${state.phase} 无需回退门 1`);
		}
		// 结算当前进行中的阶段片段，避免回门重批时出现多阶段重叠计时
		closePhaseSegment(state.timing.phases.gate2, nowIso, 0);
		closePhaseSegment(state.timing.phases.developing, nowIso, 0);
		closePhaseSegment(state.timing.phases.finalVerify, nowIso, 0);
		closePhaseSegment(state.timing.phases.gate3, nowIso, 0);
		startPhaseSegment(state.timing.phases.gate1, nowIso);

		state.phase = "draft-requirements";
		state.approvals.gate1.status = "pending";
		state.approvals.gate1.hashes = {};
		state.approvals.gate1.reopenedAt = nowIso;
		if (cleanReason) state.approvals.gate1.reopenReason = cleanReason;

		// 回门 1 意味着需求/AC 已变：清空 previousHashes 强制任务按新需求重验，但保留首次 planBaselineCommit 防止丢失既有代码 diff
		delete state.approvals.gate2.previousHashes;
		state.approvals.gate2.status = "pending";
		state.approvals.gate2.hashes = {};
		state.approvals.gate3.status = "pending";
		state.finalVerify = {
			unit: null,
			e2e: null,
			e2eNotApplicableReason: null,
			reviews: { spec: null, standards: null },
		};
		await writeState(dir, state);
		return { ok: true, phase: state.phase, state };
	}

	if (gateNum === 2) {
		if (!["developing", "awaiting-gate-3"].includes(state.phase)) {
			throw new Error(`当前阶段 ${state.phase} 不能回退门 2（仅 developing / awaiting-gate-3 可回门 2）`);
		}
		const reqText = await readOptionalText(join(dir, "requirements.md"));
		const gate1Expected = state.approvals?.gate1?.hashes?.["requirements.md"];
		if (reqText === null || !gate1Expected || sha256Lf(reqText) !== gate1Expected) {
			throw new Error("requirements.md 相对门 1 快照已变更或缺失，请先执行 devflow gate 1 reopen 回门 1");
		}
		closePhaseSegment(state.timing.phases.developing, nowIso, 0);
		closePhaseSegment(state.timing.phases.finalVerify, nowIso, 0);
		closePhaseSegment(state.timing.phases.gate3, nowIso, 0);
		startPhaseSegment(state.timing.phases.gate2, nowIso);

		state.phase = "draft-plan";
		if (state.approvals.gate2.hashes && Object.keys(state.approvals.gate2.hashes).length > 0) {
			state.approvals.gate2.previousHashes = state.approvals.gate2.hashes;
		}
		state.approvals.gate2.status = "pending";
		state.approvals.gate2.hashes = {};
		state.approvals.gate2.reopenedAt = nowIso;
		if (cleanReason) state.approvals.gate2.reopenReason = cleanReason;
		state.approvals.gate3.status = "pending";
		state.finalVerify = {
			unit: null,
			e2e: null,
			e2eNotApplicableReason: null,
			reviews: { spec: null, standards: null },
		};
		await writeState(dir, state);
		return { ok: true, phase: state.phase, state };
	}

	throw new Error(`仅支持回退门 1 或门 2（收到：${gateNum}）`);
}

/**
 * 登记用户对门 1 / 门 2 / 门 3 的明确批准，冻结文档哈希并推进状态机。
 *
 * @param {string} planDir 计划目录。
 * @param {1 | 2 | 3} gateNum 门编号。
 * @param {{ cwd: string, allowUnverified?: boolean }} options 上下文参数。
 * @returns {Promise<{ ok: boolean, phase: string, state: object }>} 批准结果。
 */
export async function approveGate(planDir, gateNum, { cwd, allowUnverified = false }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const nowIso = formatLocalIso();

	if (gateNum === 1) {
		if (state.phase !== "awaiting-gate-1") {
			throw new Error(`必须在 awaiting-gate-1 阶段批准门 1（当前：${state.phase}）`);
		}
		const reqText = await readOptionalText(join(dir, "requirements.md"));
		if (reqText === null) throw new Error("缺少 requirements.md");
		const reqErrors = parseRequirements(reqText).errors;
		if (reqErrors.length > 0) throw new Error(`requirements.md 校验失败：${reqErrors.join("；")}`);

		const waitMs = elapsedMs(state.approvals.gate1.requestedAt, nowIso);
		state.approvals.gate1.status = "approved";
		state.approvals.gate1.approvedAt = nowIso;
		state.approvals.gate1.hashes = { "requirements.md": sha256Lf(reqText) };
		closePhaseSegment(state.timing.phases.gate1, nowIso, waitMs);
		startPhaseSegment(state.timing.phases.gate2, nowIso);
		state.phase = "draft-plan";
		await writeState(dir, state);
		return { ok: true, phase: state.phase, state };
	}

	if (gateNum === 2) {
		if (state.phase !== "awaiting-gate-2") {
			throw new Error(`必须在 awaiting-gate-2 阶段批准门 2（当前：${state.phase}）`);
		}
		const gate2Errors = [];
		const { planText, specText, tasksMap, taskTexts } = await validateGate2Artifacts(dir, state, gate2Errors);
		if (gate2Errors.length > 0) {
			throw new Error(`门 2 批准复检失败：${gate2Errors.join("；")}`);
		}

		const prevTaskHashes = state.approvals.gate2.previousHashes ?? state.approvals.gate2.hashes ?? {};
		const newHashes = computeGate2Hashes(planText, specText, taskTexts);

		const waitMs = elapsedMs(state.approvals.gate2.requestedAt, nowIso);
		state.approvals.gate2.status = "approved";
		state.approvals.gate2.approvedAt = nowIso;
		// 仅首次门 2 批准锚定特性代码基线，回门重批不前移，防止丢失已完任务的终审 diff 与提交列表
		if (!state.approvals.gate2.planBaselineCommit) {
			state.approvals.gate2.planBaselineCommit = getHeadCommit(repoCwd);
		}
		state.approvals.gate2.hashes = newHashes;
		delete state.approvals.gate2.previousHashes;
		closePhaseSegment(state.timing.phases.gate2, nowIso, waitMs);
		startPhaseSegment(state.timing.phases.developing, nowIso);

		// 同步任务集合：移除已删除旧任务；未改契约的任务保留进度并刷新元数据；新增或改契约的任务重置为 pending
		const nextTasks = {};
		for (const [id, task] of [...tasksMap.entries()].sort(([a], [b]) => compareTaskIds(a, b))) {
			const relPath = `tasks/${task.fileName}`;
			const existing = state.tasks?.[id];
			const contractUnchanged = Boolean(existing && prevTaskHashes[relPath] && prevTaskHashes[relPath] === newHashes[relPath]);
			if (contractUnchanged) {
				nextTasks[id] = {
					...existing,
					title: task.title,
					type: task.type,
					risk: task.risk,
					ac: task.ac,
					dependsOn: task.dependsOn,
				};
			} else {
				nextTasks[id] = {
					status: "pending",
					title: task.title,
					type: task.type,
					risk: task.risk,
					ac: task.ac,
					dependsOn: task.dependsOn,
					baseCommit: null,
					finalCommit: null,
					timing: { startedAt: null, doneAt: null, implMs: 0, verifyMs: 0, reviewMs: 0 },
					redCheck: null,
					lastVerify: null,
					reviews: [],
				};
			}
		}
		state.tasks = nextTasks;

		state.phase = "developing";
		await writeState(dir, state);
		return { ok: true, phase: state.phase, state };
	}

	if (gateNum === 3) {
		if (state.phase !== "awaiting-gate-3") {
			throw new Error(`必须在 awaiting-gate-3 阶段批准门 3（当前：${state.phase}）`);
		}
		const gate3Errors = [];
		await validateGate3Artifacts(
			dir,
			state,
			{ cwd: repoCwd, requireManualChecked: !allowUnverified },
			gate3Errors,
		);
		if (gate3Errors.length > 0) {
			throw new Error(`门 3 批准复检失败：${gate3Errors.join("；")}`);
		}

		const waitMs = elapsedMs(state.approvals.gate3.requestedAt, nowIso);
		state.approvals.gate3.status = "approved";
		state.approvals.gate3.approvedAt = nowIso;
		closePhaseSegment(state.timing.phases.gate3, nowIso, waitMs);
		state.phase = "accepted";

		await writeState(dir, state);
		await renderPlanArtifacts({ planDir: dir, state, cwd: repoCwd, refreshImplementation: true });
		await rm(join(dir, ".review"), { recursive: true, force: true });
		return { ok: true, phase: state.phase, state };
	}

	throw new Error(`无效门编号：${gateNum}`);
}

/**
 * 动态计算当前可开工任务集。
 *
 * @param {string} planDir 计划目录。
 * @returns {Promise<{ ready: string[], inProgress: string[], done: string[], blocked: Array<{ id: string, waitingOn: string[] }> }>} 任务分类。
 */
export async function getNextTasks(planDir) {
	const dir = resolve(planDir);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);
	const { tasksMap } = await loadTaskContracts(dir);
	return computeReadyTasks(tasksMap, state.tasks);
}

/**
 * 标记开始某个任务，校验前置依赖与批准哈希，并记录 `baseCommit` 与开始时间。
 *
 * @param {string} planDir 计划目录。
 * @param {string} taskId 任务编号（如 `T1`）。
 * @param {{ cwd: string }} options 上下文参数。
 * @returns {Promise<{ task: object }>} 更新后的任务对象。
 */
export async function startTask(planDir, taskId, { cwd }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);
	if (state.phase !== "developing") {
		throw new Error(`当前阶段为 ${state.phase}，必须在 developing 阶段开始任务`);
	}

	const hashErrors = [];
	await checkFrozenHashes(dir, state, hashErrors);
	if (hashErrors.length > 0) throw new Error(hashErrors.join("；"));

	const task = state.tasks[taskId];
	if (!task) throw new Error(`任务 ${taskId} 不存在`);
	if (task.status === "done") throw new Error(`任务 ${taskId} 已完成`);

	const activeOthers = Object.entries(state.tasks)
		.filter(([id, item]) => id !== taskId && item?.status === "in_progress")
		.map(([id]) => id)
		.sort(compareTaskIds);
	if (activeOthers.length > 0) {
		throw new Error(
			`单工作区串行限制：已有进行中任务 ${activeOthers.join(", ")}，请先完成并执行 devflow task done 后再开始 ${taskId}`,
		);
	}

	const unmet = (task.dependsOn ?? []).filter((dep) => state.tasks[dep]?.status !== "done");
	if (unmet.length > 0) throw new Error(`任务 ${taskId} 的前置依赖尚未完成：${unmet.join(", ")}`);

	const nowIso = formatLocalIso();
	task.status = "in_progress";
	if (!task.baseCommit) task.baseCommit = getHeadCommit(repoCwd);
	if (!task.timing.startedAt) task.timing.startedAt = nowIso;

	await writeState(dir, state);
	return { task };
}

/**
 * 计算 `.review/<scope>/` 下下一个递增的评审包轮次，避免门 3 多轮微调复审覆盖旧评审包。
 *
 * @param {string} planDir 计划目录绝对路径。
 * @param {string} scope `Tn` 或 `final`。
 * @returns {Promise<number>} 下一个轮次编号（从 1 起）。
 */
async function nextReviewPackageRound(planDir, scope) {
	const reviewDir = join(planDir, ".review", scope);
	let maxRound = 0;
	try {
		const entries = await readdir(reviewDir, { withFileTypes: true });
		for (const entry of entries) {
			if (!entry.isFile()) continue;
			const match = entry.name.match(/^review-package-r(\d+)\.md$/);
			if (match) {
				const num = Number.parseInt(match[1], 10);
				if (num > maxRound) maxRound = num;
			}
		}
	} catch (error) {
		if (error?.code !== "ENOENT") throw error;
	}
	return maxRound + 1;
}

/**
 * 为任务或整特性终审生成隔离评审 diff 包。
 *
 * @param {string} planDir 计划目录。
 * @param {string} scope `Tn` 或 `final`。
 * @param {{ cwd: string }} options 上下文参数。
 * @returns {Promise<{ packagePath: string, relPath: string, commits: number, bytes: number, rangeLabel: string }>} 打包结果。
 */
export async function packReview(planDir, scope, { cwd }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const isFinal = scope === "final";
	if (!isFinal && !state.tasks[scope]) throw new Error(`任务 ${scope} 不存在`);

	await ensureReviewExcluded(repoCwd);

	const baseCommit = isFinal
		? state.approvals.gate2.planBaselineCommit ?? state.baseline.commit
		: state.tasks[scope].baseCommit ?? state.approvals.gate2.planBaselineCommit;
	const round = isFinal
		? await nextReviewPackageRound(dir, "final")
		: Math.max((state.tasks[scope].reviews?.length ?? 0) + 1, await nextReviewPackageRound(dir, scope));
	const latestVerify = isFinal ? state.finalVerify.unit : state.tasks[scope].lastVerify;
	const taskContractRel = isFinal ? null : `tasks/${scope}.md`;

	return buildReviewPackage({
		planDir: dir,
		scope,
		baseCommit,
		round,
		taskContractRel,
		latestVerify,
		cwd: repoCwd,
	});
}

/**
 * 登记独立 reviewer 的评审裁决并绑定当前代码指纹（代码改动后自动失效）。
 *
 * @param {string} planDir 计划目录。
 * @param {string} scope `Tn` 或 `final`。
 * @param {{ verdict: string, reviewer: string, axis?: string, notes?: string, cwd: string }} options 评审参数。
 * @returns {Promise<{ review: object }>} 已落盘评审记录。
 */
export async function recordReview(planDir, scope, { verdict, reviewer, axis = null, notes = "", cwd }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const cleanReviewer = String(reviewer ?? "").trim();
	if (!cleanReviewer) throw new Error("必须通过 --reviewer 指定独立评审者标识");
	if (FORBIDDEN_REVIEWER_IDS.has(cleanReviewer.toLowerCase())) {
		throw new Error(`禁止自审：--reviewer 不得为 ${cleanReviewer}，必须由独立 reviewer subagent 评审`);
	}
	if (!["pass", "changes"].includes(verdict)) {
		throw new Error(`无效裁决：${verdict}（仅支持 pass 或 changes）`);
	}

	const { fingerprint, head } = await computeCodeFingerprint(repoCwd, dir);
	const nowIso = formatLocalIso();

	if (scope === "final") {
		if (!["spec", "standards"].includes(axis)) {
			throw new Error("final 整特性终审必须通过 --axis 指定 spec 或 standards");
		}
		const otherAxis = axis === "spec" ? "standards" : "spec";
		const otherReview = state.finalVerify?.reviews?.[otherAxis];
		if (
			otherReview &&
			otherReview.fingerprint === fingerprint &&
			String(otherReview.reviewer ?? "").trim().toLowerCase() === cleanReviewer.toLowerCase()
		) {
			throw new Error(
				`门 3 双轴终审禁止复用同一 reviewer（${cleanReviewer} 已被 ${otherAxis} 轴使用），请派发独立新上下文子代理`,
			);
		}
		const record = {
			axis,
			reviewer: cleanReviewer,
			verdict,
			notes,
			at: nowIso,
			head,
			fingerprint,
		};
		state.finalVerify.reviews[axis] = record;
		await writeState(dir, state);
		return { review: record };
	}

	const task = state.tasks[scope];
	if (!task) throw new Error(`任务 ${scope} 不存在`);
	const round = (task.reviews?.length ?? 0) + 1;
	const record = {
		round,
		axis: axis ?? "task",
		reviewer: cleanReviewer,
		verdict,
		notes,
		at: nowIso,
		head,
		fingerprint,
	};
	task.reviews.push(record);
	await writeState(dir, state);
	return { review: record };
}

/**
 * 标记本次需求不适用黑盒 E2E 验证并记录明确理由。
 *
 * @param {string} planDir 计划目录。
 * @param {string} reason 不适用理由。
 * @returns {Promise<void>}
 */
export async function markE2eNotApplicable(planDir, reason) {
	const dir = resolve(planDir);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);
	const cleanReason = String(reason ?? "").trim();
	if (!cleanReason) throw new Error("标记 E2E 不适用必须提供具体理由");
	state.finalVerify.e2eNotApplicableReason = cleanReason;
	await writeState(dir, state);
}

/**
 * 登记一条门内自主裁决（Rulings, not stalls），供门 3 汇总审查。
 *
 * @param {string} planDir 计划目录。
 * @param {string} scope 关联任务或阶段（如 `T1` / `final`）。
 * @param {{ decision: string, reason: string, costIfWrong: string }} options 裁决详情。
 * @returns {Promise<{ ruling: object }>} 裁决记录。
 */
export async function recordRuling(planDir, scope, { decision, reason, costIfWrong }) {
	const dir = resolve(planDir);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);
	if (!decision?.trim() || !reason?.trim()) {
		throw new Error("登记裁决必须提供 --decision 与 --reason");
	}
	const ruling = {
		id: `R${(state.rulings?.length ?? 0) + 1}`,
		scope,
		at: formatLocalIso(),
		decision: decision.trim(),
		reason: reason.trim(),
		costIfWrong: (costIfWrong ?? "").trim() || "待评估",
	};
	state.rulings.push(ruling);
	await writeState(dir, state);
	return { ruling };
}

/**
 * 关闭单任务：强制校验批准哈希、工作区提交干净、最新 verify 通过且指纹一致、高风险先红后绿、独立评审通过且未因新改动失效。
 *
 * @param {string} planDir 计划目录。
 * @param {string} taskId 任务编号。
 * @param {{ cwd: string }} options 上下文参数。
 * @returns {Promise<{ ok: boolean, errors: string[], task: object | null }>} 关闭结论。
 */
export async function completeTask(planDir, taskId, { cwd }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const state = await readState(dir);
	if (!state) throw new Error(`找不到 state.json：${dir}`);

	const errors = [];
	if (state.phase !== "developing") {
		errors.push(`当前阶段为 ${state.phase}，必须在 developing 阶段关闭任务`);
	}
	await checkFrozenHashes(dir, state, errors);

	const task = state.tasks[taskId];
	if (!task) {
		errors.push(`任务 ${taskId} 不存在`);
		return { ok: false, errors, task: null };
	}
	if (task.status === "done") {
		errors.push(`任务 ${taskId} 已处于 done 状态，无需重复关闭`);
	} else if (task.status !== "in_progress") {
		errors.push(`任务 ${taskId} 尚未开始（当前：${task.status}），请先运行 devflow task start`);
	}
	const unmetDeps = (task.dependsOn ?? []).filter((dep) => state.tasks[dep]?.status !== "done");
	if (unmetDeps.length > 0) {
		errors.push(`任务 ${taskId} 的前置依赖尚未完成：${unmetDeps.join(", ")}`);
	}

	const { fingerprint, head, cleanCode, dirtyCodePaths } = await computeCodeFingerprint(repoCwd, dir);
	if (!cleanCode) {
		errors.push(`工作区存在未提交的代码改动，请先提交本任务改动后再执行 task done（${dirtyCodePaths.length} 项）`);
	}

	if (!task.lastVerify) {
		errors.push(`任务 ${taskId} 缺少 CLI 验证记录（devflow verify）`);
	} else {
		if (!task.lastVerify.ok) errors.push(`任务 ${taskId} 最近一次验证未通过（exitCode=${task.lastVerify.exitCode}）`);
		if (task.lastVerify.fingerprint !== fingerprint) {
			errors.push(`任务 ${taskId} 在验证后代码已发生变动，必须重新运行 devflow verify`);
		}
	}

	if (task.risk === "high") {
		if (!task.redCheck || !task.redCheck.ok) {
			errors.push(`高风险任务 ${taskId} 缺少有效的先红记录（devflow verify <dir> ${taskId} --red -- <cmd>）`);
		} else if (task.lastVerify) {
			const redTs = task.redCheck.atMs ?? Date.parse(task.redCheck.at);
			const greenTs = task.lastVerify.atMs ?? Date.parse(task.lastVerify.at);
			if (redTs >= greenTs) {
				errors.push(`高风险任务 ${taskId} 的红测时间不早于最终绿测时间，不满足先红后绿约束`);
			}
		}
	}

	const latestReview = task.reviews?.[task.reviews.length - 1];
	if (!latestReview) {
		errors.push(`任务 ${taskId} 缺少独立 reviewer 评审记录（devflow review）`);
	} else {
		if (latestReview.verdict !== "pass") {
			errors.push(`任务 ${taskId} 最近一次评审未通过（verdict=${latestReview.verdict}）`);
		}
		if (latestReview.fingerprint !== fingerprint) {
			errors.push(`任务 ${taskId} 在独立评审通过后代码发生变动，原评审已失效，必须重新复审`);
		}
	}

	if (errors.length > 0) return { ok: false, errors, task };

	const nowIso = formatLocalIso();
	task.status = "done";
	task.finalCommit = head;
	task.timing.doneAt = nowIso;
	const totalTaskMs = elapsedMs(task.timing.startedAt, nowIso);
	const verifyMs = task.timing.verifyMs ?? 0;
	const firstReviewAt = task.reviews[0]?.at ?? null;
	const reviewMs = firstReviewAt ? elapsedMs(firstReviewAt, nowIso) : 0;
	task.timing.reviewMs = reviewMs;
	task.timing.implMs = Math.max(0, totalTaskMs - verifyMs - reviewMs);

	const allDone = Object.values(state.tasks).every((item) => item.status === "done");
	if (allDone) {
		closePhaseSegment(state.timing.phases.developing, nowIso, 0);
		startPhaseSegment(state.timing.phases.finalVerify, nowIso);
	}

	await writeState(dir, state);
	return { ok: true, errors: [], task };
}

/**
 * 扫描 `docs/plans/` 或读取单个计划目录的只读状态概览。
 *
 * @param {string | null} planDir 可选计划目录；为空时扫描 `<cwd>/docs/plans`。
 * @param {{ cwd: string }} options 上下文参数。
 * @returns {Promise<object>} 状态概览对象。
 */
export async function getStatus(planDir, { cwd }) {
	if (planDir) {
		const check = await checkPlan(planDir, { cwd });
		const state = await readState(resolve(planDir)).catch(() => null);
		const manualText = await readOptionalText(join(resolve(planDir), "manual-test.md"));
		const manual = manualText !== null ? parseManualTest(manualText) : null;
		return {
			planDir: resolve(planDir),
			...check,
			manualTests: manual
				? {
						total: manual.items.length,
						checked: manual.items.filter((i) => i.checked).length,
						unchecked: manual.items.filter((i) => !i.checked).length,
					}
				: null,
			rulings: state?.rulings?.length ?? 0,
		};
	}

	const plansRoot = resolve(cwd, "docs/plans");
	let entries = [];
	try {
		entries = await readdir(plansRoot, { withFileTypes: true });
	} catch (error) {
		if (error?.code !== "ENOENT") throw error;
	}

	const plans = [];
	for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
		const dir = join(plansRoot, entry.name);
		const legacy = await detectLegacyPlan(dir);
		if (legacy.isLegacy) {
			plans.push({ name: basename(dir), planDir: dir, phase: "legacy", kind: legacy.kind });
			continue;
		}
		const state = await readState(dir).catch(() => null);
		if (state) {
			const done = Object.values(state.tasks ?? {}).filter((t) => t.status === "done").length;
			const total = Object.keys(state.tasks ?? {}).length;
			plans.push({ name: state.slug, planDir: dir, phase: state.phase, tasks: `${done}/${total}` });
		}
	}
	return { plansRoot, plans };
}
