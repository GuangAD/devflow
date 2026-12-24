/**
 * devflow 只读结果文档（`result.md`）与技术文档硬事实骨架（`implementation.md`）渲染模块。
 *
 * `result.md` 100% 由 `state.json`、`manual-test.md` 与 `git log` 确定性生成，LLM 不得手工篡改。
 */
import { join, relative, resolve } from "node:path";
import { getDiffNumstat, getHeadCommit, getRepoRoot, isPlanRuntimeArtifact, listCommits, resolveGitCwd } from "./git.mjs";
import { compareTaskIds, normalizeLf, parseManualTest, parseRequirements } from "./parser.mjs";
import { atomicWriteFile, readOptionalText } from "./state.mjs";

/** `implementation.md` 机器事实区块起止标记，刷新时不覆盖 LLM 编写的审查导读。 */
const FACTS_START = "<!-- devflow:facts:start -->";
const FACTS_END = "<!-- devflow:facts:end -->";

/**
 * 将毫秒耗时格式化为保留 1 位小数的分钟数。
 *
 * @param {number | null | undefined} ms 毫秒数。
 * @returns {string} 分钟字符串（如 `1.5`）。
 */
export function formatMinutes(ms) {
	if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "0.0";
	return (ms / 60000).toFixed(1);
}

/**
 * 计算单条 AC 的确定性验收结论与证据路径。
 *
 * 规则：
 * 1. 若 `manual-test.md` 中绑定该 AC 存在任一未勾选 `- [ ]`，强制返回「未验证」；
 * 2. 若承接该 AC 的任务未全部 `done`，返回「未验证」；
 * 3. 若最终全量验证失败，返回「失败」；若缺失，返回「未验证」；
 * 4. 全部满足（含人工项已全部勾选）才返回「通过」并列出持久 `verification/` 证据路径。
 *
 * @param {{
 *   acId: string,
 *   state: object,
 *   manualTest: ReturnType<typeof parseManualTest> | null
 * }} params 参数。
 * @returns {{ status: string, evidence: string, commits: string }} 单条 AC 结论。
 */
export function evaluateAcResult({ acId, state, manualTest }) {
	const owningTasks = Object.values(state.tasks ?? {}).filter((task) => Array.isArray(task.ac) && task.ac.includes(acId));
	const commits = [...new Set(owningTasks.map((task) => task.finalCommit?.slice(0, 7)).filter(Boolean))].join(", ") || "-";

	const uncheckedManual = manualTest?.uncheckedByAc.get(acId) ?? [];
	const checkedManual = manualTest?.checkedByAc.get(acId) ?? [];
	const evidenceList = [];

	for (const task of owningTasks) {
		if (task.lastVerify?.log) evidenceList.push(task.lastVerify.log);
	}
	if (state.finalVerify?.unit?.log) evidenceList.push(state.finalVerify.unit.log);
	if (state.finalVerify?.e2e?.log) evidenceList.push(state.finalVerify.e2e.log);
	if (uncheckedManual.length > 0 || checkedManual.length > 0) evidenceList.push("manual-test.md");

	const uniqueEvidence = [...new Set(evidenceList)].join(", ") || "-";

	if (uncheckedManual.length > 0) {
		return {
			status: "未验证",
			evidence: `${uniqueEvidence}（待勾选：${uncheckedManual.join(", ")}）`,
			commits,
		};
	}

	if (owningTasks.length === 0 || owningTasks.some((task) => task.status !== "done")) {
		return { status: "未验证", evidence: uniqueEvidence, commits };
	}

	const finalUnit = state.finalVerify?.unit;
	const finalE2e = state.finalVerify?.e2e;
	if (finalUnit && !finalUnit.ok) {
		return { status: "失败", evidence: uniqueEvidence, commits };
	}
	if (finalE2e && !finalE2e.ok) {
		return { status: "失败", evidence: uniqueEvidence, commits };
	}
	if (!finalUnit || (!finalE2e && !state.finalVerify?.e2eNotApplicableReason)) {
		return { status: "未验证", evidence: uniqueEvidence, commits };
	}

	return { status: "通过", evidence: uniqueEvidence, commits };
}

/**
 * 纯函数渲染 `result.md` 全文。
 *
 * @param {{
 *   state: object,
 *   acItems: Array<{ id: string, title: string }>,
 *   manualTest: ReturnType<typeof parseManualTest> | null,
 *   commits: Array<{ shortSha: string, subject: string }>
 * }} params 渲染输入。
 * @returns {string} `result.md` Markdown 全文。
 */
