/**
 * devflow Claude Code 上下文占比只读 Mod（零外部依赖、不注入消息、不破坏 prompt cache）。
 *
 * 单一职责：仅在 `session.start` 注册只读工具 `context_usage`，调用时直读
 * `$.session.usage()` 返回与 pi / Codex 一致的占比文本；不内置阈值策略。
 */
import type { Register, SessionContextUsage } from "claude-code";

/** 注册工具短名（写为同文件字面量以便 `claude plugin validate` 静态识别）。 */
const TOOL_NAME = "context_usage";

/** 工具暴露给模型的全名（`mcp__<plugin>__<name>`）。 */
const FULL_TOOL_NAME = "mcp__devflow-context__context_usage";

/** 读数尚未就绪时的统一提示文本。 */
const UNAVAILABLE_TEXT =
	"上下文占比:读数不可用(刚压缩完、下一次响应尚未回来时属正常)。" +
	"稍后重试，或按 devflow 执行规范的降级信号判断。";

/**
 * 格式化 token 绝对值为简短千位表示（与 pi / Codex 适配器口径一致）。
 *
 * @param n token 数量。
 * @returns 格式化后的简短字符串。
 */
function fmtTokens(n: number): string {
	return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

/**
 * 将运行时 `SessionContextUsage` 格式化为 devflow 统一读数文本。
 *
 * @param context `$.session.usage()` 返回的 `context` 对象。
 * @returns 与 pi / Codex 保持一致的上下文占比文本。
 */
export function formatContextUsage(context: SessionContextUsage | null | undefined): string {
	const tokens = typeof context?.tokens === "number" && Number.isFinite(context.tokens) ? context.tokens : null;
	const windowSize = typeof context?.window === "number" && Number.isFinite(context.window) ? context.window : null;

	if (tokens === null || tokens < 0 || windowSize === null || windowSize <= 0) {
		return UNAVAILABLE_TEXT;
	}

	const percent =
		typeof context?.percent === "number" && Number.isFinite(context.percent)
			? Math.round(context.percent)
			: Math.round((tokens / windowSize) * 100);

	return `上下文占比 ${percent}%(${fmtTokens(tokens)}/${fmtTokens(windowSize)})`;
}

/**
 * Claude Code Mod 注册入口。
 *
 * @param on Claude Code 事件注册函数。
 */
export const register: Register = (on) => {
	on("session.start", async ($, e, next) => {
		await $.tool.register({
			name: TOOL_NAME,
			title: "Context Usage",
			description: "读取当前 Claude Code 会话的实时上下文窗口占比（只读，供 devflow 在任务边界判断是否逼近上下文极限）",
			inputSchema: {
				type: "object",
				properties: {},
				additionalProperties: false,
			},
			isDeferred: false,
			isReadOnly: true,
			isConcurrencySafe: true,
		});
		return next(e);
	});

	on("tool.call", { tool: FULL_TOOL_NAME }, async ($) => {
		try {
			const usage = await $.session.usage();
			return { result: formatContextUsage(usage?.context) };
		} catch {
			return { result: UNAVAILABLE_TEXT };
		}
	}).catch(() => ({ result: UNAVAILABLE_TEXT }));
};
