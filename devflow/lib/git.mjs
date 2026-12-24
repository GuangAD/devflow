/**
 * devflow 只读 Git 取证、代码指纹计算与评审 diff 打包模块。
 *
 * 绝不修改用户 `.git/index` 或执行任何破坏性 Git 操作。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { normalizeLf } from "./parser.mjs";
import { atomicWriteFile, readOptionalText } from "./state.mjs";

/** Git 命令输出最大缓冲（32 MB），防止较大 diff 被截断。 */
const GIT_MAX_BUFFER = 32 * 1024 * 1024;

/**
 * 执行只读 Git 子进程命令（参数数组直传，不经过 shell）。
 *
 * @param {string[]} args Git 子命令与参数。
 * @param {string} cwd 工作目录。
 * @returns {{ ok: boolean, status: number, stdout: string, stderr: string }} 执行结果。
 */
export function runGit(args, cwd) {
	const result = spawnSync("git", args, {
		cwd,
		encoding: "utf8",
		maxBuffer: GIT_MAX_BUFFER,
		windowsHide: true,
	});
	return {
		ok: result.status === 0,
		status: result.status ?? 1,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
	};
}

/**
 * 获取当前目录所属 Git 仓库根路径。
 *
 * @param {string} cwd 工作目录。
 * @returns {string | null} 仓库根绝对路径；不在仓库内时返回 null。
 */
export function getRepoRoot(cwd) {
	const res = runGit(["rev-parse", "--show-toplevel"], cwd);
	return res.ok ? resolve(res.stdout.trim()) : null;
}

/**
 * 优先按 `planDir` 向上定位其所属 Git 仓库根，修复跨目录调用 `devflow check / render / gate` 时误用当前 shell 目录的问题。
 *
 * @param {string | null | undefined} planDir 计划目录路径。
 * @param {string} fallbackCwd 回退工作目录。
 * @returns {string} 目标仓库根或回退工作目录。
 */
export function resolveGitCwd(planDir, fallbackCwd) {
	if (planDir) {
		const target = resolve(planDir);
		const fromPlan = getRepoRoot(target) ?? getRepoRoot(dirname(target));
		if (fromPlan) return fromPlan;
	}
	return getRepoRoot(fallbackCwd) ?? resolve(fallbackCwd);
}

/**
 * 检查相对路径是否已被 Git 忽略（`.gitignore` 或 `.git/info/exclude`）。
 *
 * @param {string} relPath 相对仓库根路径。
 * @param {string} cwd 工作目录。
 * @returns {boolean} 是否被忽略。
 */
export function isPathIgnored(relPath, cwd) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot) return false;
	const res = runGit(["check-ignore", "-q", "--", relPath], repoRoot);
	return res.ok;
}

/**
 * 确保当前仓库将 `**\/.review/` 纳入 Git 忽略规则。
 *
 * 若仓库 `.gitignore` 尚未忽略 `.review/`，自动幂等写入 `.git/info/exclude`（Git 本地私有排除文件），
 * 既杜绝临时评审包被误提交污染 Git 历史，又不修改用户的 `.gitignore` 文件。
 *
 * @param {string} cwd 仓库内目录。
 * @returns {Promise<{ excluded: boolean, addedToInfoExclude: boolean }>} 处理结果。
 */
export async function ensureReviewExcluded(cwd) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot) return { excluded: false, addedToInfoExclude: false };
	if (isPathIgnored("docs/plans/.review/check.md", repoRoot)) {
		return { excluded: true, addedToInfoExclude: false };
	}

	const gitDirRes = runGit(["rev-parse", "--git-dir"], repoRoot);
	if (!gitDirRes.ok) return { excluded: false, addedToInfoExclude: false };
	const gitDir = resolve(repoRoot, gitDirRes.stdout.trim());
	const excludeFile = join(gitDir, "info", "exclude");
	const existing = (await readOptionalText(excludeFile)) ?? "";
	const lines = normalizeLf(existing)
		.split("\n")
		.map((l) => l.trim());
	if (lines.includes("**/.review/") || lines.includes(".review/")) {
		return { excluded: true, addedToInfoExclude: false };
	}

	await mkdir(dirname(excludeFile), { recursive: true });
	const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
	await appendFile(excludeFile, `${prefix}# devflow temporary review packages\n**/.review/\n`, "utf8");
	return { excluded: true, addedToInfoExclude: true };
}

