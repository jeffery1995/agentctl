import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { runCli } from "../../src/index.ts";

const installedBinPath = process.env.AGENTCTL_INSTALLED_BIN;

if (!installedBinPath) {
  throw new Error("AGENTCTL_INSTALLED_BIN is required for the installed-bin smoke test");
}

describe("runCli", () => {
  it("returns a non-zero exit code when no supported agents are detected", async () => {
    const result = await runCli();

    expect(result.exitCode).toBe(1);
    expect(result.message).toContain("No supported local agents found");
  });

  it("exposes an executable built bin with a shebang at the installed path", async () => {
    expect(readFileSync(installedBinPath, "utf8").startsWith("#!/usr/bin/env node")).toBe(true);

    const originalWrite = process.stderr.write;
    const captured: string[] = [];
    process.stderr.write = ((
      chunk: string | Uint8Array,
      encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
      callback?: (error?: Error | null) => void,
    ) => {
      captured.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
      if (typeof encodingOrCallback === "function") {
        encodingOrCallback();
      } else {
        callback?.();
      }
      return true;
    }) as typeof process.stderr.write;

    try {
      await import(pathToFileURL(installedBinPath).href);
    } finally {
      process.stderr.write = originalWrite;
    }

    expect(captured.join("")).toContain("No supported local agents found");
  });
});
