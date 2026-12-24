import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { buildWindowsCommand } from "../lib/installer.mjs";

const CLI_BIN = resolve("devflow/bin/devflow.mjs");

/** 执行 devflow install CLI 子进程（隔离日志目录）。 */
function runInstall(args, logDir = null) {
	return spawnSync(process.execPath, [CLI_BIN, "install", ...args], {
		env: logDir ? { ...process.env, DEVFLOW_LOG_DIR: logDir } : process.env,
		encoding: "utf8",
		windowsHide: true,
	});
}

test("跨平台安装器：安装 CLI 本体与适配器、迁移清理旧 4-hook、保护非托管技能并干净卸载", async (t) => {
	const home = await mkdtemp(join(tmpdir(), "devflow-v6-install-"));
	t.after(() => rm(home, { recursive: true, force: true }));

	const piHome = join(home, ".pi");
	const codexHome = join(home, ".codex");
	const hooksFile = join(codexHome, "hooks.json");
	const userHookCmd = "node /user/custom-hook.mjs";

	// 预置用户自定义钩子 + 旧版 v5 残留的 4 个 context-hook.mjs 钩子 + 旧版托管技能与旧 Codex 脚本
	const sharedSkillsDir = join(home, ".agents", "skills");
	await mkdir(join(sharedSkillsDir, "devflow-dev"), { recursive: true });
	await writeFile(join(sharedSkillsDir, "devflow-dev", "SKILL.md"), "---\nmanaged_by: devflow\nname: devflow-dev\n---\n", "utf8");
	await mkdir(join(sharedSkillsDir, "my-user-skill"), { recursive: true });
	await writeFile(join(sharedSkillsDir, "my-user-skill", "SKILL.md"), "---\nname: my-user-skill\n---\n", "utf8");

	await mkdir(join(codexHome, "devflow"), { recursive: true });
	await writeFile(join(codexHome, "devflow", ".managed_by_devflow"), "managed_by: devflow\n", "utf8");
	await writeFile(join(codexHome, "devflow", "context-hook.mjs"), "// legacy\n", "utf8");
	await writeFile(join(codexHome, "devflow", "context-usage.mjs"), "// legacy\n", "utf8");

	await mkdir(codexHome, { recursive: true });
	await writeFile(
		hooksFile,
		JSON.stringify(
			{
				hooks: {
					SessionStart: [{ hooks: [{ type: "command", command: 'node "C:\\old\\context-hook.mjs"', timeout: 10 }] }],
					UserPromptSubmit: [
						{ hooks: [{ type: "command", command: userHookCmd, timeout: 10 }] },
						{ hooks: [{ type: "command", command: 'node "C:\\old\\context-hook.mjs"', timeout: 10 }] },
					],
					PostToolUse: [{ hooks: [{ type: "command", command: 'node "C:\\old\\context-hook.mjs"', timeout: 10 }] }],
					Stop: [{ hooks: [{ type: "command", command: 'node "C:\\old\\context-hook.mjs"', timeout: 10 }] }],
				},
			},
			null,
			2,
		),
		"utf8",
	);

	const baseArgs = [
		"--home",
		home,
		"--pi-home",
		piHome,
		"--codex-home",
		codexHome,
		"--targets",
		"codex,pi",
		"--skip-codex-register",
		"--json",
	];

	const testLogDir = join(home, ".test-logs");

	// 1. 安装 + 幂等重装（同时验证 v5 遗留托管技能与旧 Codex 文件被自动清理、用户无关技能保留、重装不丢失 logs/）
	const install1 = runInstall(baseArgs, testLogDir);
	assert.equal(install1.status, 0, install1.stdout + install1.stderr);
	const installedSkillDirs = (await readdir(sharedSkillsDir)).sort();
	assert.equal(installedSkillDirs.includes("devflow-dev"), false);
	assert.equal(installedSkillDirs.includes("my-user-skill"), true);
	const codexFiles = (await readdir(join(codexHome, "devflow"))).sort();
	assert.equal(codexFiles.includes("context-hook.mjs"), false);
	assert.equal(codexFiles.includes("context-usage.mjs"), false);

	const cliLogsDir = join(home, ".agents", "devflow", "logs");
	await mkdir(cliLogsDir, { recursive: true });
	await writeFile(join(cliLogsDir, "cli.jsonl"), '{"message":"keep-me"}\n', "utf8");

	const install2 = runInstall(baseArgs, testLogDir);
	assert.equal(install2.status, 0, install2.stdout + install2.stderr);
	assert.equal(await readFile(join(cliLogsDir, "cli.jsonl"), "utf8"), '{"message":"keep-me"}\n');

	// 2. 验证安装到 ~/.agents/devflow/ 的 CLI 本体可独立运行（彻底修复用户级寻址断链）
	const installedCli = join(home, ".agents", "devflow", "bin", "devflow.mjs");
	const cliHelp = spawnSync(process.execPath, [installedCli, "--help"], { encoding: "utf8", windowsHide: true });
	assert.equal(cliHelp.status, 0, cliHelp.stderr);
	assert.match(cliHelp.stdout, /devflow install/);

	// 3. 验证 hooks.json：旧 4-hook 已清零，只剩 SessionStart 的 session-hook.mjs，且用户钩子完好保留
	const hooksAfterInstall = JSON.parse(await readFile(hooksFile, "utf8"));
	assert.equal(hooksAfterInstall.hooks.SessionStart.length, 1);
	assert.match(hooksAfterInstall.hooks.SessionStart[0].hooks[0].command, /session-hook\.mjs/);
	assert.equal(hooksAfterInstall.hooks.PostToolUse, undefined);
	assert.equal(hooksAfterInstall.hooks.Stop, undefined);
	assert.equal(hooksAfterInstall.hooks.UserPromptSubmit.length, 1);
	assert.equal(hooksAfterInstall.hooks.UserPromptSubmit[0].hooks[0].command, userHookCmd);

	// 4. --verify 通过
	const verifyRes = runInstall([...baseArgs, "--verify"], testLogDir);
	assert.equal(verifyRes.status, 0, verifyRes.stdout + verifyRes.stderr);

	// 5. --uninstall 干净移除托管文件但保留用户钩子与用户非托管技能
	const uninstallRes = runInstall([...baseArgs, "--uninstall"], testLogDir);
	assert.equal(uninstallRes.status, 0, uninstallRes.stdout + uninstallRes.stderr);
	assert.deepEqual(await readdir(join(home, ".agents", "skills")), ["my-user-skill"]);
	await assert.rejects(() => readdir(join(home, ".agents", "devflow")));
	await assert.rejects(() => readdir(join(codexHome, "devflow")));

	const hooksAfterUninstall = JSON.parse(await readFile(hooksFile, "utf8"));
	assert.equal(hooksAfterUninstall.hooks.SessionStart, undefined);
	assert.equal(hooksAfterUninstall.hooks.UserPromptSubmit[0].hooks[0].command, userHookCmd);

	// 6. 保护非托管技能，--force 时才覆盖
	const firstSkill = (await readdir(resolve("devflow/core/skills"))).sort()[0];
	const customSkillDir = join(home, ".agents", "skills", firstSkill);
	await mkdir(customSkillDir, { recursive: true });
	await writeFile(join(customSkillDir, "SKILL.md"), "---\nname: custom-user-skill\n---\n", "utf8");

	assert.equal(runInstall(baseArgs, testLogDir).status, 0);
	assert.equal(await readFile(join(customSkillDir, "SKILL.md"), "utf8"), "---\nname: custom-user-skill\n---\n");

	assert.equal(runInstall([...baseArgs, "--force"], testLogDir).status, 0);
	assert.match(await readFile(join(customSkillDir, "SKILL.md"), "utf8"), /^managed_by: devflow$/m);
});