/**
 * 获取当前 `HEAD` 提交哈希。
 *
 * @param {string} cwd 工作目录。
 * @returns {string | null} 完整 SHA-1；尚无提交或非仓库返回 null。
 */
export function getHeadCommit(cwd) {
	const res = runGit(["rev-parse", "--verify", "HEAD"], cwd);
	return res.ok ? res.stdout.trim() : null;
}

/**
 * 解析 `git -c core.quotepath=false status --porcelain=v1 -uall -z` 输出的 NUL 分隔条目。
 *
 * 使用 `-uall -z` 同时彻底解决两个边界问题：
 * 1. 未跟踪新目录会逐个展开为真实文件，避免 `readFile` 遇 `EISDIR` 导致目录内改动隐身；
 * 2. 中文或特殊字符路径原样输出，不被 git 八进制转义。
 *
 * @param {string} rawStdout git status `-z` 原始输出。
 * @returns {Array<{ code: string, path: string }>} 状态码与相对路径列表。
 */
export function parsePorcelainZ(rawStdout) {
	if (!rawStdout) return [];
	const parts = rawStdout.split("\0");
	const entries = [];
	for (let i = 0; i < parts.length; i += 1) {
		const token = parts[i];
		if (!token || token.length < 4) continue;
		const code = token.slice(0, 2);
		const pathPart = token.slice(3);
		entries.push({ code, path: pathPart });
		if (code[0] === "R" || code[0] === "C" || code[1] === "R" || code[1] === "C") {
			i += 1;
		}
	}
	return entries;
}

/**
 * 检查当前 Git 工作区是否干净（排除 `.review/` 等被 `.gitignore` 忽略的文件）。
 *
 * @param {string} cwd 工作目录。
 * @returns {{ clean: boolean, statusLines: string[] }} 干净状态与变更条目列表。
 */
export function checkWorkingTreeClean(cwd) {
	const res = runGit(["-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall", "-z"], cwd);
	if (!res.ok) throw new Error(`git status 失败：${res.stderr.trim()}`);
	const entries = parsePorcelainZ(res.stdout);
	const statusLines = entries.map((item) => `${item.code} ${item.path}`);
	return { clean: statusLines.length === 0, statusLines };
}

/**
 * 判断 `baseCommit` 是否为 `headCommit` 的祖先提交。
 *
 * @param {string} baseCommit 起点提交。
 * @param {string} headCommit 终点提交。
 * @param {string} cwd 工作目录。
 * @returns {boolean} 是否满足祖先关系。
 */
export function isAncestor(baseCommit, headCommit, cwd) {
	const res = runGit(["merge-base", "--is-ancestor", baseCommit, headCommit], cwd);
	return res.ok;
}

/**
 * 统计 `baseCommit..headCommit` 的提交数。
 *
 * @param {string} baseCommit 起点提交。
 * @param {string} headCommit 终点提交。
 * @param {string} cwd 工作目录。
 * @returns {number} 提交数量。
 */
export function countCommits(baseCommit, headCommit, cwd) {
	const res = runGit(["rev-list", "--count", `${baseCommit}..${headCommit}`], cwd);
	if (!res.ok) return 0;
	const count = Number.parseInt(res.stdout.trim(), 10);
	return Number.isFinite(count) ? count : 0;
}

/**
 * 判断仓库内相对路径是否属于当前计划目录的执行态簿记/临时产物。
 *
 * @param {string} relPath 相对仓库根路径（POSIX 斜杠）。
 * @param {string | null} planRelPrefix 计划目录相对仓库根前缀（POSIX 斜杠）。
 * @returns {boolean} 是否属于计划目录内的执行态产物。
 */
