import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { resolveStateRoot, storeOperation } from "../../src/state/store.ts";

describe("resolveStateRoot", () => {
  it("prefers an explicit state root", () => {
    expect(resolveStateRoot("/tmp/custom-agentctl")).toBe("/tmp/custom-agentctl");
  });

  it("rejects blank or whitespace-only state roots", () => {
    expect(() => resolveStateRoot("")).toThrow(/state root/i);
    expect(() => resolveStateRoot("   ")).toThrow(/state root/i);
  });
});

describe("storeOperation", () => {
  it("writes an operation manifest into the state directory", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-state-"));

    try {
      const operation = await storeOperation(
        {
          agent: "codex",
          afterSummary: ["disable github plugin"],
          beforeSnapshots: [],
          createdAt: "2026-04-07T12:30:11Z",
          status: "pending",
          targets: ["plugins"],
        },
        { stateRoot: tempDir },
      );

      expect(operation.operationId).toBeDefined();

      const manifestPath = join(tempDir, "operations", `${operation.operationId}.json`);
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { operationId: string; status: string };

      expect(manifest.operationId).toBe(operation.operationId);
      expect(manifest.status).toBe("pending");
      expect(manifest).toEqual(operation);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("writes through a temp file before atomically renaming the operation manifest", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-state-"));
    const checkpoints: { tempPath?: string; finalPath?: string } = {};
    let releaseRename = () => {};
    let resolveHookEntered!: () => void;
    const hookEntered = new Promise<void>((resolve) => {
      resolveHookEntered = resolve;
    });

    try {
      const operationPromise = storeOperation(
        {
          agent: "codex",
          afterSummary: ["disable github plugin"],
          beforeSnapshots: [],
          createdAt: "2026-04-07T12:30:11Z",
          status: "pending",
          targets: ["plugins"],
        },
        {
          stateRoot: tempDir,
          hooks: {
            async beforeRename(paths) {
              resolveHookEntered();
              checkpoints.tempPath = paths.tempPath;
              checkpoints.finalPath = paths.finalPath;
              await new Promise<void>((resolve) => {
                releaseRename = resolve;
              });
            },
          },
        },
      );

      await hookEntered;
      expect(checkpoints.tempPath).toBeDefined();
      expect(checkpoints.finalPath).toBeDefined();
      await expect(stat(checkpoints.tempPath!)).resolves.toBeTruthy();
      await expect(stat(checkpoints.finalPath!)).rejects.toThrow();

      releaseRename();
      const operation = await operationPromise;

      const manifestPath = join(tempDir, "operations", `${operation.operationId}.json`);
      expect(manifestPath).toBe(checkpoints.finalPath);
      await expect(stat(checkpoints.tempPath!)).rejects.toThrow();
      await expect(stat(checkpoints.finalPath!)).resolves.toBeTruthy();
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("rejects non-JSON-safe manifest values", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-state-"));

    try {
      await expect(
        storeOperation(
          {
            agent: "codex",
            afterSummary: ["disable github plugin", Number.POSITIVE_INFINITY],
            beforeSnapshots: [],
            createdAt: "2026-04-07T12:30:11Z",
            status: "pending",
            targets: ["plugins"],
          },
          { stateRoot: tempDir },
        ),
      ).rejects.toThrow(/json-safe/i);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
