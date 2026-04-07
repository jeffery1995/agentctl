import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { runCli } from "../../src/index.ts";

const installedBinPath = process.env.AGENTCTL_INSTALLED_BIN;

if (!installedBinPath) {
  throw new Error("AGENTCTL_INSTALLED_BIN is required for the installed-bin smoke test");
}

describe("runCli", () => {
  it("returns a non-zero exit code when no supported agents are detected", async () => {
    const homeDir = mkdtempSync(join(tmpdir(), "agentctl-empty-home-"));
    try {
      const result = await runCli({
        homeDir,
        session: {
          chooseMany: async () => [],
          chooseOne: async () => "",
          confirm: async () => false,
          print: async () => {},
        },
      });

      expect(result.exitCode).toBe(1);
      expect(result.message).toContain("No supported local agents found");
    } finally {
      rmSync(homeDir, { recursive: true, force: true });
    }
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
      const emptyHome = mkdtempSync(join(tmpdir(), "agentctl-empty-home-"));
      process.env.AGENTCTL_HOME = emptyHome;
      await import(pathToFileURL(installedBinPath).href);
      rmSync(emptyHome, { recursive: true, force: true });
    } finally {
      delete process.env.AGENTCTL_HOME;
      process.stderr.write = originalWrite;
    }

    expect(captured.join("")).toContain("No supported local agents found");
  });
});
