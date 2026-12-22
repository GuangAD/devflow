import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const core = join(root, "core");
const coreSkills = join(core, "skills");
const expectedSkills = [
	"devflow-code-review",
	"devflow-debugging",
	"devflow-dev",
	"devflow-dev-backlog",
	"devflow-dev-doc",
	"devflow-dev-onboard",
	"devflow-dev-resume",
	"devflow-dev-review",
	"devflow-domain-docs",
	"devflow-grilling",
	"devflow-tdd",
	"devflow-verification",
];
const byteLimit = 20_000;

let failed = 0;

function note(message) {
	console.error(`FAIL  ${message}`);
	failed += 1;
}

async function walk(dir, suffix) {
	const entries = await readdir(dir, { withFileTypes: true });
	const found = [];
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...await walk(path, suffix));
		else if (entry.name.endsWith(suffix)) found.push(path);
	}
	return found.sort();
}

async function exists(path) {
	try {
		await stat(path);
		return true;
	} catch {
		return false;
	}
}

async function includes(path, needle) {
	return (await readFile(path, "utf8")).includes(needle);
}

const dirExists = async (path) => {
	try {
		return (await readdir(path, { withFileTypes: true })).length >= 0;
	} catch {
		return false;
	}
};

console.log("== 1. SKILL.md 字节数 ==");
for (const file of await walk(coreSkills, "SKILL.md")) {
	const { size } = await stat(file);
	console.log(size >= byteLimit
		? `FAIL  ${size}  ${relative(root, file)}`
		: `ok    ${size}  ${relative(root, file)}`);
	if (size >= byteLimit) failed += 1;
}

console.log("\n== 2. skill 引用的 references 存在 ==");
for (const file of await walk(coreSkills, "SKILL.md")) {
	const text = await readFile(file, "utf8");
	const refs = [...text.matchAll(/references\/[A-Za-z0-9._/-]+\.md/g)].map((match) => match[0]);
	for (const ref of new Set(refs)) {
		const skillDir = file.slice(0, file.lastIndexOf("SKILL.md"));
		if ((await exists(join(skillDir, ref))) || (await exists(join(coreSkills, ref))) || (await exists(join(coreSkills, "devflow-dev", ref)))) continue;
		note(`缺失 ${ref}（引用于 ${relative(root, file)}）`);
	}
}
if (failed === 0) console.log("ok");

