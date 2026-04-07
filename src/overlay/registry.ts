import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { AgentId, ConfigItem } from "../adapters/base.ts";
import type { ConfigKind, DesiredState } from "../core/types.ts";
import { resolveStateRoot } from "../state/paths.js";

type OverlayKind = Extract<ConfigKind, "skill" | "prompt">;

export interface OverlayContext {
  stateRoot?: string;
}

export interface OverlayRecord {
  agent: AgentId;
  kind: OverlayKind;
  itemId: string;
  desiredState: DesiredState;
}

type OverlayRegistryFile = {
  records: OverlayRecord[];
};

function isOverlayKind(kind: ConfigKind): kind is OverlayKind {
  return kind === "skill" || kind === "prompt";
}

export function overlayRegistryPath(stateRoot?: string): string {
  return join(resolveStateRoot(stateRoot), "overlay-registry.json");
}

function tempOverlayRegistryPath(stateRoot?: string): string {
  return join(resolveStateRoot(stateRoot), ".overlay-registry.json.tmp");
}

async function readRegistry(context: OverlayContext = {}): Promise<OverlayRegistryFile> {
  try {
    const contents = await readFile(overlayRegistryPath(context.stateRoot), "utf8");
    return JSON.parse(contents) as OverlayRegistryFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { records: [] };
    }

    throw error;
  }
}

async function writeRegistry(records: OverlayRecord[], context: OverlayContext = {}): Promise<void> {
  const stateRoot = resolveStateRoot(context.stateRoot);
  const finalPath = overlayRegistryPath(stateRoot);
  const tempPath = tempOverlayRegistryPath(stateRoot);

  await mkdir(stateRoot, { recursive: true });
  try {
    await writeFile(tempPath, `${JSON.stringify({ records }, null, 2)}\n`, "utf8");
    await rename(tempPath, finalPath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
}

export async function setOverlayState(
  record: OverlayRecord,
  context: OverlayContext = {},
): Promise<OverlayRecord> {
  const registry = await readRegistry(context);
  const nextRecords = registry.records.filter(
    (existing) =>
      !(
        existing.agent === record.agent &&
        existing.kind === record.kind &&
        existing.itemId === record.itemId
      ),
  );
  nextRecords.push(record);
  nextRecords.sort(
    (left, right) =>
      left.agent.localeCompare(right.agent) ||
      left.kind.localeCompare(right.kind) ||
      left.itemId.localeCompare(right.itemId),
  );

  await writeRegistry(nextRecords, context);
  return record;
}

export async function getOverlayState(
  agent: AgentId,
  kind: OverlayKind,
  itemId: string,
  context: OverlayContext = {},
): Promise<DesiredState | undefined> {
  const registry = await readRegistry(context);
  return registry.records.find(
    (record) => record.agent === agent && record.kind === kind && record.itemId === itemId,
  )?.desiredState;
}

export async function listOverlayRecords(
  agent: AgentId,
  kind: ConfigKind,
  context: OverlayContext = {},
): Promise<OverlayRecord[]> {
  if (!isOverlayKind(kind)) {
    return [];
  }

  const registry = await readRegistry(context);
  return registry.records.filter((record) => record.agent === agent && record.kind === kind);
}

export function applyOverlayState(
  item: ConfigItem,
  overlay: OverlayRecord | undefined,
): ConfigItem {
  if (!overlay) {
    return item;
  }

  return {
    ...item,
    enabled: overlay.desiredState === "enabled",
    managedState: overlay.desiredState,
    managementMode: "overlay",
  };
}

export function overlayRecordToItem(
  record: OverlayRecord,
  context: OverlayContext = {},
): ConfigItem {
  return {
    id: record.itemId,
    kind: record.kind,
    enabled: record.desiredState === "enabled",
    managedState: record.desiredState,
    managementMode: "overlay",
    sourcePaths: [overlayRegistryPath(context.stateRoot)],
  };
}
