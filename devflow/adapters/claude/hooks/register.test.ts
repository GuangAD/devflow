import { expect, test } from "claude-code/testing";

const FULL_TOOL = "mcp__devflow-context__context_usage";

test("session.start registers read-only non-deferred context_usage tool", async ($, on) => {
	const registered: Array<Record<string, unknown>> = [];
	on("session.start", (_, e) => ({ cwd: e.cwd }));
	on("tool.register", (_, e) => {
		registered.push(e as unknown as Record<string, unknown>);
		return { value: { tool: FULL_TOOL } };
	});

	await $.session.start({ cwd: "/tmp", surface: "terminal", isInteractive: true });

	const spec = registered[0];
	expect(registered.length).toBe(1);
	expect(spec?.name).toBe("context_usage");
	expect(spec?.isDeferred).toBe(false);
	expect(spec?.isReadOnly).toBe(true);
	expect(spec?.isConcurrencySafe).toBe(true);
});

test("context_usage returns live formatted percentage for 1m window", async ($, on) => {
	on("session.usage", () => ({
		value: {
			startedAt: 1,
			context: { tokens: 306500, window: 1_000_000, percent: 31 },
			rateLimits: [],
		},
	}));

	const res = await $.tool.call({ tool: FULL_TOOL });
	expect(res.result).toBe("上下文占比 31%(307k/1000k)");
});

test("context_usage computes percentage when percent omitted", async ($, on) => {
	on("session.usage", () => ({
		value: {
			startedAt: 1,
			context: { tokens: 120_000, window: 200_000 },
			rateLimits: [],
		},
	}));

	const res = await $.tool.call({ tool: FULL_TOOL });
	expect(res.result).toBe("上下文占比 60%(120k/200k)");
});

test("context_usage returns unavailable text before first response or invalid window", async ($, on) => {
	on("session.usage", () => ({
		value: {
			startedAt: 1,
			context: { window: 200_000 },
			rateLimits: [],
		},
	}));

	const res = await $.tool.call({ tool: FULL_TOOL });
	expect(String(res.result)).toContain("读数不可用");
});
