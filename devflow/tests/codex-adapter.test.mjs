import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { readUsageText } from "../adapters/codex/context-mcp.mjs";
import { extractLatestTokenCount, readLatestTokenCount } from "../adapters/codex/rollout-usage.mjs";
import { SESSION_TTL_MS, upsertSessionMap } from "../adapters/codex/session-hook.mjs";

const HOOK_SCRIPT = resolve("devflow/adapters/codex/session-hook.mjs");

/** 构造一条 Codex rollout `token_count` JSONL 记录。 */
function tokenEvent(tokens, contextWindow) {
	return JSON.stringify({
		type: "event_msg",
		payload: {
			type: "token_count",
			info: {
				last_token_usage: { total_tokens: tokens },
				model_context_window: contextWindow,
			},
		},
	});
}

test("rollout-usage 解析最新 token_count 并支持尾部跨块读取", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-codex-rollout-"));
	t.after(() => rm(dir, { recursive: true, force: true }));

	const parsed = extractLatestTokenCount(`${tokenEvent(50000, 200000)}\n${tokenEvent(120000, 200000)}\n`);
	assert.equal(parsed.tokens, 120000);
	assert.equal(parsed.percent, 60);

	const rollout = join(dir, "rollout-s1.jsonl");
	const filler = `${JSON.stringify({ type: "event_msg", payload: { text: "x".repeat(4096) } })}\n`.repeat(12);
	await writeFile(rollout, `${tokenEvent(80000, 200000)}\n${filler}`, "utf8");

	const found = readLatestTokenCount(rollout, { chunkSize: 1024 });
	assert.equal(found.tokens, 80000);
	assert.equal(found.percent, 40);
});

test("session-hook 仅在 SessionStart 注入 session_id、写入映射并清理 7 天前过期条目", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-codex-hook-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const stateDir = join(dir, "state");
	const now = Date.now();

	// 预置一条 8 天前的旧会话和一条 1 天前的有效会话
	upsertSessionMap(stateDir, { sessionId: "stale-session", transcriptPath: "/tmp/old.jsonl" }, now - SESSION_TTL_MS - 3600_000);
	upsertSessionMap(stateDir, { sessionId: "recent-session", transcriptPath: "/tmp/recent.jsonl" }, now - 3600_000);

	const rollout = join(dir, "rollout-new.jsonl");
	await writeFile(rollout, `${tokenEvent(60000, 200000)}\n`, "utf8");

	const res = spawnSync(process.execPath, [HOOK_SCRIPT], {
		input: JSON.stringify({
			hook_event_name: "SessionStart",
			session_id: "sess-current",
			transcript_path: rollout,
			cwd: dir,
		}),
		env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir, DEVFLOW_LOG_DIR: join(dir, "logs") },
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(res.status, 0, res.stderr);

	const out = JSON.parse(res.stdout.trim());
	assert.match(out.hookSpecificOutput.additionalContext, /devflow session_id: sess-current/);

	const saved = JSON.parse(await readFile(join(stateDir, "session-map.json"), "utf8"));
	assert.equal(saved.sessions["stale-session"], undefined);
	assert.ok(saved.sessions["recent-session"]);
	assert.equal(saved.sessions["sess-current"].transcriptPath, rollout);
});

test("context-mcp 按需直读 rollout 精确隔离会话且不串读不存在会话", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-codex-mcp-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const stateDir = join(dir, "state");
	const codexHome = join(dir, ".codex");
	await mkdir(join(codexHome, "sessions"), { recursive: true });

	const rolloutA = join(codexHome, "sessions", "rollout-sess-a.jsonl");
	const rolloutB = join(codexHome, "sessions", "rollout-sess-b.jsonl");
	await writeFile(rolloutA, `${tokenEvent(40000, 200000)}\n`, "utf8");
	await writeFile(rolloutB, `${tokenEvent(160000, 200000)}\n`, "utf8");

	upsertSessionMap(stateDir, { sessionId: "sess-a", transcriptPath: rolloutA });
	upsertSessionMap(stateDir, { sessionId: "sess-b", transcriptPath: rolloutB });

	// 直接调用 readUsageText 验证精确隔离
	assert.equal(readUsageText("sess-a", { stateDir, codexHome }), "上下文占比 20%(40k/200k)");
	assert.equal(readUsageText("sess-b", { stateDir, codexHome }), "上下文占比 80%(160k/200k)");
	assert.match(readUsageText("sess-missing", { stateDir, codexHome }), /读数不可用/);

	// 实时追加新 token_count 到 rolloutA（不触发任何 hook！），按需直读必须立刻反映最新值
	await writeFile(rolloutA, `${tokenEvent(40000, 200000)}\n${tokenEvent(100000, 200000)}\n`, "utf8");

	const messages = [
		JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
		JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
		JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "context_usage", arguments: { session_id: "sess-a" } } }),
		JSON.stringify({ jsonrpc: "2.0", id: 4, method: "shutdown" }),
	].join("\n") + "\n";

	const proc = spawnSync(process.execPath, ["devflow/adapters/codex/context-mcp.mjs"], {
		input: messages,
		env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir, CODEX_HOME: codexHome, DEVFLOW_LOG_DIR: join(dir, "logs") },
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(proc.status, 0, proc.stderr);
	const responses = proc.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
	const callResp = responses.find((r) => r.id === 3);
	assert.equal(callResp.result.content[0].text, "上下文占比 50%(100k/200k)");

	// 验证通过相对路径直接启动 session-hook.mjs 也能正常输出（不因路径格式差异静默退出）
	const relHook = spawnSync(process.execPath, ["devflow/adapters/codex/session-hook.mjs"], {
		input: JSON.stringify({
			hook_event_name: "SessionStart",
			session_id: "sess-rel",
			transcript_path: rolloutA,
			cwd: dir,
		}),
		env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir, DEVFLOW_LOG_DIR: join(dir, "logs") },
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(relHook.status, 0, relHook.stderr);
	assert.match(relHook.stdout, /devflow session_id: sess-rel/);
});
