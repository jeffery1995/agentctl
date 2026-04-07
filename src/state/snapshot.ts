import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface SnapshotRecord {
  filePath: string;
  snapshotPath: string;
  expectedHash: string;
}

export interface RestoreSnapshotHooks {
  beforeFinalValidation?(): void | Promise<void>;
}

export async function hashFile(filePath: string): Promise<string> {
  const content = await readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
}

export async function assertRevertSafe(filePath: string, expectedHash: string): Promise<void> {
  const currentHash = await hashFile(filePath);
  if (currentHash !== expectedHash) {
    throw new Error(`conflict: ${filePath} changed outside agentctl`);
  }
}

async function acquireRestoreLock(filePath: string): Promise<{ release: () => Promise<void> }> {
  const lockPath = `${filePath}.agentctl.lock`;
  const handle = await open(lockPath, "wx");
  await handle.writeFile(`${process.pid}\n`);

  return {
    async release() {
      await handle.close();
      await rm(lockPath, { force: true });
    },
  };
}

export async function restoreSnapshot(
  snapshot: SnapshotRecord,
  hooks: RestoreSnapshotHooks = {},
): Promise<void> {
  const lock = await acquireRestoreLock(snapshot.filePath);
  const tempPath = join(dirname(snapshot.filePath), `.agentctl-restore-${randomUUID()}.tmp`);

  try {
    await assertRevertSafe(snapshot.filePath, snapshot.expectedHash);

    const contents = await readFile(snapshot.snapshotPath);
    const expectedRestoredHash = createHash("sha256").update(contents).digest("hex");

    await assertRevertSafe(snapshot.filePath, snapshot.expectedHash);

    await mkdir(dirname(tempPath), { recursive: true });
    await writeFile(tempPath, contents);

    await hooks.beforeFinalValidation?.();
    await assertRevertSafe(snapshot.filePath, snapshot.expectedHash);

    await rename(tempPath, snapshot.filePath);

    const restoredHash = await hashFile(snapshot.filePath);
    if (restoredHash !== expectedRestoredHash) {
      throw new Error(`conflict: ${snapshot.filePath} changed during restore`);
    }
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  } finally {
    await lock.release();
  }
}