export function buildResultMarkdown({ state, acItems, manualTest, commits }) {
	const acRows = acItems.map((item) => ({
		id: item.id,
		...evaluateAcResult({ acId: item.id, state, manualTest }),
	}));

	const passCount = acRows.filter((row) => row.status === "通过").length;
	const failCount = acRows.filter((row) => row.status === "失败").length;
	const unverifiedCount = acRows.filter((row) => row.status === "未验证").length;
	const totalAc = acRows.length;

	const manualTotal = manualTest?.items.length ?? 0;
	const manualChecked = manualTest ? manualTest.items.filter((item) => item.checked).length : 0;
	const manualUnchecked = manualTotal - manualChecked;

	const conclusion =
		totalAc > 0 && passCount === totalAc
			? `全部 ${totalAc} 条 AC 均有持久实跑证据支撑且已通过。`
			: `共 ${totalAc} 条 AC：通过 ${passCount} / 失败 ${failCount} / 未验证 ${unverifiedCount}（尚未全部通过）。`;

	const phases = state.timing?.phases ?? {};
	const totalExecMs =
		(phases.gate1?.execMs ?? 0) +
		(phases.gate2?.execMs ?? 0) +
		(phases.developing?.execMs ?? 0) +
		(phases.finalVerify?.execMs ?? 0) +
		(phases.gate3?.execMs ?? 0);
	const totalWaitMs =
		(phases.gate1?.waitMs ?? 0) +
		(phases.gate2?.waitMs ?? 0) +
		(phases.developing?.waitMs ?? 0) +
		(phases.finalVerify?.waitMs ?? 0) +
		(phases.gate3?.waitMs ?? 0);

	const taskList = Object.entries(state.tasks ?? {}).sort(([a], [b]) => compareTaskIds(a, b));
	const totalTaskImplMs = taskList.reduce((sum, [, t]) => sum + (t.timing?.implMs ?? 0), 0);
	const totalTaskVerifyMs = taskList.reduce((sum, [, t]) => sum + (t.timing?.verifyMs ?? 0), 0);
	const totalTaskReviewMs = taskList.reduce((sum, [, t]) => sum + (t.timing?.reviewMs ?? 0), 0);

	const unitRow = state.finalVerify?.unit
		? `| 最终全量测试 | ${state.finalVerify.unit.tests?.passed ?? "-"} | ${state.finalVerify.unit.ok ? "通过" : "失败"} | \`${state.finalVerify.unit.log}\` |`
		: "| 最终全量测试 | - | 未执行 | - |";

	const e2eRow = state.finalVerify?.e2e
		? `| 黑盒集成 / E2E | ${state.finalVerify.e2e.tests?.passed ?? "-"} | ${state.finalVerify.e2e.ok ? "通过" : "失败"} | \`${state.finalVerify.e2e.log}\` |`
		: state.finalVerify?.e2eNotApplicableReason
			? `| 黑盒集成 / E2E | 不适用 | 不适用（${state.finalVerify.e2eNotApplicableReason}） | - |`
			: "| 黑盒集成 / E2E | - | 未执行 | - |";

	const manualRow =
		manualTotal > 0
			? `| 人工测试 | ${manualChecked}/${manualTotal} 已勾选 | ${manualUnchecked === 0 ? "通过" : `未验证（余 ${manualUnchecked} 项）`} | \`manual-test.md\` |`
			: "| 人工测试 | 不适用 | 不适用（全部确定性 AC 已自动化覆盖） | - |";

	const specReview = state.finalVerify?.reviews?.spec;
	const stdReview = state.finalVerify?.reviews?.standards;

	const lines = [
		"<!-- GENERATED BY devflow CLI -- DO NOT HAND-EDIT -->",
		"",
		`# ${state.slug} · 验收结果`,
		"",
		`> 状态：\`${state.phase}\` | 技术文档：\`implementation.md\`${manualTotal > 0 ? ` | 待测试文档：\`manual-test.md\`（未勾选 ${manualUnchecked} 项）` : " | 人工测试：无需人工手测"}`,
		"",
		"## 1. 当前结论",
		"",
		conclusion,
		"",
		"## 2. 验收逐项",
		"",
		"| AC | 结果 | 证据 | 关联 commit |",
		"|---|---|---|---|",
		...acRows.map((row) => `| ${row.id} | ${row.status} | ${row.evidence} | ${row.commits} |`),
		"",
		"## 3. 分层验证证据",
		"",
		"| 层 | 条数 / 状态 | 结果 | 证据 |",
		"|---|---|---|---|",
		unitRow,
		e2eRow,
		manualRow,
		"",
		"## 4. 评审与保障边界",
		"",
		...taskList.map(([id, t]) => {
			const latest = t.reviews?.[t.reviews.length - 1];
			return `- **${id}**（风险：${t.risk}）：${latest ? `reviewer=${latest.reviewer}，轮次=${t.reviews.length}，裁决=${latest.verdict}` : "尚无独立评审"}`;
		}),
		`- **门 3 Spec 轴终审**：${specReview ? `reviewer=${specReview.reviewer}，裁决=${specReview.verdict}` : "待执行"}`,
		`- **门 3 Standards 轴终审**：${stdReview ? `reviewer=${stdReview.reviewer}，裁决=${stdReview.verdict}` : "待执行"}`,
		"",
		"## 5. 门内自主裁决",
		"",
		...(state.rulings?.length
			? state.rulings.map((r) => `- **${r.id}**（${r.scope}）：${r.decision} -- 理由：${r.reason}；若错代价：${r.costIfWrong}`)
			: ["- 无"]),
		"",
		"## 6. 提交列表",
		"",
		...(commits.length ? commits.map((c) => `- \`${c.shortSha}\` ${c.subject}`) : ["- 暂无相对基线的新提交"]),
		"",
		"## 7. 耗时摘要",
		"",
		`- **总有效执行**：${formatMinutes(totalExecMs)} 分钟；**用户等待合计**：${formatMinutes(totalWaitMs)} 分钟。`,
		`- **阶段有效执行**：门 1 ${formatMinutes(phases.gate1?.execMs)} 分钟；门 2 ${formatMinutes(phases.gate2?.execMs)} 分钟；实现 ${formatMinutes(phases.developing?.execMs)} 分钟；最终验证 ${formatMinutes(phases.finalVerify?.execMs)} 分钟；门 3 ${formatMinutes(phases.gate3?.execMs)} 分钟。`,
		`- **实现阶段拆分**：任务实现 ${formatMinutes(totalTaskImplMs)} 分钟 / 任务验证 ${formatMinutes(totalTaskVerifyMs)} 分钟 / 评审与修复 ${formatMinutes(totalTaskReviewMs)} 分钟（精确时间戳见 \`state.json\`）。`,
		"",
	];

	return lines.join("\n");
}

