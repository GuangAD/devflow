import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const script = join(root, "install.ps1");
const source = root;
const firstSkill = "devflow-code-review";
const home = await mkdtemp(join(tmpdir(), "devflow-install-smoke-"));
const codexHome = join(home, ".codex");
const hooksFile = join(codexHome, "hooks.json");
const existingHookCommand = "C:/existing/codex-hook.cmd";

/** 检查 hooks.json 中是否存在 devflow hook 命令。 */
function findDevflowHookCommands(rootObject) {
	const commands = [];
	for (const event of ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop"]) {
		for (const group of rootObject.hooks?.[event] ?? []) {
			for (const handler of group.hooks ?? []) {
				if (typeof handler.command === "string" && handler.command.includes("context-hook.mjs")) {
					commands.push(`${event}:${handler.command}`);
				}
			}
		}
	}
	return commands;
}

/** 检查 hooks.json 中是否保留既有钩子。 */
function findExistingHookCommands(rootObject) {
	const commands = [];
	for (const event of ["UserPromptSubmit", "PostToolUse"]) {
		for (const group of rootObject.hooks?.[event] ?? []) {
			for (const handler of group.hooks ?? []) {
				if (handler.command === existingHookCommand) commands.push(`${event}:${handler.command}`);
			}
		}
	}
	return commands;
}

try {
	await mkdir(codexHome, { recursive: true });
	await writeFile(
		hooksFile,
		JSON.stringify(
			{
				hooks: {
					UserPromptSubmit: [{ hooks: [{ type: "command", command: existingHookCommand, timeout: 10 }] }],
					PostToolUse: [{ hooks: [{ type: "command", command: existingHookCommand, timeout: 10 }] }],
				},
			},
			null,
			2,
		),
		"utf8",
	);
	const run = (extra) => spawnSync("powershell", [
		"-NoProfile",
		"-ExecutionPolicy", "Bypass",
		"-File", script,
		"-Source", source,
		"-HomeDir", home,
		"-PiHome", join(home, ".pi"),
		"-CodexHome", codexHome,
		"-Targets", "codex,pi",
		"-SkipCodexRegister",
		...extra,
	], { encoding: "utf8" });

	const install = run([]);
	assert.equal(install.status, 0, install.stderr || install.stdout);
	const reinstall = run([]);
	assert.equal(reinstall.status, 0, reinstall.stderr || reinstall.stdout);

	const skillNames = await readdir(join(home, ".agents", "skills"));
	assert.equal(skillNames.filter((name) => name.startsWith("devflow-")).length, 12);
	for (const name of skillNames) {
		const children = await readdir(join(home, ".agents", "skills", name));
		assert.equal(children.some((child) => child.startsWith("devflow-")), false, `nested skill copy in ${name}`);
		const text = await readFile(join(home, ".agents", "skills", name, "SKILL.md"), "utf8");
		assert.match(text, /^managed_by: devflow$/m);
	}
	const extension = await readFile(join(home, ".pi", "agent", "extensions", "devflow-context-meter.ts"), "utf8");
	assert.match(extension, /registerTool\(/);

	const codexAdapterFiles = await readdir(join(codexHome, "devflow"));
	for (const file of ["context-usage.mjs", "context-hook.mjs", "context-mcp.mjs"]) {
		assert.equal(codexAdapterFiles.includes(file), true, `missing codex adapter ${file}`);
	}
	const installedHooks = JSON.parse(await readFile(hooksFile, "utf8"));
	assert.deepEqual(findDevflowHookCommands(installedHooks).length, 4);
	assert.deepEqual(findExistingHookCommands(installedHooks).length, 2);

	assert.equal(run(["-Verify"]).status, 0);
	assert.equal(run(["-Uninstall"]).status, 0);
	assert.deepEqual(await readdir(join(home, ".agents", "skills")), []);
	await assert.rejects(readdir(join(codexHome, "devflow")));
	const uninstalledHooks = JSON.parse(await readFile(hooksFile, "utf8"));
	assert.deepEqual(findDevflowHookCommands(uninstalledHooks), []);
	assert.equal(findExistingHookCommands(uninstalledHooks).length, 2);

	const firstSkillDir = join(home, ".agents", "skills", firstSkill);
	await mkdir(firstSkillDir, { recursive: true });
	await writeFile(join(firstSkillDir, "SKILL.md"), "---\nname: hand-written\n---\n", "utf8");
	assert.equal(run([]).status, 0);
	assert.equal(await readFile(join(firstSkillDir, "SKILL.md"), "utf8"), "---\nname: hand-written\n---\n");
	assert.equal(run(["-Force"]).status, 0);
	assert.deepEqual((await readdir(firstSkillDir)).sort(), ["SKILL.md", "references"]);
	assert.match(await readFile(join(firstSkillDir, "SKILL.md"), "utf8"), /^managed_by: devflow$/m);
	console.log("PASS install smoke");
} finally {
	await rm(home, { recursive: true, force: true });
}
