import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { appendLogRecord, getLogFilePath, readRecentLogs } from "../lib/logger.mjs";

const CLI_BIN = resolve("devflow/bin/devflow.mjs");

test("logger 支持 JSONL 写入、体积超限多代轮转及跨轮转尾部读取", async (t) => {
	const logDir = await mkdtemp(join(tmpdir(), "devflow-v6-logger-"));
	t.after(() => rm(logDir, { recursive: true, force: true }));

	for (let i = 1; i <= 8; i += 1) {
		appendLogRecord(
			"cli",
			{ level: "error", kind: "runtime-error", command: "test", message: `err-${i}-${"x".repeat(80)}` },
			{ logDir, maxBytes: 400, maxBackups: 2 },
		);
	}

	const currentFile = getLogFilePath("cli", { logDir });
	assert.equal(existsSync(currentFile), true);
	assert.equal(existsSync(join(logDir, "cli.1.jsonl")), true);
	assert.equal(existsSync(join(logDir, "cli.2.jsonl")), true);
	assert.equal(existsSync(join(logDir, "cli.3.jsonl")), false);

	const recent = readRecentLogs({ channel: "cli", tail: 4, logDir, maxBackups: 2 });
	assert.equal(recent.entries.length, 4);
	assert.match(String(recent.entries[3].message), /^err-8-/);
	assert.match(String(recent.entries[0].message), /^err-5-/);
});

test("CLI 运行期异常与门禁失败自动落盘诊断日志并可通过 devflow logs 精确检索", async (t) => {
	const workDir = await mkdtemp(join(tmpdir(), "devflow-v6-cli-log-"));
	t.after(() => rm(workDir, { recursive: true, force: true }));
	const logDir = join(workDir, "logs");
	const env = { ...process.env, DEVFLOW_LOG_DIR: logDir };

	// 1. 触发 runtime-error（未知参数）-> 退出码 2 + stderr 提示日志路径 + 写入堆栈
	const badFlagRes = spawnSync(process.execPath, [CLI_BIN, "status", "--unknown-flag"], {
		cwd: workDir,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(badFlagRes.status, 2);
	assert.match(badFlagRes.stderr, /ERROR 未知参数/);
	assert.match(badFlagRes.stderr, /LOG .*cli\.jsonl/);

	// 2. 触发 gate-fail（对不存在的计划执行 check）-> 退出码 1 + 写入 gate-fail 记录
	const failCheckRes = spawnSync(process.execPath, [CLI_BIN, "check", join(workDir, "missing-plan")], {
		cwd: workDir,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(failCheckRes.status, 1);
	assert.match(failCheckRes.stdout, /LOG .*cli\.jsonl/);

	// 3. 通过 `devflow logs --tail 5 --json` 与文本视图读取刚才两条记录（确认展开堆栈与 planDir）
	const logsRes = spawnSync(process.execPath, [CLI_BIN, "logs", "--tail", "5", "--json"], {
		cwd: workDir,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(logsRes.status, 0, logsRes.stderr);
	const payload = JSON.parse(logsRes.stdout);
	assert.equal(payload.entries.length, 2);
	assert.equal(payload.entries[0].kind, "runtime-error");
	assert.ok(payload.entries[0].stack);
	assert.equal(payload.entries[1].kind, "gate-fail");
	assert.equal(payload.entries[1].command, "check");

	const logsTextRes = spawnSync(process.execPath, [CLI_BIN, "logs", "--tail", "5"], {
		cwd: workDir,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(logsTextRes.status, 0, logsTextRes.stderr);
	assert.match(logsTextRes.stdout, /planDir:/);
	assert.match(logsTextRes.stdout, /at parseArgs/);

	// 无效通道参数应被拦截
	const badChannel = spawnSync(process.execPath, [CLI_BIN, "logs", "--channel", "invalid"], {
		cwd: workDir,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(badChannel.status, 2);
});

test("Codex 适配器遇到损坏 JSON 时仍不阻塞主流程且向 codex-adapter.jsonl 落盘诊断错误", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "devflow-v6-adapter-log-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const logDir = join(dir, "logs");
	const env = { ...process.env, DEVFLOW_LOG_DIR: logDir, DEVFLOW_CODEX_STATE_DIR: join(dir, "state") };

	const hookRes = spawnSync(process.execPath, ["devflow/adapters/codex/session-hook.mjs"], {
		input: "{broken-json",
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(hookRes.status, 0);

	const mcpRes = spawnSync(process.execPath, ["devflow/adapters/codex/context-mcp.mjs"], {
		input: `{not-jsonrpc\n${JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping" })}\n`,
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(mcpRes.status, 0);
	assert.match(mcpRes.stdout, /"id":9/);

	const rawLog = await readFile(join(logDir, "codex-adapter.jsonl"), "utf8");
	const records = rawLog.trim().split(/\r?\n/).map((line) => JSON.parse(line));
	assert.equal(records.length, 2);
	assert.equal(records[0].source, "session-hook");
	assert.equal(records[0].stage, "parse-stdin-json");
	assert.equal(records[1].source, "context-mcp");
	assert.equal(records[1].stage, "parse-jsonrpc");

	// 同时验证 `devflow logs --channel codex-adapter` 可直接查阅适配器错误日志
	const viewAdapter = spawnSync(process.execPath, [CLI_BIN, "logs", "--channel", "codex-adapter", "--json"], {
		env,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(viewAdapter.status, 0, viewAdapter.stderr);
	assert.equal(JSON.parse(viewAdapter.stdout).entries.length, 2);
});
