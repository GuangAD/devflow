import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";

const DEVFLOW_ROOT = resolve("devflow");
const CORE_SKILLS = join(DEVFLOW_ROOT, "core", "skills");

/** v6 期望的 8 个高内聚共享技能目录（7 核心开发技能 + 1 独立诊断技能）。 */
const EXPECTED_SKILLS = [
	"devflow",
	"devflow-debug",
	"devflow-diagnose",
	"devflow-docs",
	"devflow-grilling",
	"devflow-inspect",
	"devflow-review",
	"devflow-tdd",
];

/** 总技能体积硬预算（35 KB），防止提示词再度膨胀。 */
const TOTAL_SKILLS_BUDGET_BYTES = 35_000;

/** 递归收集目录下指定后缀的全部文件。 */
async function walkFiles(dir, suffix) {
	const entries = await readdir(dir, { withFileTypes: true });
	const found = [];
	for (const entry of entries) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...(await walkFiles(fullPath, suffix)));
		else if (entry.name.endsWith(suffix)) found.push(fullPath);
	}
	return found.sort();
}

test("核心技能清单严格为 8 个，frontmatter 完整且总体积在 35 KB 预算内", async () => {
	const actual = (await readdir(CORE_SKILLS, { withFileTypes: true }))
		.filter((e) => e.isDirectory())
		.map((e) => e.name)
		.sort();
	assert.deepEqual(actual, EXPECTED_SKILLS);

	for (const name of EXPECTED_SKILLS) {
		const skillPath = join(CORE_SKILLS, name, "SKILL.md");
		const text = await readFile(skillPath, "utf8");
		const size = Buffer.byteLength(text, "utf8");
		const limit = name === "devflow" ? 6_000 : 4_000;
		assert.ok(size <= limit, `${name}/SKILL.md (${size} bytes) 超过预算 ${limit} bytes`);
		assert.match(text, /^managed_by:\s*devflow\s*$/m, `${name} 缺少 managed_by 标记`);
		assert.match(text, new RegExp(`^name:\\s*${name}\\s*$`, "m"), `${name} 的 name 与目录不一致`);
		assert.match(text, /^description:\s*.+$/m, `${name} 缺少 description`);
	}

	const allMd = await walkFiles(CORE_SKILLS, ".md");
	let totalBytes = 0;
	for (const file of allMd) {
		totalBytes += (await stat(file)).size;
	}
	assert.ok(
		totalBytes <= TOTAL_SKILLS_BUDGET_BYTES,
		`全部技能与模板总计 ${totalBytes} bytes，超过预算 ${TOTAL_SKILLS_BUDGET_BYTES} bytes`,
	);
});

test("所有技能 Markdown 的相对引用有效、代码围栏成对且无全角破折号残留", async () => {
	const allMd = await walkFiles(CORE_SKILLS, ".md");
	for (const file of allMd) {
		const text = await readFile(file, "utf8");
		const rel = relative(DEVFLOW_ROOT, file);

		const fences = text.split(/\r?\n/).filter((line) => line.trimStart().startsWith("```")).length;
		assert.equal(fences % 2, 0, `${rel} 代码围栏为奇数 (${fences})`);
		assert.equal(text.includes("——"), false, `${rel} 不应包含全角破折号 ——`);

		const refs = [...text.matchAll(/\]\(((?:references|templates)\/[A-Za-z0-9._/-]+\.md)\)/g)].map((m) => m[1]);
		for (const ref of refs) {
			const target = join(dirname(file), ref);
			const info = await stat(target).catch(() => null);
			assert.ok(info?.isFile(), `${rel} 引用了不存在的文件：${ref}`);
		}
	}
});

test("CLI 与 Codex 适配器保持零外部运行时依赖", async () => {
	const codeDirs = [join(DEVFLOW_ROOT, "bin"), join(DEVFLOW_ROOT, "lib"), join(DEVFLOW_ROOT, "adapters", "codex")];
	for (const dir of codeDirs) {
		for (const file of await walkFiles(dir, ".mjs")) {
			const text = await readFile(file, "utf8");
			const rel = relative(DEVFLOW_ROOT, file);
			assert.equal(
				/from\s+["'](?!node:|\.\.?\/)/.test(text),
				false,
				`${rel} 引入了外部依赖，违反零运行时依赖原则`,
			);
		}
	}
});
