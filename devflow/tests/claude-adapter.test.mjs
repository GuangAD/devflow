import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

import { formatContextUsage, register } from "../adapters/claude/hooks/register.ts";

test("claude context mod 仅挂 session.start 与精准 tool.call，不注入消息、不破坏缓存", async () => {
	const hooks = [];
	const on = (event, matcherOrFn, maybeFn) => {
		const hasMatcher = typeof matcherOrFn !== "function";
		const entry = {
			event,
			matcher: hasMatcher ? matcherOrFn : null,
			fn: hasMatcher ? maybeFn : matcherOrFn,
			catchFn: null,
		};
		hooks.push(entry);
		return {
			catch(handler) {
				entry.catchFn = handler;
				return this;
			},
		};
	};

	register(on);

	assert.equal(hooks.length, 2);
	assert.equal(hooks[0].event, "session.start");
	assert.equal(hooks[1].event, "tool.call");
	assert.deepEqual(hooks[1].matcher, { tool: "mcp__devflow-context__context_usage" });
	assert.equal(typeof hooks[1].catchFn, "function");

	// 1. 验证 session.start 注册非延迟、只读、并发安全的 context_usage 工具
	const registeredSpecs = [];
	const mockDollar = {
		tool: {
			async register(spec) {
				registeredSpecs.push(spec);
				return { tool: `mcp__devflow-context__${spec.name}`, dispose: async () => {} };
			},
		},
		session: {
			async usage() {
				return {
					startedAt: 1,
					context: { tokens: 306_500, window: 1_000_000, percent: 31 },
					rateLimits: [],
				};
			},
		},
	};

	const startOut = await hooks[0].fn(mockDollar, { cwd: "/repo" }, async (e) => ({ cwd: e.cwd }));
	assert.deepEqual(startOut, { cwd: "/repo" });
	assert.equal(registeredSpecs.length, 1);
	assert.equal(registeredSpecs[0].name, "context_usage");
	assert.equal(registeredSpecs[0].isDeferred, false);
	assert.equal(registeredSpecs[0].isReadOnly, true);
	assert.equal(registeredSpecs[0].isConcurrencySafe, true);

	// 2. 验证 tool.call 正常返回与 pi / Codex 一致的占比文本
	const callRes = await hooks[1].fn(mockDollar, { tool: "mcp__devflow-context__context_usage" }, async () => {
		throw new Error("should not call next");
	});
	assert.equal(callRes.result, "上下文占比 31%(307k/1000k)");

	// 3. 验证 session.usage 异常时降级为读数不可用而不抛错
	const failingDollar = {
		...mockDollar,
		session: {
			async usage() {
				throw new Error("boom");
			},
		},
	};
	const fallbackRes = await hooks[1].fn(failingDollar, {}, async () => {});
	assert.match(fallbackRes.result, /读数不可用/);
});

test("formatContextUsage 覆盖 200k/1m 窗口、省略 percent 计算及无效读数边界", async () => {
	assert.equal(formatContextUsage({ tokens: 80_000, window: 200_000 }), "上下文占比 40%(80k/200k)");
	assert.equal(formatContextUsage({ tokens: 500, window: 200_000 }), "上下文占比 0%(500/200k)");
	assert.match(formatContextUsage({ window: 200_000 }), /读数不可用/);
	assert.match(formatContextUsage({ tokens: 1000, window: 0 }), /读数不可用/);
	assert.match(formatContextUsage(null), /读数不可用/);

	// 核验清单与 hooks.json 结构一致
	const pluginJson = JSON.parse(await readFile(resolve("devflow/adapters/claude/.claude-plugin/plugin.json"), "utf8"));
	const hooksJson = JSON.parse(await readFile(resolve("devflow/adapters/claude/hooks/hooks.json"), "utf8"));
	assert.equal(pluginJson.name, "devflow-context");
	assert.deepEqual(hooksJson.modules, ["./register.ts"]);
});
