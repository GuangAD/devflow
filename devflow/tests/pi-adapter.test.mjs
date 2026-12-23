import assert from "node:assert/strict";
import test from "node:test";

import devflowContextMeter from "../adapters/pi/context-meter.ts";

/** 构造模拟 pi ExtensionAPI 以验证只读工具注册与零事件钩子。 */
function createMockPi() {
	const tools = [];
	const events = [];
	return {
		tools,
		events,
		api: {
			registerTool(tool) {
				tools.push(tool);
			},
			on(event, handler) {
				events.push({ event, handler });
			},
		},
	};
}

test("pi context-meter 只注册 context_usage 工具且不注册事件钩子", async () => {
	const { tools, events, api } = createMockPi();
	devflowContextMeter(api);

	assert.equal(events.length, 0);
	assert.equal(tools.length, 1);
	const tool = tools[0];
	assert.equal(tool.name, "context_usage");
	assert.equal(typeof tool.execute, "function");

	const okRes = await tool.execute("1", {}, undefined, undefined, {
		getContextUsage: () => ({ tokens: 85000, contextWindow: 100000 }),
	});
	assert.equal(okRes.content[0].text, "上下文占比 85%(85k/100k)");

	const naRes = await tool.execute("2", {}, undefined, undefined, {
		getContextUsage: () => ({ tokens: null, contextWindow: 100000 }),
	});
	assert.match(naRes.content[0].text, /读数不可用/);

	const zeroRes = await tool.execute("3", {}, undefined, undefined, {
		getContextUsage: () => ({ tokens: 1000, contextWindow: 0 }),
	});
	assert.match(zeroRes.content[0].text, /读数不可用/);
});
