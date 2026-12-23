#!/usr/bin/env node
/**
 * devflow CLI 统一可执行入口（零运行时依赖 ESM）。
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../lib/cli.mjs";
import { getLogFilePath } from "../lib/logger.mjs";

const selfPath = resolve(fileURLToPath(import.meta.url));
const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
const isMain =
	Boolean(entryPath) &&
	(process.platform === "win32" ? selfPath.toLowerCase() === entryPath.toLowerCase() : selfPath === entryPath);

if (isMain) {
	runCli(process.argv.slice(2))
		.then((code) => {
			process.exitCode = code;
		})
		.catch((error) => {
			console.error(`ERROR ${error?.message ?? error}`);
			console.error(`LOG ${getLogFilePath("cli")}`);
			process.exitCode = 2;
		});
}
