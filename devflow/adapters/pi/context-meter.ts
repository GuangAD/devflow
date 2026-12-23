/**
 * devflow pi 上下文占比读数扩展（只读工具，零事件钩子、不破坏 prompt cache）。
 *
 * 单一职责：只报原始 `tokens / contextWindow` 占比，不内置阈值策略；
 * 阈值与断点交接策略归 `devflow` 主技能的 `execution.md` 统一定义。
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";

const TOOL_NAME = "context_usage";

/** 无参数工具的 JSON Schema 字面量，避免运行时依赖 typebox 包。 */
const NO_PARAMS = {
	type: "object",
	properties: {},
	additionalProperties: false,
} as unknown as TSchema;

type Usage = { tokens?: number | null; contextWindow?: number };

/** 格式化 token 绝对值为简短千位表示。 */
function fmt(n: number): string {
	return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

/**
 * 向 pi 注册只读 `context_usage` 工具。
 *
 * @param pi pi 扩展注册接口。
 */
export default function devflowContextMeter(pi: ExtensionAPI) {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Context Usage",
		description: "读取当前会话的上下文占比（供 devflow 在任务边界判断是否逼近上下文极限）",
		promptSnippet: "读取当前上下文占比",
		promptGuidelines: [
			`在 devflow 逐任务开发阶段，任务提交后可调用 ${TOOL_NAME} 读取上下文占比；` +
				`仅逼近极限时按 devflow 执行规范做断点交接，不中途频繁打断用户。`,
		],
		parameters: NO_PARAMS,

		async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
			const readUsage = (ctx as { getContextUsage?: () => Usage | undefined } | undefined)?.getContextUsage;
			const usage = typeof readUsage === "function" ? readUsage.call(ctx) : undefined;

			const tokens = usage?.tokens ?? null;
			const window = usage?.contextWindow ?? null;

			if (tokens === null || window === null || window <= 0) {
				return {
					content: [
						{
							type: "text" as const,
							text:
								"上下文占比:读数不可用(刚压缩完、下一次响应尚未回来时属正常)。" +
								"稍后重试，或按 devflow 执行规范的降级信号判断。",
						},
					],
				};
			}

			const percent = Math.round((tokens / window) * 100);
			return {
				content: [{ type: "text" as const, text: `上下文占比 ${percent}%(${fmt(tokens)}/${fmt(window)})` }],
			};
		},
	});
}
