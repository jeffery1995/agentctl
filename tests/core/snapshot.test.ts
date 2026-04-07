import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { restoreSnapshot } from "../../src/state/snapshot.ts";

function hash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("restoreSnapshot", () => {
  it("restores the snapshot when the file hash still matches the expected post-apply hash", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-snapshot-"));
    const filePath = join(tempDir, "settings.json");
    const snapshotPath = join(tempDir, "snapshots", "settings.json");

    try {
      await mkdir(dirname(snapshotPath), { recursive: true });
      await writeFile(snapshotPath, "original", "utf8");
      await writeFile(filePath, "applied", "utf8");

      await restoreSnapshot({
        expectedHash: hash("applied"),
        filePath,
        snapshotPath,
      });

      expect(await readFile(filePath, "utf8")).toBe("original");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("refuses to revert if the current file hash no longer matches the expected post-apply hash", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-snapshot-"));
    const filePath = join(tempDir, "settings.json");
    const snapshotPath = join(tempDir, "snapshots", "settings.json");

    try {
      await mkdir(dirname(snapshotPath), { recursive: true });
      await writeFile(snapshotPath, "original", "utf8");
      await writeFile(filePath, "applied", "utf8");
      const expectedHash = hash("applied");
      await writeFile(filePath, "user-edited", "utf8");

      await expect(
        restoreSnapshot({
          expectedHash,
          filePath,
          snapshotPath,
        }),
      ).rejects.toThrow("conflict");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("detects a change that lands after the initial safety check but before the overwrite completes", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-snapshot-"));
    const filePath = join(tempDir, "settings.json");
    const snapshotPath = join(tempDir, "snapshots", "settings.json");
    const largeSnapshot = "original-snapshot\n".repeat(500_000);

    try {
      await mkdir(dirname(snapshotPath), { recursive: true });
      await writeFile(snapshotPath, largeSnapshot, "utf8");
      await writeFile(filePath, "applied", "utf8");

      const expectedHash = hash("applied");
      const restore = restoreSnapshot({
        expectedHash,
        filePath,
        snapshotPath,
      }, {
        beforeFinalValidation: async () => {
          await writeFile(filePath, "user-edited", "utf8");
        },
      });

      await expect(restore).rejects.toThrow("conflict");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
