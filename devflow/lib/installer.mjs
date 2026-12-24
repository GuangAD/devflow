/**
 * devflow 跨平台零依赖安装器（取代 Windows 专用 `install.ps1`）。
 *
 * 安装内容：
 * 1. 共享技能 -> `<home>/.agents/skills/<skill>`
 * 2. CLI 运行时（`bin/` + `lib/`） -> `<home>/.agents/devflow/`（彻底修复用户级寻址断链）
 * 3. pi 扩展 -> `<piHome>/agent/extensions/devflow-context-meter.ts`
 * 4. Codex 适配器 -> `<codexHome>/devflow/` + 仅注册 `SessionStart` 单钩子 + `devflow-context` MCP
 * 5. Claude Code 适配 -> `<claudeHome>/skills/<skill>`（8 个技能）+ `<claudeHome>/skills/devflow-context/`（原生 Mod，免改 `settings.json`）
 */
import { spawnSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile, fileExists, readOptionalText } from "./state.mjs";

const MANAGED_MARKER = "managed_by: devflow";
const CODEX_ADAPTER_FILES = ["rollout-usage.mjs", "session-hook.mjs", "context-mcp.mjs"];
const LEGACY_CODEX_FILES = ["context-hook.mjs", "context-usage.mjs"];
const CLAUDE_MOD_NAME = "devflow-context";
const CLAUDE_MOD_FILES = [
	join(".claude-plugin", "plugin.json"),
	join("hooks", "hooks.json"),
	join("hooks", "register.ts"),
];
const LEGACY_HOOK_EVENTS = ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop"];
const DEFAULT_SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 检查路径是否为目录。 */
async function dirExists(targetPath) {
	try {
		return (await stat(targetPath)).isDirectory();
	} catch {
		return false;
	}
}

/**
 * 解析 devflow 包根目录（支持直接传仓库根或 `devflow/` 目录）。
 *
 * @param {string | null} sourceOpt 用户指定的源目录。
 * @returns {Promise<string>} 解析后的 `devflow` 包根路径。
 */
async function resolveSourceRoot(sourceOpt) {
	const candidate = sourceOpt ? resolve(sourceOpt) : DEFAULT_SOURCE;
	if (await dirExists(join(candidate, "core", "skills"))) return candidate;
	const nested = join(candidate, "devflow");
	if (await dirExists(join(nested, "core", "skills"))) return nested;
	throw new Error(`找不到源技能目录：${join(candidate, "core", "skills")}`);
}

/** 判断目标技能目录是否带有 `managed_by: devflow` 托管标记。 */
async function isManagedSkill(skillDir) {
	const skillFile = join(skillDir, "SKILL.md");
	const text = await readOptionalText(skillFile);
	if (text === null) return false;
	return text.split(/\r?\n/).slice(0, 10).some((line) => line.trim() === MANAGED_MARKER);
}

/** 判断一条 Codex hook handler 是否由 devflow（含旧版 `context-hook.mjs` 或新版 `session-hook.mjs`）注册。 */
function isDevflowHookHandler(handler, codexAdapterDest) {
	if (!handler || handler.type !== "command" || typeof handler.command !== "string") return false;
	const cmdLower = handler.command.toLowerCase();
	const newScript = join(codexAdapterDest, "session-hook.mjs").toLowerCase();
	const legacyScript = join(codexAdapterDest, "context-hook.mjs").toLowerCase();
	return cmdLower.includes(newScript) || cmdLower.includes(legacyScript) || cmdLower.includes("session-hook.mjs") || cmdLower.includes("context-hook.mjs");
}

/** 读取 `<codexHome>/hooks.json`，不存在时返回空结构。 */
async function readCodexHooksRoot(hooksFile) {
	const raw = await readOptionalText(hooksFile);
	if (raw === null || !raw.trim()) return { hooks: {} };
	const parsed = JSON.parse(raw);
	if (!parsed || typeof parsed !== "object") return { hooks: {} };
	if (!parsed.hooks || typeof parsed.hooks !== "object") parsed.hooks = {};
	return parsed;
}