/**
 * 构造 `implementation.md` 中的机器硬事实区块。
 *
 * @param {{
 *   state: object,
 *   numstat: Array<{ file: string, added: string, deleted: string }>,
 *   commits: Array<{ shortSha: string, subject: string }>
 * }} params 渲染输入。
 * @returns {string} 包含起止标记的硬事实 Markdown 块。
 */
export function buildImplementationFactsBlock({ state, numstat, commits }) {
	const fileRows = numstat.length
		? numstat.map((item) => `| \`${item.file}\` | +${item.added} / -${item.deleted} |`)
		: ["| （暂无相对基线的已提交文件变动） | - |"];

	return [
		FACTS_START,
		"## 0. 机器硬事实（CLI 自动生成，勿手改）",
		"",
		`- **基线提交**：\`${state.approvals?.gate2?.planBaselineCommit?.slice(0, 7) ?? state.baseline?.commit?.slice(0, 7) ?? "-"}\` | **提交数**：${commits.length}`,
		`- **验收台账**：\`result.md\` | **验证日志**：\`verification/\``,
		"",
		"| 改动文件 | 增删行 |",
		"|---|---|",
		...fileRows,
		FACTS_END,
	].join("\n");
}

/**
 * 渲染或刷新 `result.md` 及 `implementation.md` 的机器硬事实区块。
 *
 * @param {{ planDir: string, state: object, cwd: string, refreshImplementation?: boolean }} options 参数。
 * @returns {Promise<{ resultPath: string, implementationPath: string | null, acSummary: { total: number, passed: number, failed: number, unverified: number } }>} 渲染结果。
 */