test("buildWindowsCommand 对含空格的路径参数安全加引号", () => {
	const cmd = buildWindowsCommand("codex", [
		"mcp",
		"add",
		"devflow-context",
		"--",
		"C:\\Program Files\\nodejs\\node.exe",
		"C:\\Users\\my user\\.codex\\devflow\\context-mcp.mjs",
	]);
	assert.equal(
		cmd,
		'codex mcp add devflow-context -- "C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\my user\\.codex\\devflow\\context-mcp.mjs"',
	);
});

test("跨平台安装器（claude 目标）：安装 8 技能与原生 Mod、保护用户技能与 settings.json 并干净卸载", async (t) => {
	const home = await mkdtemp(join(tmpdir(), "devflow-v6-install-claude-"));
	t.after(() => rm(home, { recursive: true, force: true }));

	const claudeHome = join(home, ".claude");
	const claudeSkillsDir = join(claudeHome, "skills");
	const settingsFile = join(claudeHome, "settings.json");
	const testLogDir = join(home, ".test-logs");

	// 预置用户已有技能、旧版托管技能和 settings.json
	await mkdir(join(claudeSkillsDir, "user-pdf"), { recursive: true });
	await writeFile(join(claudeSkillsDir, "user-pdf", "SKILL.md"), "---\nname: user-pdf\n---\n", "utf8");
	await mkdir(join(claudeSkillsDir, "devflow-dev"), { recursive: true });
	await writeFile(
		join(claudeSkillsDir, "devflow-dev", "SKILL.md"),
		"---\nmanaged_by: devflow\nname: devflow-dev\n---\n",
		"utf8",
	);
	const originalSettings = JSON.stringify({ model: "sonnet", hooks: { SessionStart: [] } }, null, 2);
	await writeFile(settingsFile, originalSettings, "utf8");

	const args = ["--home", home, "--claude-home", claudeHome, "--targets", "claude", "--json"];

	// 1. 安装 + 校验
	const installRes = runInstall(args, testLogDir);
	assert.equal(installRes.status, 0, installRes.stdout + installRes.stderr);

	const dirs = (await readdir(claudeSkillsDir)).sort();
	assert.equal(dirs.includes("user-pdf"), true);
	assert.equal(dirs.includes("devflow-dev"), false);
	assert.equal(dirs.includes("devflow"), true);
	assert.equal(dirs.includes("devflow-diagnose"), true);
	assert.equal(dirs.includes("devflow-context"), true);

	// 确认 Mod 只安装运行所需文件，不拷贝测试文件，且完全不改动 settings.json
	const modHooksFiles = (await readdir(join(claudeSkillsDir, "devflow-context", "hooks"))).sort();
	assert.deepEqual(modHooksFiles, ["hooks.json", "register.ts"]);
	assert.equal(await readFile(settingsFile, "utf8"), originalSettings);

	// 2. --verify 通过
	const verifyRes = runInstall([...args, "--verify"], testLogDir);
	assert.equal(verifyRes.status, 0, verifyRes.stdout + verifyRes.stderr);

	// 3. --uninstall 仅移除托管技能与 devflow-context Mod，完整保留 user-pdf 与 settings.json
	const uninstallRes = runInstall([...args, "--uninstall"], testLogDir);
	assert.equal(uninstallRes.status, 0, uninstallRes.stdout + uninstallRes.stderr);
	assert.deepEqual(await readdir(claudeSkillsDir), ["user-pdf"]);
	assert.equal(await readFile(settingsFile, "utf8"), originalSettings);
});
