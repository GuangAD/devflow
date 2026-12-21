#!/usr/bin/env node
/**
 * devflow Codex MCP stdio server：注册只读工具 `context_usage`。
 *
 * 自实现最小 JSON-RPC 2.0 / MCP stdio 协议（每行一条消息），零运行时依赖。
 * 读取同目录 `state/latest.json` 或按 session_id 的隔离快照（由 context-hook.mjs 写入），返回与 pi 扩展
 * 一致的读数文本：`上下文占比 N%(tokens/window)`。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sanitizeSessionId } from "./context-usage.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const stateDir = process.env.DEVFLOW_CODEX_STATE_DIR || join(scriptDir, "state");
const TOOL_NAME = "context_usage";
const SERVER_NAME = "devflow-context";
const SERVER_VERSION = "1.0.0";
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

/** 格式化 token 绝对值。 */
function formatTokens(value) {
	return value >= 1000 ? `${Math.round(value / 1000)}k` : String(value);
}

/**
 * 读取快照并生成与 pi 扩展一致的工具文本。
 *
 * 传入 session_id 时只读该会话的隔离快照；省略时回退读取 latest.json。
 *
 * @param {unknown} [sessionId] 可选的 devflow session_id。
 * @returns {string} 读数文本；无可用快照时返回「读数不可用」说明。
 */
export function readUsageText(sessionId = null) {
	const requestedSessionId = typeof sessionId === "string" ? sessionId.trim() : "";
	const hasSession = requestedSessionId.length > 0;
	const snapshotPath = hasSession
		? join(stateDir, "sessions", `${sanitizeSessionId(requestedSessionId)}.json`)
		: join(stateDir, "latest.json");
	let snapshot;
	try {
		snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
	} catch {
		snapshot = null;
	}
	if (hasSession && snapshot && snapshot.session_id !== requestedSessionId) snapshot = null;
	const tokens = snapshot?.tokens;
	const window = snapshot?.context_window;
	if (
		typeof tokens !== "number" ||
		!Number.isFinite(tokens) ||
		tokens < 0 ||
		typeof window !== "number" ||
		!Number.isFinite(window) ||
		window <= 0
	) {
		return hasSession
			? "上下文占比:读数不可用(未找到该 Codex 会话的快照；确认 hook 已信任且本会话已有模型响应)。"
			: "上下文占比:读数不可用(未收到 Codex 会话快照；确认 devflow Codex hook 已生效且本会话已有模型响应)。";
	}
	const percent = Math.round((tokens / window) * 100);
	return `上下文占比 ${percent}%(${formatTokens(tokens)}/${formatTokens(window)})`;
}

/** 写出单条 JSON-RPC 消息。 */
function send(message) {
	process.stdout.write(`${JSON.stringify(message)}\n`);
}

/** 构造 JSON-RPC 结果响应。 */
function sendResult(id, result) {
	send({ jsonrpc: "2.0", id, result });
}

/** 构造 JSON-RPC 错误响应。 */
function sendError(id, code, message) {
	send({ jsonrpc: "2.0", id, error: { code, message } });
}

/**
 * 处理一条 JSON-RPC 请求或通知。
 *
 * @param {Record<string, unknown>} message 已解析消息。
 * @returns {boolean} 是否应结束进程。
 */
export function handleMessage(message) {
	if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return false;
	const { id, method, params } = message;
	const hasId = id !== undefined && id !== null;
	if (method === "initialize") {
		const protocolVersion =
			typeof params?.protocolVersion === "string" && params.protocolVersion
				? params.protocolVersion
				: DEFAULT_PROTOCOL_VERSION;
		if (hasId) {
			sendResult(id, {
				protocolVersion,
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
			});
		}
		return false;
	}
	if (method === "notifications/initialized") return false;
	if (method === "ping") {
		if (hasId) sendResult(id, {});
		return false;
	}
	if (method === "tools/list") {
		if (hasId) {
			sendResult(id, {
				tools: [
					{
						name: TOOL_NAME,
						description:
							"读取当前 Codex 会话的上下文占比(devflow 工作流在任务边界判断是否需要换会话时使用，只读)。传入 SessionStart 上下文中的 devflow session_id 可精确读取该会话；省略时回退读取最新会话快照。",
						inputSchema: {
							type: "object",
							properties: {
								session_id: {
									type: "string",
									description: "devflow SessionStart 上下文提供的会话 id，用于精确读取该会话快照；可省略。",
								},
							},
							additionalProperties: false,
						},
					},
				],
			});
		}
		return false;
	}
	if (method === "tools/call") {
		if (params?.name !== TOOL_NAME) {
			if (hasId) sendError(id, -32602, `unknown tool: ${params?.name ?? ""}`);
			return false;
		}
		if (hasId) {
			sendResult(id, { content: [{ type: "text", text: readUsageText(params?.arguments?.session_id) }], isError: false });
		}
		return false;
	}
	if (method === "resources/list") {
		if (hasId) sendResult(id, { resources: [] });
		return false;
	}
	if (method === "prompts/list") {
		if (hasId) sendResult(id, { prompts: [] });
		return false;
	}
	if (method === "shutdown") {
		if (hasId) sendResult(id, null);
		return true;
	}
	if (method === "exit") return true;
	if (hasId) sendError(id, -32601, `method not found: ${method}`);
	return false;
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	let newlineIndex;
	while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
		const line = buffer.slice(0, newlineIndex).trim();
		buffer = buffer.slice(newlineIndex + 1);
		if (!line) continue;
		let message;
		try {
			message = JSON.parse(line);
		} catch {
			continue;
		}
		if (handleMessage(message)) process.exit(0);
	}
});
process.stdin.on("end", () => process.exit(0));