export function isPlanRuntimeArtifact(relPath, planRelPrefix) {
	if (!planRelPrefix) return false;
	const normalized = relPath.replace(/\\/g, "/");
	const prefix = `${planRelPrefix.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
	if (!normalized.startsWith(prefix)) return false;
	const rest = normalized.slice(prefix.length);
	return (
		rest === "state.json" ||
		rest === "result.md" ||
		rest === "implementation.md" ||
		rest === "manual-test.md" ||
		rest.startsWith("verification/") ||
		rest.startsWith(".review/")
	);
}

/**
 * 解析 `git -c core.quotepath=false ls-tree -r -z HEAD` 输出，返回每条文件的 mode、blob SHA 与路径。
 *
 * @param {string} rawStdout git ls-tree `-z` 原始输出。
 * @returns {Array<{ mode: string, blobSha: string, path: string }>} 树条目列表。
 */
function parseLsTreeZ(rawStdout) {
	if (!rawStdout) return [];
	const entries = [];
	for (const token of rawStdout.split("\0")) {
		if (!token) continue;
		const tabIdx = token.indexOf("\t");
		if (tabIdx === -1) continue;
		const meta = token.slice(0, tabIdx).split(" ");
		const path = token.slice(tabIdx + 1);
		if (meta.length >= 3 && path) {
			entries.push({ mode: meta[0], blobSha: meta[2], path });
		}
	}
	return entries;
}

/**
 * 计算当前代码树的只读确定性指纹，用于检测验证或评审后代码是否发生任何变更。
 *
 * 核心设计：基于「排除计划目录执行态产物（`state.json`、`result.md`、`implementation.md`、`manual-test.md`、`verification/`、`.review/`）
 * 后的已提交树内容（`ls-tree` blob SHA） + 工作区已跟踪差异 + 未跟踪源码内容」计算 SHA-256，不直接哈希 `HEAD` 提交号。
 * 这样仅提交簿记/渲染文档不会使刚通过的代码验证与独立评审假失效，而任何业务代码、测试或冻结契约改动都会立刻击穿指纹。
 *
 * @param {string} cwd 工作目录。
 * @param {string | null} [planDir] 可选计划目录路径。
 * @returns {Promise<{ fingerprint: string, head: string | null, cleanCode: boolean, dirtyCodePaths: string[] }>} 代码指纹与元信息。
 */
export async function computeCodeFingerprint(cwd, planDir = null) {
	const repoRoot = getRepoRoot(resolveGitCwd(planDir, cwd));
	if (!repoRoot) throw new Error(`目录不在 Git 仓库内：${cwd}`);

	const planRelPrefix = planDir ? relative(repoRoot, resolve(planDir)).replace(/\\/g, "/") : null;
	const effectivePrefix = planRelPrefix && !planRelPrefix.startsWith("..") ? planRelPrefix : null;

	const head = getHeadCommit(repoRoot);
	const hash = createHash("sha256");

	if (head) {
		const treeRes = runGit(["-c", "core.quotepath=false", "ls-tree", "-r", "-z", "HEAD"], repoRoot);
		if (!treeRes.ok) throw new Error(`git ls-tree 失败：${treeRes.stderr.trim()}`);
		const treeEntries = parseLsTreeZ(treeRes.stdout)
			.filter((item) => !isPlanRuntimeArtifact(item.path, effectivePrefix))
			.sort((a, b) => a.path.localeCompare(b.path));
		hash.update("TREE:\n");
		for (const item of treeEntries) {
			hash.update(`${item.mode} ${item.blobSha} ${item.path}\n`);
		}
	} else {
		hash.update("TREE:UNBORN\n");
	}

	const statusRes = runGit(["-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall", "-z"], repoRoot);
	if (!statusRes.ok) throw new Error(`git status 失败：${statusRes.stderr.trim()}`);
	const dirtyCodePaths = [];
	const trackedModifiedPaths = [];
	const untrackedPaths = [];

	for (const { code, path: pathPart } of parsePorcelainZ(statusRes.stdout)) {
		if (isPlanRuntimeArtifact(pathPart, effectivePrefix)) continue;
		dirtyCodePaths.push(`${code} ${pathPart}`);
		if (code === "??") untrackedPaths.push(pathPart);
		else trackedModifiedPaths.push(pathPart);
	}

	dirtyCodePaths.sort();
	hash.update(`STATUS:\n${dirtyCodePaths.join("\n")}\n`);

	if (head && trackedModifiedPaths.length > 0) {
		const diffRes = runGit(["diff", "HEAD", "--", ...trackedModifiedPaths.sort()], repoRoot);
		if (!diffRes.ok) throw new Error(`git diff HEAD 失败：${diffRes.stderr.trim()}`);
		hash.update(`DIFF:\n${normalizeLf(diffRes.stdout)}\n`);
	}

	for (const relFile of untrackedPaths.sort()) {
		try {
			const buf = await readFile(join(repoRoot, relFile));
			hash.update(`UNTRACKED:${relFile}:${buf.length}\n`);
			hash.update(buf);
			hash.update("\n");
		} catch {
			hash.update(`UNTRACKED:${relFile}:UNREADABLE\n`);
		}
	}

	return {
		fingerprint: hash.digest("hex"),
		head,
		cleanCode: dirtyCodePaths.length === 0,
		dirtyCodePaths,
	};
}

/**
 * 获取自 `baseCommit` 以来到当前工作区的统一 diff（含已提交与未提交变动），供反作弊扫描使用。
 *
 * @param {string | null} baseCommit 基准提交。
 * @param {string} cwd 工作目录。
 * @returns {string} 统一 diff 文本。
 */
export function getDiffSinceBase(baseCommit, cwd) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot) return "";
	if (baseCommit) {
		const res = runGit(["diff", baseCommit], repoRoot);
		return res.ok ? normalizeLf(res.stdout) : "";
	}
	const res = runGit(["diff", "HEAD"], repoRoot);
	return res.ok ? normalizeLf(res.stdout) : "";
}

/**
 * 获取 `baseCommit..headCommit` 范围内的简洁提交列表。
 *
 * @param {string | null} baseCommit 起点提交。
 * @param {string | null} headCommit 终点提交。
 * @param {string} cwd 工作目录。
 * @returns {Array<{ sha: string, shortSha: string, subject: string }>} 提交记录数组。
 */
export function listCommits(baseCommit, headCommit, cwd) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot || !baseCommit || !headCommit) return [];
	if (!isAncestor(baseCommit, headCommit, repoRoot)) return [];
	const res = runGit(["log", "--format=%H%x1f%h%x1f%s", `${baseCommit}..${headCommit}`], repoRoot);
	if (!res.ok || !res.stdout.trim()) return [];
	return res.stdout
		.trim()
		.split(/\r?\n/)
		.map((line) => {
			const [sha, shortSha, subject] = line.split("\x1f");
			return { sha, shortSha, subject };
		});
}

/**
 * 获取 `baseCommit..headCommit` 的变更文件统计表（`--numstat`）。
 *
 * @param {string | null} baseCommit 起点提交。
 * @param {string | null} headCommit 终点提交。
 * @param {string} cwd 工作目录。
 * @returns {Array<{ file: string, added: string, deleted: string }>} 文件变更统计。
 */
export function getDiffNumstat(baseCommit, headCommit, cwd) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot || !baseCommit || !headCommit) return [];
	if (!isAncestor(baseCommit, headCommit, repoRoot)) return [];
	const res = runGit(["diff", "--numstat", `${baseCommit}..${headCommit}`], repoRoot);
	if (!res.ok || !res.stdout.trim()) return [];
	return res.stdout
		.trim()
		.split(/\r?\n/)
		.map((line) => {
			const [added, deleted, ...rest] = line.split("\t");
			return { added, deleted, file: rest.join("\t") };
		})
		.filter((item) => item.file);
}

/**
 * 为独立 reviewer subagent 打包带祖先校验的隔离评审包（`.review/<scope>/review-package-r<round>.md`）。
 *
 * @param {{
 *   planDir: string,
 *   scope: string,
 *   baseCommit: string,
 *   round: number,
 *   taskContractRel?: string | null,
 *   latestVerify?: object | null,
 *   cwd: string
 * }} options 打包参数。
 * @returns {Promise<{ packagePath: string, relPath: string, commits: number, bytes: number, rangeLabel: string }>} 打包结果。
 */
export async function buildReviewPackage({
	planDir,
	scope,
	baseCommit,
	round,
	taskContractRel = null,
	latestVerify = null,
	cwd,
}) {
	const repoRoot = getRepoRoot(cwd);
	if (!repoRoot) throw new Error(`目录不在 Git 仓库内：${cwd}`);

	const headCommit = getHeadCommit(repoRoot);
	if (!headCommit) throw new Error("当前仓库尚无提交记录，无法生成评审包");
	if (!baseCommit) throw new Error(`缺少 ${scope} 的 BASE 提交，无法生成评审包`);

	const verifyBase = runGit(["rev-parse", "--verify", "--quiet", `${baseCommit}^{commit}`], repoRoot);
	if (!verifyBase.ok) throw new Error(`无效的 BASE 提交：${baseCommit}`);

	if (!isAncestor(baseCommit, headCommit, repoRoot)) {
		throw new Error(`HEAD (${headCommit.slice(0, 7)}) 不是 BASE (${baseCommit.slice(0, 7)}) 的后代提交，拒绝生成错误评审包`);
	}

	const commits = countCommits(baseCommit, headCommit, repoRoot);
	const { cleanCode } = await computeCodeFingerprint(repoRoot, planDir);
	const hasWorktreeChanges = !cleanCode;

	if (commits === 0 && !hasWorktreeChanges) {
		throw new Error(`提交范围 ${baseCommit.slice(0, 7)}..${headCommit.slice(0, 7)} 无任何代码变更，拒绝生成空评审包`);
	}

	const rangeArgs = hasWorktreeChanges ? [baseCommit] : [`${baseCommit}..${headCommit}`];
	const rangeLabel = hasWorktreeChanges
		? `${baseCommit.slice(0, 7)}..WORKTREE`
		: `${baseCommit.slice(0, 7)}..${headCommit.slice(0, 7)}`;

	const logRes = commits > 0 ? runGit(["log", "--format=medium", `${baseCommit}..${headCommit}`], repoRoot) : { stdout: "" };
	const statRes = runGit(["diff", "--stat", ...rangeArgs], repoRoot);
	const diffRes = runGit(["diff", "-U10", ...rangeArgs], repoRoot);

	const verifySummary = latestVerify
		? [
				`- 命令：\`${latestVerify.cmd}\``,
				`- 退出码：${latestVerify.exitCode}`,
				`- 测试数：passed=${latestVerify.tests?.passed ?? "unknown"}, failed=${latestVerify.tests?.failed ?? "unknown"}, skipped=${latestVerify.tests?.skipped ?? "unknown"}`,
				`- 日志：\`${latestVerify.log}\``,
				`- 反作弊告警：${latestVerify.antiCheatWarnings?.length ? latestVerify.antiCheatWarnings.join("；") : "无"}`,
			].join("\n")
		: "- 尚无 CLI 验证记录";

	const sections = [
		`# Review Package -- ${scope} (Round ${round})`,
		"",
		`- 范围：\`${rangeLabel}\``,
		`- 提交数：${commits}${hasWorktreeChanges ? "（含未提交工作区变动）" : ""}`,
		taskContractRel ? `- 任务契约：\`${taskContractRel}\`` : "- 范围类型：整特性终审",
		"",
		"## CLI 验证摘要",
		verifySummary,
		"",
		"## Commits",
		logRes.stdout.trim() || "（尚无新提交，仅工作区变动）",
		"",
		"## Files Changed",
		"```text",
		statRes.stdout.trim() || "（无跟踪文件差异）",
		"```",
		"",
		"## Diff (-U10)",
		"```diff",
		normalizeLf(diffRes.stdout).trim() || "(no tracked diff)",
		"```",
		"",
	];

	const content = sections.join("\n");
	const relPath = `.review/${scope}/review-package-r${round}.md`;
	const packagePath = join(resolve(planDir), ".review", scope, `review-package-r${round}.md`);
	await atomicWriteFile(packagePath, content);

	return {
		packagePath,
		relPath,
		commits,
		bytes: Buffer.byteLength(content, "utf8"),
		rangeLabel,
	};
}