console.log("\n== 2a. 共享 skills 命名与安装脚本 ==");
const actualSkills = (await readdir(coreSkills, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
if (JSON.stringify(actualSkills) !== JSON.stringify(expectedSkills)) {
	note(`技能目录与预期不一致：${actualSkills.join(", ")}`);
}
for (const name of expectedSkills) {
	const skillFile = join(coreSkills, name, "SKILL.md");
	if (!(await exists(skillFile))) {
		note(`缺技能入口 ${name}`);
		continue;
	}
	const text = await readFile(skillFile, "utf8");
	if (!new RegExp(`^name:\\s*${name}\\s*$`, "m").test(text)) note(`${name} 的 name 与目录不一致`);
	if (!text.includes("managed_by: devflow")) note(`${name} 缺 managed_by 标记`);
}
if (!(await exists(join(root, "install.ps1")))) note("缺 install.ps1");
if (!(await exists(join(core, "CAPABILITIES.md")))) note("缺宿主能力契约");
if (failed === 0) console.log("ok");

console.log("\n== 3. core 不再引用旧产物 ==");
const oldConcepts = ["brief-template", "tech-spec-template", "task-spec-template", "plan-template", "completion-report-template", "manual-test-template", "self-check.md", "slice.md"];
for (const dir of ["devflow-dev", "devflow-code-review", "devflow-tdd", "devflow-verification", "devflow-grilling", "devflow-domain-docs"]) {
	for (const file of await walk(join(coreSkills, dir), ".md")) {
		const text = await readFile(file, "utf8");
		for (const concept of oldConcepts) {
			if (text.includes(concept)) note(`${concept} 残留于 ${relative(root, file)}`);
		}
	}
}
if (failed === 0) console.log("ok");

console.log("\n== 4. 模板与关键状态齐全 ==");
const templates = ["requirements", "plan", "task", "spec", "run", "result", "manual-test", "implementation", "decisions", "implementer-prompt"];
for (const name of templates) {
	if (!(await exists(join(coreSkills, "devflow-dev", "references", "templates", `${name}.md`)))) note(`缺模板 ${name}.md`);
}
const required = [
	["devflow-dev/references/acceptance.md", "manual-test.md"],
	["devflow-dev/references/templates/result.md", "manual-test.md"],
	["devflow-dev/references/acceptance.md", "implementation.md"],
	["devflow-dev/references/templates/result.md", "implementation.md"],
	["devflow-dev/SKILL.md", "implementation.md"],
	["devflow-dev/references/templates/implementation.md", "flowchart"],
	["devflow-dev/references/templates/implementation.md", "sequenceDiagram"],
	["devflow-dev/references/templates/implementation.md", "本次改动总览"],
	["devflow-dev/references/templates/implementation.md", "核心实现思路"],
	["devflow-dev/references/templates/implementation.md", "不设固定条数"],
	["devflow-dev/references/templates/implementation.md", "评审导航"],
	["devflow-dev/references/templates/implementation.md", "模块关系与外部边界"],
	["devflow-dev/references/templates/implementation.md", "可触发场景"],
	["devflow-dev/references/templates/implementation.md", "类型、类与数据结构"],
	["devflow-dev/references/templates/implementation.md", "类型关系图"],
	["devflow-dev/references/templates/implementation.md", "函数与方法实现"],
	["devflow-dev/references/templates/implementation.md", "设计决策、失败模式与自评"],
	["devflow-dev/references/templates/implementation.md", "关键设计决策与替代方案"],
	["devflow-dev/references/templates/implementation.md", "可能出问题的地方"],
	["devflow-dev/references/templates/implementation.md", "验证证据与可信度"],
	["devflow-dev/references/templates/implementation.md", "需要你判断的点与资料索引"],
	["devflow-dev/references/templates/implementation.md", "批准蓝图"],
	["devflow-dev/references/templates/plan.md", "实现蓝图"],
	["devflow-dev/references/planning.md", "实现蓝图"],
	["devflow-dev/references/templates/run.md", "## 耗时账"],
	["devflow-dev/references/templates/run.md", "### 阶段耗时"],
	["devflow-dev/references/templates/run.md", "### 任务耗时"],
	["devflow-dev/references/templates/run.md", "评审与修复"],
	["devflow-dev/references/templates/result.md", "耗时摘要"],
	["devflow-dev/references/acceptance.md", "耗时账"],
	["devflow-dev/references/planning.md", "tasks/Tn.md"],
	["devflow-dev/references/templates/plan.md", "任务索引"],
	["devflow-dev/references/templates/plan.md", "tasks/T1.md"],
	["devflow-dev/SKILL.md", "tasks/Tn.md"],
	["devflow-dev/references/planning.md", "templates/spec.md"],
	["devflow-dev/references/templates/plan.md", "spec.md"],
	["devflow-dev/references/planning.md", "plan_hash"],
	["devflow-grilling/SKILL.md", "❓ **Q1** - **"],
	["devflow-grilling/SKILL.md", "➡️ "],
	["devflow-dev/references/planning.md", "有序或无序列表"],
	["devflow-dev/references/templates/task.md", "签名"],
	["devflow-dev/references/templates/spec.md", "签名"],
	["devflow-dev/references/templates/task.md", "用途"],
	["devflow-dev/references/templates/spec.md", "用途"],
	["devflow-dev/references/planning.md", "说明用途"],
	["devflow-code-review/SKILL.md", "独立 reviewer subagent"],
	["devflow-dev/references/execution.md", "不使用上下文判据"],
	["devflow-dev/references/execution.md", "所有任务评审与整特性终审都必须由独立 reviewer subagent"],
	["devflow-dev/references/execution.md", "新上下文窗口"],
	["devflow-dev/references/execution.md", "不需要在任务中再次索要授权"],
	["devflow-dev/references/templates/implementer-prompt.md", "新上下文窗口"],
	["devflow-code-review/references/reviewer-prompt.md", "新上下文窗口"],
];
for (const [file, needle] of required) {
	if (!(await includes(join(coreSkills, file), needle))) note(`${file} 缺少 ${needle}`);
}
for (const phase of ["draft-requirements", "awaiting-gate-1", "draft-plan", "awaiting-gate-2", "developing", "awaiting-gate-3", "accepted"]) {
	if (!(await includes(join(coreSkills, "devflow-dev", "SKILL.md"), phase))) note(`devflow-dev/SKILL.md 缺状态 ${phase}`);
}
if (failed === 0) console.log("ok");

console.log("\n== 5. frontmatter 完整 ==");
for (const file of await walk(coreSkills, "SKILL.md")) {
	const head = (await readFile(file, "utf8")).split("\n").slice(0, 5).join("\n");
	if (!/^name:/m.test(head)) note(`缺 name  ${relative(root, file)}`);
	if (!/^description:/m.test(head)) note(`缺 description  ${relative(root, file)}`);
}
if (failed === 0) console.log("ok");

console.log("\n== 6. Markdown 代码围栏成对 ==");
for (const file of await walk(coreSkills, ".md")) {
		const text = await readFile(file, "utf8");
		const fences = text.split("\n").filter((line) => line.startsWith("```")).length;
		if (fences % 2 !== 0) note(`围栏为奇数 ${relative(root, file)} (${fences})`);
}
if (failed === 0) console.log("ok");

console.log("\n== 7. 无冗余 prompts/旧安装脚本 ==");
if (await dirExists(join(root, "adapters"))) note("devflow/adapters 目录仍存在");
if (await dirExists(join(root, "prompts"))) note("devflow/prompts 目录仍存在");
if (await exists(join(root, "install.sh"))) note("旧 devflow/install.sh 仍存在");
if (failed === 0) console.log("ok");

console.log("\n== 8. Codex 上下文适配器 ==");
for (const file of ["context-usage.mjs", "context-hook.mjs", "context-mcp.mjs"]) {
	if (!(await exists(join(root, "codex", file)))) note(`缺 Codex 适配器 codex/${file}`);
}
const codexAdapterDir = join(root, "codex");
for (const file of await walk(codexAdapterDir, ".mjs")) {
	const text = await readFile(file, "utf8");
	if (/from\s+["'](?!node:|\.\.?\/)/.test(text)) note(`Codex 适配器含外部依赖 ${relative(root, file)}`);
}
if (failed === 0) console.log("ok");

console.log(failed === 0 ? "\nPASS" : "\nFAILED");
process.exit(failed === 0 ? 0 : 1);
