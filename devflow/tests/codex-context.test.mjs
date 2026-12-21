/**
 * Codex 上下文读数适配器测试：rollout 解析、hook 快照、MCP stdio 协议。
 *
 * 运行：node --test devflow/tests/codex-context.test.mjs
 * 零依赖，只使用 Node 内置模块。
 */
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { computeContextPercentages, extractLatestTokenCount, readLatestTokenCount } from "../codex/context-usage.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hookPath = join(root, "codex", "context-hook.mjs");
const mcpPath = join(root, "codex", "context-mcp.mjs");

function tokenCountLine(tokens, window) {
	return JSON.stringify({
		timestamp: "2026-12-21T00:00:00.000Z",
		type: "event_msg",
		payload: {
			type: "token_count",
			info: {
				total_token_usage: { total_tokens: tokens },
				last_token_usage: { total_tokens: tokens },
				model_context_window: window,
			},
		},
	});
}

/**
 * 启动 MCP server，发送若干行 JSON-RPC 并收集 stdout 响应。
 */
function queryMcp(env, messages) {
	return new Promise((resolvePromise, reject) => {
		const child = spawn(process.execPath, [mcpPath], {
			env: { ...process.env, ...env },
			stdio: ["pipe", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			stdout += chunk;
		});
		child.stderr.on("data", (chunk) => {
			stderr += chunk;
		});
		child.on("error", reject);
		child.on("close", (code) => {
			if (code !== 0) {
				reject(new Error(`MCP server exited ${code}: ${stderr}`));
				return;
			}
			const responses = stdout
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.map((line) => JSON.parse(line));
			resolvePromise(responses);
		});
		for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
		child.stdin.end();
	});
}

test("extractLatestTokenCount 取最后一条有效 token_count 并计算两种口径", () => {
	const text = [
		tokenCountLine(10000, 200000),
		JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: null } }),
		tokenCountLine(100000, 200000),
		JSON.stringify({ type: "event_msg", payload: { type: "agent_message", text: "done" } }),
	].join("\n");
	const result = extractLatestTokenCount(text);
	assert.ok(result);
	assert.equal(result.tokens, 100000);
	assert.equal(result.contextWindow, 200000);
	assert.equal(result.percent, 50);
	assert.equal(result.codexStatusLineUsedPercent, 47);
	assert.equal(extractLatestTokenCount("not json\n"), null);
	assert.equal(computeContextPercentages(5000, 200000).codexStatusLineUsedPercent, 0);
});

test("readLatestTokenCount 从文件尾部跨块读到 token_count", async () => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-codex-usage-"));
	try {
		const file = join(dir, "rollout.jsonl");
		const padding = "x".repeat(20000);
		const content = `${tokenCountLine(80000, 200000)}\n${JSON.stringify({ type: "response_item", padding })}\n`;
		await writeFile(file, content, "utf8");
		const result = readLatestTokenCount(file, { chunkSize: 1024 });
		assert.ok(result);
		assert.equal(result.tokens, 80000);
		assert.equal(result.percent, 40);
	} finally {
		await import("node:fs/promises").then(({ rm }) => rm(dir, { recursive: true, force: true }));
	}
});

test("context-hook 从 hook 输入生成 latest 与按会话快照", async () => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-codex-hook-"));
	try {
		const stateDir = join(dir, "state");
		const rollout = join(dir, "rollout.jsonl");
		await writeFile(rollout, `${tokenCountLine(150000, 200000)}\n`, "utf8");
		const payload = {
			hook_event_name: "PostToolUse",
			session_id: "session-abc",
			turn_id: "turn-1",
			cwd: dir,
			transcript_path: rollout,
		};
		const run = spawnSync(process.execPath, [hookPath], {
			input: JSON.stringify(payload),
			encoding: "utf8",
			env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir },
		});
		assert.equal(run.status, 0, run.stderr);
		const latest = JSON.parse(await readFile(join(stateDir, "latest.json"), "utf8"));
		assert.equal(latest.session_id, "session-abc");
		assert.equal(latest.event, "PostToolUse");
		assert.equal(latest.tokens, 150000);
		assert.equal(latest.context_window, 200000);
		assert.equal(latest.percent, 75);
		const perSession = JSON.parse(await readFile(join(stateDir, "sessions", "session-abc.json"), "utf8"));
		assert.deepEqual(perSession, latest);

		const invalid = spawnSync(process.execPath, [hookPath], {
			input: "not-json",
			encoding: "utf8",
			env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir },
		});
		assert.equal(invalid.status, 0);
		const logText = await readFile(join(stateDir, "hook.log"), "utf8");
		assert.match(logText, /hook start /);
		assert.match(logText, /snapshot written tokens=150000/);
		assert.match(logText, /invalid stdin JSON/);
	} finally {
		await import("node:fs/promises").then(({ rm }) => rm(dir, { recursive: true, force: true }));
	}
});

