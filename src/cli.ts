#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cliPath = realpathSync(fileURLToPath(import.meta.url));
const { runCli } = await import(pathToFileURL(join(dirname(cliPath), "index.js")).href);

const result = await runCli();

if (result.message) {
  await new Promise<void>((resolve) => {
    process.stderr.write(`${result.message}\n`, () => resolve());
  });
}

process.exitCode = result.exitCode;