/**
 * 更新 Codex `hooks.json`：移除所有旧版/新版 devflow 钩子，仅在 `SessionStart` 挂载 `session-hook.mjs`（若 `install=true`），
 * 完整保留用户其他自定义钩子。
 *
 * @param {string} hooksFile `hooks.json` 路径。
 * @param {string} codexAdapterDest Codex 适配器安装目录。
 * @param {boolean} shouldInstall true 为安装/更新，false 为卸载清理。
 * @returns {Promise<void>}
 */
async function syncCodexHooks(hooksFile, codexAdapterDest, shouldInstall) {
	if (!shouldInstall && !(await fileExists(hooksFile))) return;
	const root = await readCodexHooksRoot(hooksFile);

	for (const eventName of LEGACY_HOOK_EVENTS) {
		const groups = Array.isArray(root.hooks[eventName]) ? root.hooks[eventName] : [];
		const keptGroups = [];
		for (const group of groups) {
			const handlers = Array.isArray(group?.hooks) ? group.hooks : [];
			const keptHandlers = handlers.filter((h) => !isDevflowHookHandler(h, codexAdapterDest));
			if (keptHandlers.length > 0) {
				keptGroups.push({ ...group, hooks: keptHandlers });
			}
		}
		if (keptGroups.length > 0) root.hooks[eventName] = keptGroups;
		else delete root.hooks[eventName];
	}

	if (shouldInstall) {
		const hookScript = join(codexAdapterDest, "session-hook.mjs");
		const hookCommand = `node "${hookScript}"`;
		const existing = Array.isArray(root.hooks.SessionStart) ? root.hooks.SessionStart : [];
		existing.push({
			hooks: [{ type: "command", command: hookCommand, timeout: 10 }],
		});
		root.hooks.SessionStart = existing;
	}

	await atomicWriteFile(hooksFile, `${JSON.stringify(root, null, 2)}\n`);
}

/**
 * 对 Windows `cmd.exe` 命令参数进行安全双引号转义，避免含空格路径（如 `C:\Program Files\...`）被截断。
 *
 * @param {string} arg 原始参数。
 * @returns {string} 转义后的参数片段。
 */