test("context-hook 在 SessionStart 输出 devflow session_id 上下文", async () => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-codex-session-start-"));
	try {
		const payload = { hook_event_name: "SessionStart", session_id: "session-xyz", source: "startup" };
		const run = spawnSync(process.execPath, [hookPath], {
			input: JSON.stringify(payload),
			encoding: "utf8",
			env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: join(dir, "state") },
		});
		assert.equal(run.status, 0, run.stderr);
		const output = JSON.parse(run.stdout.trim());
		assert.equal(output.hookSpecificOutput.hookEventName, "SessionStart");
		assert.match(output.hookSpecificOutput.additionalContext, /devflow session_id: session-xyz/);
		const other = spawnSync(process.execPath, [hookPath], {
			input: JSON.stringify({ hook_event_name: "Stop", session_id: "session-xyz" }),
			encoding: "utf8",
			env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: join(dir, "state") },
		});
		assert.equal(other.status, 0, other.stderr);
		assert.equal(other.stdout.trim(), "");
		const logText = await readFile(join(dir, "state", "hook.log"), "utf8");
		assert.match(logText, /hook start /);
		assert.match(logText, /emitted SessionStart session_id additionalContext/);
	} finally {
		await import("node:fs/promises").then(({ rm }) => rm(dir, { recursive: true, force: true }));
	}
});

test("MCP server 暴露 context_usage 并按 session_id 精确读取", async () => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-codex-mcp-"));
	try {
		const stateDir = join(dir, "state");
		const firstRollout = join(dir, "first.jsonl");
		const secondRollout = join(dir, "second.jsonl");
		await writeFile(firstRollout, `${tokenCountLine(100000, 200000)}\n`, "utf8");
		await writeFile(secondRollout, `${tokenCountLine(150000, 200000)}\n`, "utf8");
		const runHook = (sessionId, transcriptPath) =>
			spawnSync(process.execPath, [hookPath], {
				input: JSON.stringify({ hook_event_name: "Stop", session_id: sessionId, transcript_path: transcriptPath }),
				encoding: "utf8",
				env: { ...process.env, DEVFLOW_CODEX_STATE_DIR: stateDir },
			});
		assert.equal(runHook("s1", firstRollout).status, 0);
		assert.equal(runHook("s2", secondRollout).status, 0);

		const responses = await queryMcp({ DEVFLOW_CODEX_STATE_DIR: stateDir }, [
			{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
			{ jsonrpc: "2.0", method: "notifications/initialized" },
			{ jsonrpc: "2.0", id: 2, method: "tools/list" },
			{ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "context_usage", arguments: {} } },
			{ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "context_usage", arguments: { session_id: "s1" } } },
			{ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "context_usage", arguments: { session_id: "missing" } } },
			{ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "missing", arguments: {} } },
		]);
		assert.equal(responses.find((r) => r.id === 1)?.result.protocolVersion, "2025-06-18");
		const tool = responses.find((r) => r.id === 2)?.result.tools.find((item) => item.name === "context_usage");
		assert.ok(tool);
		assert.equal(tool.inputSchema.properties.session_id.type, "string");
		assert.equal(responses.find((r) => r.id === 3)?.result.content[0].text, "上下文占比 75%(150k/200k)");
		assert.equal(responses.find((r) => r.id === 4)?.result.content[0].text, "上下文占比 50%(100k/200k)");
		assert.match(responses.find((r) => r.id === 5)?.result.content[0].text, /读数不可用/);
		assert.equal(responses.find((r) => r.id === 6)?.error.code, -32602);

		const emptyResponses = await queryMcp({ DEVFLOW_CODEX_STATE_DIR: join(dir, "empty") }, [
			{ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "context_usage", arguments: {} } },
		]);
		assert.match(emptyResponses[0].result.content[0].text, /读数不可用/);
	} finally {
		await import("node:fs/promises").then(({ rm }) => rm(dir, { recursive: true, force: true }));
	}
});