export async function renderPlanArtifacts({ planDir, state, cwd, refreshImplementation = true }) {
	const dir = resolve(planDir);
	const repoCwd = resolveGitCwd(dir, cwd);
	const repoRoot = getRepoRoot(repoCwd);
	const planRelPrefix = repoRoot ? relative(repoRoot, dir).replace(/\\/g, "/") : null;
	const effectivePrefix = planRelPrefix && !planRelPrefix.startsWith("..") ? planRelPrefix : null;

	const reqText = (await readOptionalText(join(dir, "requirements.md"))) ?? "";
	const req = parseRequirements(reqText);
	const manualText = await readOptionalText(join(dir, "manual-test.md"));
	const manualTest = manualText !== null ? parseManualTest(manualText) : null;

	const baseCommit = state.approvals?.gate2?.planBaselineCommit ?? state.baseline?.commit ?? null;
	const headCommit = getHeadCommit(repoCwd);
	const commits = listCommits(baseCommit, headCommit, repoCwd);
	const rawNumstat = getDiffNumstat(baseCommit, headCommit, repoCwd);
	// 排除计划目录内的临时评审包、日志与簿记文件，确保技术文档硬事实表只聚焦真实代码与冻结契约
	const numstat = rawNumstat.filter((item) => !isPlanRuntimeArtifact(item.file, effectivePrefix));

	const resultMd = buildResultMarkdown({ state, acItems: req.items, manualTest, commits });
	const resultPath = join(dir, "result.md");
	await atomicWriteFile(resultPath, resultMd);

	let implementationPath = null;
	if (refreshImplementation) {
		implementationPath = join(dir, "implementation.md");
		const factsBlock = buildImplementationFactsBlock({ state, numstat, commits });
		const existing = await readOptionalText(implementationPath);
		if (existing === null) {
			const skeleton = [
				`# ${state.slug} · 技术实现文档`,
				"",
				factsBlock,
				"",
				"## 1. 先看这一条与评审导航",
				"",
				"- **先看这一条**：<最能改变验收判断的核心变化或风险点>",
				"- **评审顺序**：<按影响排序列出 2--5 个关键文件/符号及要确认的问题>",
				"",
				"## 2. 终态架构与核心逻辑路径",
				"",
				"<结合门 2 蓝图说明最终落地的模块关系、关键数据流与核心路径，必要时附 Mermaid 图；仅在新增核心领域模型时按需补充类型与不变量。>",
				"",
				"## 3. 相对门 2 蓝图的偏离与关键取舍",
				"",
				"<无偏离写「无」；有偏离列出原蓝图、实际做法、原因与影响。>",
				"",
				"## 4. 风险自评与仓库长期文档回流检查",
				"",
				"- **最可能出问题的地方与自评**：<诚实列出边界、未完全覆盖点与残余风险>",
				"- **长期文档回流**：<是否需要更新 `CONTEXT.md`、`DECISIONS.md`、`docs/adr/` 或 `README.md`>",
				"",
			].join("\n");
			await atomicWriteFile(implementationPath, skeleton);
		} else if (existing.includes(FACTS_START) && existing.includes(FACTS_END)) {
			const normalized = normalizeLf(existing);
			const updated = normalized.replace(
				new RegExp(`${FACTS_START}[\\s\\S]*?${FACTS_END}`),
				() => factsBlock,
			);
			await atomicWriteFile(implementationPath, updated);
		}
	}

	const acRows = req.items.map((item) => evaluateAcResult({ acId: item.id, state, manualTest }));
	return {
		resultPath,
		implementationPath,
		acSummary: {
			total: acRows.length,
			passed: acRows.filter((r) => r.status === "通过").length,
			failed: acRows.filter((r) => r.status === "失败").length,
			unverified: acRows.filter((r) => r.status === "未验证").length,
		},
	};
}

/**
 * 根据 `tasks/*.md` 元数据生成 Markdown 任务索引表，供 `plan.md` 直接复用。
 *
 * @param {Map<string, object>} tasksMap 任务契约映射。
 * @returns {string} Markdown 表格文本。
 */
export function renderTaskIndexTable(tasksMap) {
	const ids = [...tasksMap.keys()].sort(compareTaskIds);
	const lines = [
		"| 任务 | 名称 | 类型 | 承接 AC | depends_on | 风险 | 契约文件 |",
		"|---|---|---|---|---|---|---|",
	];
	for (const id of ids) {
		const t = tasksMap.get(id);
		const acText = t.ac.length ? t.ac.join(", ") : "技术不变量";
		const depText = t.dependsOn.length ? t.dependsOn.join(", ") : "无";
		lines.push(`| ${t.id} | ${t.title} | ${t.type} | ${acText} | ${depText} | ${t.risk} | \`tasks/${t.fileName}\` |`);
	}
	return lines.join("\n");
}
