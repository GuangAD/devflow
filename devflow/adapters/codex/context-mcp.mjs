#!/usr/bin/env node
/**
 * devflow Codex MCP stdio server（按需直读 rollout 版，零运行时依赖）。
 *
 * 暴露只读工具 `context_usage(session_id?)`。仅在被调用时才读取 rollout 尾部
 * 最新 `token_count`，彻底消除工具调用期的常驻写盘开销与 Windows 并发冲突。
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findLatestRollout, findRolloutBySessionId, logAdapterError, readLatestTokenCount } from "./rollout-usage.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultStateDir = process.env.DEVFLOW_CODEX_STATE_DIR || join(scriptDir, "state");
const defaultCodexHome = process.env.CODEX_HOME || join(homedir(), ".codex");

const TOOL_NAME = "context_usage";
const SERVER_NAME = "devflow-context";
const SERVER_VERSION = "2.0.0";
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

/** 格式化 token 绝对值。 */
function formatTokens(value) {
	return value >= 1000 ? `${Math.round(value / 1000)}k` : String(value);
}

/**
 * 读取 `session-map.json` 中的会话映射表。
 *
 * @param {string} stateDir 状态目录。
 * @returns {Record<string, { transcriptPath?: string | null, updatedAt?: number }>} 会话映射。
 */
function readSessionMap(stateDir) {
	const mapPath = join(stateDir, "session-map.json");
	if (!existsSync(mapPath)) return {};
	try {
		const parsed = JSON.parse(readFileSync(mapPath, "utf8"));
		return parsed && typeof parsed.sessions === "object" && parsed.sessions !== null ? parsed.sessions : {};
	} catch (error) {
		logAdapterError("context-mcp", "read-session-map", error, { mapPath });
		return {};
	}
}

/**
 * 按需定位 rollout 文件并读取最新上下文占比文本。
 *
 * - 传入 `sessionId`：先查 `session-map.json`，再按 `sessionId` 扫描 `<codexHome>/sessions/`；找不到不回退其他会话。
 * - 省略 `sessionId`：优先取映射表最新条目，否则回退 `<codexHome>/sessions/` 中最新 mtime 的 rollout。
 *
 * @param {unknown} [sessionId] 可选会话 id。
 * @param {{ stateDir?: string, codexHome?: string }} [options] 路径覆盖（便于测试）。
 * @returns {string} 与 pi 扩展一致的读数文本。
 */
export function readUsageText(sessionId = null, options = {}) {
	const stateDir = options.stateDir ?? defaultStateDir;
	const codexHome = options.codexHome ?? defaultCodexHome;
	const requested = typeof sessionId === "string" ? sessionId.trim() : "";
	const hasSession = requested.length > 0;
	const sessions = readSessionMap(stateDir);

	let rolloutPath = null;
	if (hasSession) {
		const mapped = sessions[requested]?.transcriptPath;
		if (mapped && existsSync(mapped)) rolloutPath = mapped;
		else rolloutPath = findRolloutBySessionId(requested, codexHome);
	} else {
		const latestEntry = Object.values(sessions)
			.filter((item) => item?.transcriptPath && existsSync(item.transcriptPath))
			.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
		rolloutPath = latestEntry?.transcriptPath ?? findLatestRollout(codexHome);
	}

	if (!rolloutPath) {
		return hasSession
			? "上下文占比:读数不可用(未找到该 Codex 会话的 rollout 文件；确认 SessionStart hook 已信任且本会话已有模型响应)。"
			: "上下文占比:读数不可用(未找到 Codex 会话 rollout 文件；确认本会话已有模型响应)。";
	}

	let latest = null;
	try {
		latest = readLatestTokenCount(rolloutPath);
	} catch (error) {
		logAdapterError("context-mcp", "read-rollout", error, { rolloutPath, sessionId: requested || null });
		latest = null;
	}
	if (!latest) {
		return "上下文占比:读数不可用(当前 rollout 尚无 token_count 记录，请等待首次模型响应后再试)。";
	}

	const percent = Math.round(latest.percent);
	return `上下文占比 ${percent}%(${formatTokens(latest.tokens)}/${formatTokens(latest.contextWindow)})`;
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
							"按需直读当前 Codex 会话的上下文占比（只读）。传入 SessionStart 注入的 devflow session_id 可精确隔离会话；省略时回退最新会话。",
						inputSchema: {
							type: "object",
							properties: {
								session_id: {
									type: "string",
									description: "SessionStart 上下文提供的 devflow session_id，可省略。",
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
			sendResult(id, {
				content: [{ type: "text", text: readUsageText(params?.arguments?.session_id) }],
				isError: false,
			});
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

/**
 * 判断当前模块是否作为主入口直接运行（兼容相对路径与 Windows 盘符大小写）。
 *
 * @param {string} metaUrl 当前模块 `import.meta.url`。
 * @param {string | undefined} argv1 `process.argv[1]`。
 * @returns {boolean} 是否为直接执行。
 */
export function isDirectExecution(metaUrl, argv1) {
	if (!argv1) return false;
	const selfPath = resolve(fileURLToPath(metaUrl));
	const entryPath = resolve(argv1);
	return process.platform === "win32"
		? selfPath.toLowerCase() === entryPath.toLowerCase()
		: selfPath === entryPath;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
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
			} catch (error) {
				logAdapterError("context-mcp", "parse-jsonrpc", error, { sample: line.slice(0, 120) });
				continue;
			}
			try {
				if (handleMessage(message)) process.exit(0);
			} catch (error) {
				logAdapterError("context-mcp", "handle-message", error, { method: message?.method ?? null });
				if (message && message.id !== undefined && message.id !== null) {
					sendError(message.id, -32603, error instanceof Error ? error.message : String(error));
				}
			}
		}
	});
	process.stdin.on("end", () => process.exit(0));
}