export function quoteWindowsArg(arg) {
	const value = String(arg);
	if (value.length > 0 && !/[\s"&|<>^()]/.test(value)) return value;
	return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
}

/**
 * 拼接适用于 Windows `shell: true` 执行的完整命令行字符串。
 *
 * @param {string} exe 命令名。
 * @param {string[]} args 参数数组。
 * @returns {string} 已安全加引号的命令行。
 */
export function buildWindowsCommand(exe, args) {
	return [exe, ...args].map(quoteWindowsArg).join(" ");
}

/**
 * 清理目标技能目录中不属于当前清单、但带有 `managed_by: devflow` 标记的旧版遗留技能（如 v5 升级残留的 10 个旧名技能）。
 *
 * @param {string} sharedSkillsDir 共享技能目录（`~/.agents/skills`）。
 * @param {Set<string>} activeSkillNames 当前版本保留的技能名集合。
 * @param {string[]} removed 已清理项记录数组。
 * @returns {Promise<void>}
 */
async function cleanupStaleManagedSkills(sharedSkillsDir, activeSkillNames, removed) {
	if (!(await dirExists(sharedSkillsDir))) return;
	const existingEntries = (await readdir(sharedSkillsDir, { withFileTypes: true }))
		.filter((e) => e.isDirectory())
		.sort((a, b) => a.name.localeCompare(b.name));
	for (const entry of existingEntries) {
		if (activeSkillNames.has(entry.name)) continue;
		const dest = join(sharedSkillsDir, entry.name);
		if (await isManagedSkill(dest)) {
			await rm(dest, { recursive: true, force: true });
			removed.push(`skill:${entry.name}`);
		}
	}
}

/** 调用 `codex mcp add / remove` 注册或注销只读 `devflow-context` MCP 服务。 */
function syncCodexMcp({ codexHome, codexAdapterDest, register, skipRegister, warnings }) {
	if (skipRegister) return;
	const mcpScript = join(codexAdapterDest, "context-mcp.mjs");
	const env = { ...process.env, CODEX_HOME: codexHome };
	const args = register
		? ["mcp", "add", "devflow-context", "--", process.execPath, mcpScript]
		: ["mcp", "remove", "devflow-context"];
	const res =
		process.platform === "win32"
			? spawnSync(buildWindowsCommand("codex", args), {
					env,
					encoding: "utf8",
					shell: true,
					windowsHide: true,
				})
			: spawnSync("codex", args, {
					env,
					encoding: "utf8",
					windowsHide: true,
				});
	if (res.error || res.status !== 0) {
		warnings.push(
			register
				? `Codex MCP 自动注册跳过，可手动运行：codex mcp add devflow-context -- "${process.execPath}" "${mcpScript}"`
				: "Codex MCP devflow-context 未注册或无法自动移除",
		);
	}
}

/**
 * 执行 devflow 跨平台安装、校验或卸载。
 *
 * @param {{
 *   source?: string | null,
 *   homeDir?: string | null,
 *   piHome?: string | null,
 *   codexHome?: string | null,
 *   claudeHome?: string | null,
 *   targets?: string[],
 *   verify?: boolean,
 *   uninstall?: boolean,
 *   force?: boolean,
 *   skipCodexRegister?: boolean
 * }} [options] 安装参数。
 * @returns {Promise<{ ok: boolean, action: string, cliPath: string, installed: string[], removed: string[], skipped: string[], warnings: string[], failures: string[] }>} 执行结果。
 */
export async function runInstaller(options = {}) {
	const source = await resolveSourceRoot(options.source ?? null);
	const homeDir = resolve(options.homeDir || homedir());
	const piHome = resolve(options.piHome || join(homeDir, ".pi"));
	const codexHome = resolve(options.codexHome || join(homeDir, ".codex"));
	const claudeHome = resolve(options.claudeHome || join(homeDir, ".claude"));
	const targets = (options.targets ?? ["codex", "pi", "claude"]).map((t) => t.trim().toLowerCase()).filter(Boolean);
	const force = Boolean(options.force);
	const skipCodexRegister = Boolean(options.skipCodexRegister);

	const coreSkillsDir = join(source, "core", "skills");
	const sharedSkillsDir = join(homeDir, ".agents", "skills");
	const cliDestDir = join(homeDir, ".agents", "devflow");
	const cliMarker = join(cliDestDir, ".managed_by_devflow");
	const cliEntryDest = join(cliDestDir, "bin", "devflow.mjs");

	const piExtSource = join(source, "adapters", "pi", "context-meter.ts");
	const piExtDest = join(piHome, "agent", "extensions", "devflow-context-meter.ts");

	const codexSourceDir = join(source, "adapters", "codex");
	const codexDestDir = join(codexHome, "devflow");
	const codexMarker = join(codexDestDir, ".managed_by_devflow");
	const codexHooksFile = join(codexHome, "hooks.json");

	const claudeSkillsDir = join(claudeHome, "skills");
	const claudeModSourceDir = join(source, "adapters", "claude");
	const claudeModDestDir = join(claudeSkillsDir, CLAUDE_MOD_NAME);
	const claudeModMarker = join(claudeModDestDir, ".managed_by_devflow");

	const skillEntries = (await readdir(coreSkillsDir, { withFileTypes: true }))
		.filter((e) => e.isDirectory())
		.sort((a, b) => a.name.localeCompare(b.name));
	const activeSkillNames = new Set(skillEntries.map((e) => e.name));

	const installed = [];
	const removed = [];
	const skipped = [];
	const warnings = [];
	const failures = [];

	if (options.uninstall) {
		if (await dirExists(sharedSkillsDir)) {
			for (const entry of skillEntries) {
				const dest = join(sharedSkillsDir, entry.name);
				if (!(await dirExists(dest))) continue;
				if ((await isManagedSkill(dest)) || force) {
					await rm(dest, { recursive: true, force: true });
					removed.push(`skill:${entry.name}`);
				} else {
					skipped.push(`skill:${entry.name}`);
					warnings.push(`保留非托管技能：${dest}`);
				}
			}
			// 同步清理历史上改名或收拢前的旧托管技能目录
			await cleanupStaleManagedSkills(sharedSkillsDir, activeSkillNames, removed);
		}
		if (await dirExists(cliDestDir)) {
			if ((await fileExists(cliMarker)) || force) {
				await rm(cliDestDir, { recursive: true, force: true });
				removed.push("cli:devflow");
			} else {
				skipped.push("cli:devflow");
			}
		}
		if (targets.includes("pi") && (await fileExists(piExtDest))) {
			await rm(piExtDest, { force: true });
			removed.push("pi:extension");
		}
		if (targets.includes("codex")) {
			await syncCodexHooks(codexHooksFile, codexDestDir, false);
			removed.push("codex:hooks");
			if (await dirExists(codexDestDir)) {
				if ((await fileExists(codexMarker)) || force) {
					await rm(codexDestDir, { recursive: true, force: true });
					removed.push("codex:adapter");
				} else {
					skipped.push("codex:adapter");
				}
			}
			syncCodexMcp({ codexHome, codexAdapterDest: codexDestDir, register: false, skipRegister: skipCodexRegister, warnings });
		}
		if (targets.includes("claude")) {
			if (await dirExists(claudeSkillsDir)) {
				for (const entry of skillEntries) {
					const dest = join(claudeSkillsDir, entry.name);
					if (!(await dirExists(dest))) continue;
					if ((await isManagedSkill(dest)) || force) {
						await rm(dest, { recursive: true, force: true });
						removed.push(`claude:skill:${entry.name}`);
					} else {
						skipped.push(`claude:skill:${entry.name}`);
						warnings.push(`保留非托管 Claude 技能：${dest}`);
					}
				}
				await cleanupStaleManagedSkills(claudeSkillsDir, new Set([...activeSkillNames, CLAUDE_MOD_NAME]), removed);
			}
			if (await dirExists(claudeModDestDir)) {
				if ((await fileExists(claudeModMarker)) || force) {
					await rm(claudeModDestDir, { recursive: true, force: true });
					removed.push(`claude:mod:${CLAUDE_MOD_NAME}`);
				} else {
					skipped.push(`claude:mod:${CLAUDE_MOD_NAME}`);
					warnings.push(`保留非托管 Claude Mod 目录：${claudeModDestDir}`);
				}
			}
		}
		return { ok: true, action: "uninstall", cliPath: cliEntryDest, installed, removed, skipped, warnings, failures };
	}

	if (!options.verify) {
		// 1. 安装共享技能，并清理 v5 升级遗留的旧托管技能目录
		await mkdir(sharedSkillsDir, { recursive: true });
		for (const entry of skillEntries) {
			const dest = join(sharedSkillsDir, entry.name);
			const exists = await dirExists(dest);
			if (exists && !(await isManagedSkill(dest)) && !force) {
				skipped.push(`skill:${entry.name}`);
				warnings.push(`跳过非托管技能：${dest}（使用 --force 覆盖）`);
				continue;
			}
			if (exists) await rm(dest, { recursive: true, force: true });
			await cp(join(coreSkillsDir, entry.name), dest, { recursive: true });
			installed.push(`skill:${entry.name}`);
		}
		await cleanupStaleManagedSkills(sharedSkillsDir, activeSkillNames, removed);

		// 2. 安装 CLI 运行时到 ~/.agents/devflow/（重装只替换 bin/ 与 lib/，保留 logs/ 诊断日志）
		const cliExists = await dirExists(cliDestDir);
		if (cliExists && !(await fileExists(cliMarker)) && !force) {
			skipped.push("cli:devflow");
			warnings.push(`跳过非托管 CLI 目录：${cliDestDir}（使用 --force 覆盖）`);
		} else {
			await mkdir(cliDestDir, { recursive: true });
			await rm(join(cliDestDir, "bin"), { recursive: true, force: true });
			await rm(join(cliDestDir, "lib"), { recursive: true, force: true });
			await cp(join(source, "bin"), join(cliDestDir, "bin"), { recursive: true });
			await cp(join(source, "lib"), join(cliDestDir, "lib"), { recursive: true });
			await atomicWriteFile(cliMarker, `${MANAGED_MARKER}\n`);
			installed.push("cli:devflow");
		}

		// 3. 安装 pi 扩展
		if (targets.includes("pi")) {
			await mkdir(dirname(piExtDest), { recursive: true });
			await cp(piExtSource, piExtDest, { force: true });
			installed.push("pi:extension");
		}

		// 4. 安装 Codex 按需直读适配器 + SessionStart 单钩子 + MCP
		if (targets.includes("codex")) {
			const codexExists = await dirExists(codexDestDir);
			if (codexExists && !(await fileExists(codexMarker)) && !force) {
				skipped.push("codex:adapter");
				warnings.push(`跳过非托管 Codex 适配器目录：${codexDestDir}（使用 --force 覆盖）`);
			} else {
				await mkdir(codexDestDir, { recursive: true });
				for (const file of CODEX_ADAPTER_FILES) {
					await cp(join(codexSourceDir, file), join(codexDestDir, file), { force: true });
				}
				for (const legacyFile of LEGACY_CODEX_FILES) {
					const legacyPath = join(codexDestDir, legacyFile);
					if (await fileExists(legacyPath)) {
						await rm(legacyPath, { force: true });
						removed.push(`codex:${legacyFile}`);
					}
				}
				await atomicWriteFile(codexMarker, `${MANAGED_MARKER}\n`);
				installed.push("codex:adapter");
				await syncCodexHooks(codexHooksFile, codexDestDir, true);
				installed.push("codex:hooks");
				syncCodexMcp({ codexHome, codexAdapterDest: codexDestDir, register: true, skipRegister: skipCodexRegister, warnings });
			}
		}

		// 5. 安装 Claude Code 技能与原生上下文 Mod（~/.claude/skills/devflow-context/，下个会话自动加载，免改 settings.json）
		if (targets.includes("claude")) {
			await mkdir(claudeSkillsDir, { recursive: true });
			for (const entry of skillEntries) {
				const dest = join(claudeSkillsDir, entry.name);
				const exists = await dirExists(dest);
				if (exists && !(await isManagedSkill(dest)) && !force) {
					skipped.push(`claude:skill:${entry.name}`);
					warnings.push(`跳过非托管 Claude 技能：${dest}（使用 --force 覆盖）`);
					continue;
				}
				if (exists) await rm(dest, { recursive: true, force: true });
				await cp(join(coreSkillsDir, entry.name), dest, { recursive: true });
				installed.push(`claude:skill:${entry.name}`);
			}
			await cleanupStaleManagedSkills(claudeSkillsDir, new Set([...activeSkillNames, CLAUDE_MOD_NAME]), removed);

			const modExists = await dirExists(claudeModDestDir);
			if (modExists && !(await fileExists(claudeModMarker)) && !force) {
				skipped.push(`claude:mod:${CLAUDE_MOD_NAME}`);
				warnings.push(`跳过非托管 Claude Mod 目录：${claudeModDestDir}（使用 --force 覆盖）`);
			} else {
				if (modExists) await rm(claudeModDestDir, { recursive: true, force: true });
				for (const relFile of CLAUDE_MOD_FILES) {
					const destFile = join(claudeModDestDir, relFile);
					await mkdir(dirname(destFile), { recursive: true });
					await cp(join(claudeModSourceDir, relFile), destFile, { force: true });
				}
				await atomicWriteFile(claudeModMarker, `${MANAGED_MARKER}\n`);
				installed.push(`claude:mod:${CLAUDE_MOD_NAME}`);
			}
		}
	}

	// 校验安装完整性
	for (const entry of skillEntries) {
		if (skipped.includes(`skill:${entry.name}`)) continue;
		const dest = join(sharedSkillsDir, entry.name);
		if (!(await fileExists(join(dest, "SKILL.md")))) failures.push(`缺少技能 ${entry.name}`);
		else if (!(await isManagedSkill(dest))) failures.push(`技能 ${entry.name} 缺少 ${MANAGED_MARKER} 标记`);
	}
	if (!skipped.includes("cli:devflow") && !(await fileExists(cliEntryDest))) {
		failures.push(`缺少 CLI 入口：${cliEntryDest}`);
	}
	if (targets.includes("pi") && !(await fileExists(piExtDest))) {
		failures.push(`缺少 pi 扩展：${piExtDest}`);
	}
	if (targets.includes("codex") && !skipped.includes("codex:adapter")) {
		for (const file of CODEX_ADAPTER_FILES) {
			if (!(await fileExists(join(codexDestDir, file)))) failures.push(`缺少 Codex 适配器文件：${file}`);
		}
		if (!(await fileExists(codexHooksFile))) {
			failures.push(`缺少 Codex hooks.json：${codexHooksFile}`);
		} else {
			try {
				const root = await readCodexHooksRoot(codexHooksFile);
				const startGroups = Array.isArray(root.hooks.SessionStart) ? root.hooks.SessionStart : [];
				const hasSessionHook = startGroups.some((g) =>
					(g.hooks ?? []).some((h) => typeof h?.command === "string" && h.command.includes("session-hook.mjs")),
				);
				if (!hasSessionHook) failures.push("hooks.json 缺少 SessionStart session-hook.mjs 钩子");
				for (const legacyEvent of ["UserPromptSubmit", "PostToolUse", "Stop"]) {
					const groups = Array.isArray(root.hooks[legacyEvent]) ? root.hooks[legacyEvent] : [];
					const hasLegacy = groups.some((g) =>
						(g.hooks ?? []).some((h) => typeof h?.command === "string" && h.command.includes("context-hook.mjs")),
					);
					if (hasLegacy) failures.push(`hooks.json 仍残留旧高频钩子 ${legacyEvent}`);
				}
			} catch (error) {
				failures.push(`hooks.json 解析失败：${error.message}`);
			}
		}
	}
	if (targets.includes("claude")) {
		for (const entry of skillEntries) {
			if (skipped.includes(`claude:skill:${entry.name}`)) continue;
			const dest = join(claudeSkillsDir, entry.name);
			if (!(await fileExists(join(dest, "SKILL.md")))) failures.push(`缺少 Claude 技能 ${entry.name}`);
			else if (!(await isManagedSkill(dest))) failures.push(`Claude 技能 ${entry.name} 缺少 ${MANAGED_MARKER} 标记`);
		}
		if (!skipped.includes(`claude:mod:${CLAUDE_MOD_NAME}`)) {
			for (const relFile of CLAUDE_MOD_FILES) {
				if (!(await fileExists(join(claudeModDestDir, relFile)))) {
					failures.push(`缺少 Claude Mod 文件：${relFile}`);
				}
			}
		}
	}

	return {
		ok: failures.length === 0,
		action: options.verify ? "verify" : "install",
		cliPath: cliEntryDest,
		installed,
		removed,
		skipped,
		warnings,
		failures,
	};
}
