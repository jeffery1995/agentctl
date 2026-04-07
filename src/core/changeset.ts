import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  createSnapshots,
  finalizeSnapshots,
  restoreSnapshot,
  type SnapshotRecord,
} from "../state/snapshot.js";
import { readOperation, storeNamedOperation, updateOperation } from "../state/store.js";
import type { OperationRecord } from "../state/store.js";
import type { ChangeFile, ChangeSet, MutationInstruction, PlannedMutation } from "./types.ts";

type SnapshotContext = {
  nextId: number;
  objectIds: WeakMap<object, number>;
  symbolIds: Map<symbol, number>;
};

type TaggedSymbol = {
  __snapshotKind: "Symbol";
  description: string | null;
  id: number;
};

type TaggedFunction = {
  __snapshotKind: "Function";
  id: number;
  name: string;
  properties?: TaggedProperty[];
};

type TaggedPrimitive = {
  __snapshotKind: "Primitive";
  value: unknown;
};

type TaggedHole = {
  __snapshotKind: "Hole";
};

type TaggedMap = {
  __snapshotKind: "Map";
  entries: Array<{ key: unknown; value: unknown }>;
  properties?: TaggedProperty[];
};

type TaggedSet = {
  __snapshotKind: "Set";
  items: unknown[];
  properties?: TaggedProperty[];
};

type TaggedArray = {
  __snapshotKind: "Array";
  items: unknown[];
  properties?: TaggedProperty[];
};

type TaggedDate = {
  __snapshotKind: "Date";
  iso: string;
  properties?: TaggedProperty[];
};

type TaggedRegExp = {
  __snapshotKind: "RegExp";
  flags: string;
  properties?: TaggedProperty[];
  source: string;
};

type TaggedObject = {
  __snapshotKind: "Object";
  entries: TaggedProperty[];
  id: number;
  typeName: string;
};

type TaggedProperty = {
  key: string | TaggedSymbol;
  value: unknown;
};

function compareStrings(left: string, right: string): number {
  if (left < right) {
    return -1;
  }

  if (left > right) {
    return 1;
  }

  return 0;
}

function sortSymbols(symbols: symbol[]): symbol[] {
  return symbols
    .map((symbol, index) => ({
      index,
      label: symbol.toString(),
      symbol,
    }))
    .sort((left, right) => compareStrings(left.label, right.label) || left.index - right.index)
    .map(({ symbol }) => symbol);
}

function hasExpandoProperties(value: object): boolean {
  return Object.keys(value).length > 0 || Object.getOwnPropertySymbols(value).length > 0;
}

function createSnapshotContext(): SnapshotContext {
  return {
    nextId: 1,
    objectIds: new WeakMap<object, number>(),
    symbolIds: new Map<symbol, number>(),
  };
}

function nextId(context: SnapshotContext): number {
  const id = context.nextId;
  context.nextId += 1;
  return id;
}

function getObjectId(context: SnapshotContext, value: object): number {
  const existing = context.objectIds.get(value);
  if (existing !== undefined) {
    return existing;
  }

  const id = nextId(context);
  context.objectIds.set(value, id);
  return id;
}

function getSymbolId(context: SnapshotContext, value: symbol): number {
  const existing = context.symbolIds.get(value);
  if (existing !== undefined) {
    return existing;
  }

  const id = nextId(context);
  context.symbolIds.set(value, id);
  return id;
}

function snapshotSymbol(context: SnapshotContext, value: symbol): TaggedSymbol {
  return {
    __snapshotKind: "Symbol",
    description: value.description ?? null,
    id: getSymbolId(context, value),
  };
}

function snapshotPrimitive(value: unknown): TaggedPrimitive {
  return {
    __snapshotKind: "Primitive",
    value,
  };
}

function snapshotHole(): TaggedHole {
  return {
    __snapshotKind: "Hole",
  };
}

function snapshotFunction(context: SnapshotContext, value: Function): TaggedFunction {
  const snapshot: TaggedFunction = {
    __snapshotKind: "Function",
    id: getObjectId(context, value),
    name: value.name || "anonymous",
  };
  const properties: TaggedProperty[] = [];
  const seen = new WeakMap<object, unknown>();
  seen.set(value, snapshot);
  for (const key of Object.keys(value).sort(compareStrings)) {
    properties.push({
      key,
      value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
    });
  }
  for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
    properties.push({
      key: snapshotSymbol(context, key),
      value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
    });
  }
  if (properties.length > 0) {
    snapshot.properties = properties;
  }
  return snapshot;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function shouldBypassStructuredClone(value: unknown): boolean {
  if (value === null || typeof value !== "object") {
    return false;
  }

  if (
    Array.isArray(value) ||
    value instanceof Map ||
    value instanceof Set ||
    value instanceof Date ||
    value instanceof RegExp
  ) {
    return hasExpandoProperties(value);
  }

  return !isPlainObject(value) || Object.getOwnPropertySymbols(value).length > 0;
}

function snapshotValue(value: unknown, context = createSnapshotContext()): unknown {
  if (!shouldBypassStructuredClone(value)) {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to the safe tagged snapshot path.
    }
  }

  return snapshotValueSafely(value, context, new WeakMap<object, unknown>());
}

function snapshotValueSafely(
  value: unknown,
  context: SnapshotContext,
  seen: WeakMap<object, unknown>,
): unknown {
  if (typeof value === "function") {
    const cached = seen.get(value);
    if (cached !== undefined) {
      return cached;
    }

    return snapshotFunction(context, value);
  }

  if (typeof value === "symbol") {
    return snapshotSymbol(context, value);
  }

  if (typeof value === "bigint") {
    return snapshotPrimitive(value);
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  if (Array.isArray(value)) {
    const snapshot: TaggedArray = { __snapshotKind: "Array", items: [] };
    const properties: TaggedProperty[] = [];
    seen.set(value, snapshot);
    for (let index = 0; index < value.length; index += 1) {
      if (Object.prototype.hasOwnProperty.call(value, index)) {
        snapshot.items.push(snapshotValueSafely(value[index], context, seen));
      } else {
        snapshot.items.push(snapshotHole());
      }
    }
    for (const key of Object.keys(value).sort(compareStrings)) {
      if (!/^(?:0|[1-9]\d*)$/.test(key)) {
        properties.push({
          key,
          value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
        });
      }
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      properties.push({
        key: snapshotSymbol(context, key),
        value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
      });
    }
    if (properties.length > 0) {
      snapshot.properties = properties;
    }
    return snapshot;
  }

  if (value instanceof Date) {
    const snapshot: TaggedDate = {
      __snapshotKind: "Date",
      iso: Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString(),
    };
    const properties: TaggedProperty[] = [];
    seen.set(value, snapshot);
    for (const key of Object.keys(value).sort(compareStrings)) {
      properties.push({
        key,
        value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
      });
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      properties.push({
        key: snapshotSymbol(context, key),
        value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
      });
    }
    if (properties.length > 0) {
      snapshot.properties = properties;
    }
    return snapshot;
  }

  if (value instanceof RegExp) {
    const snapshot: TaggedRegExp = {
      __snapshotKind: "RegExp",
      flags: value.flags,
      source: value.source,
    };
    const properties: TaggedProperty[] = [];
    seen.set(value, snapshot);
    for (const key of Object.keys(value).sort(compareStrings)) {
      properties.push({
        key,
        value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
      });
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      properties.push({
        key: snapshotSymbol(context, key),
        value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
      });
    }
    if (properties.length > 0) {
      snapshot.properties = properties;
    }
    return snapshot;
  }

  if (value instanceof Map) {
    const snapshot: TaggedMap = { __snapshotKind: "Map", entries: [] };
    const properties: TaggedProperty[] = [];
    seen.set(value, snapshot);
    for (const [key, entryValue] of value.entries()) {
      snapshot.entries.push({
        key: snapshotValueSafely(key, context, seen),
        value: snapshotValueSafely(entryValue, context, seen),
      });
    }
    for (const key of Object.keys(value).sort(compareStrings)) {
      properties.push({
        key,
        value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
      });
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      properties.push({
        key: snapshotSymbol(context, key),
        value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
      });
    }
    if (properties.length > 0) {
      snapshot.properties = properties;
    }
    return snapshot;
  }

  if (value instanceof Set) {
    const snapshot: TaggedSet = { __snapshotKind: "Set", items: [] };
    const properties: TaggedProperty[] = [];
    seen.set(value, snapshot);
    for (const item of value.values()) {
      snapshot.items.push(snapshotValueSafely(item, context, seen));
    }
    for (const key of Object.keys(value).sort(compareStrings)) {
      properties.push({
        key,
        value: snapshotValueSafely((value as unknown as Record<string, unknown>)[key], context, seen),
      });
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      properties.push({
        key: snapshotSymbol(context, key),
        value: snapshotValueSafely((value as unknown as Record<symbol, unknown>)[key], context, seen),
      });
    }
    if (properties.length > 0) {
      snapshot.properties = properties;
    }
    return snapshot;
  }

  if (isPlainObject(value)) {
    const clone: Record<PropertyKey, unknown> = {};
    seen.set(value, clone);
    for (const key of Object.keys(value).sort(compareStrings)) {
      clone[key] = snapshotValueSafely((value as Record<string, unknown>)[key], context, seen);
    }
    for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
      clone[key] = snapshotValueSafely((value as Record<symbol, unknown>)[key], context, seen);
    }
    return clone;
  }

  const snapshot: TaggedObject = {
    __snapshotKind: "Object",
    entries: [],
    id: getObjectId(context, value),
    typeName: value.constructor?.name || "Object",
  };
  seen.set(value, snapshot);

  for (const key of Object.keys(value).sort(compareStrings)) {
    snapshot.entries.push({
      key,
      value: snapshotValueSafely((value as Record<string, unknown>)[key], context, seen),
    });
  }

  for (const key of sortSymbols(Object.getOwnPropertySymbols(value))) {
    snapshot.entries.push({
      key: snapshotSymbol(context, key),
      value: snapshotValueSafely((value as Record<symbol, unknown>)[key], context, seen),
    });
  }

  return snapshot;
}

export function buildChangeSet(mutations: readonly PlannedMutation[]): ChangeSet {
  const files = new Map<string, ChangeFile>();
  const context = createSnapshotContext();

  for (const mutation of mutations) {
    const snapshot = {
      filePath: snapshotValue(mutation.filePath, context),
      keyPath: snapshotValue(mutation.keyPath, context),
      before: snapshotValue(mutation.before, context),
      after: snapshotValue(mutation.after, context),
      instruction: snapshotValue(mutation.instruction, context),
    } as PlannedMutation;
    const existing = files.get(mutation.filePath);
    if (existing) {
      existing.mutations.push(snapshot);
      continue;
    }

    files.set(mutation.filePath, {
      filePath: mutation.filePath,
      mutations: [snapshot],
    });
  }

  return {
    files: [...files.values()],
  };
}

export interface ApplyContext {
  now?: () => string;
  stateRoot?: string;
}

export interface AppliedOperation extends OperationRecord {
  beforeSnapshots: SnapshotRecord[];
  changeSet: ChangeSet;
  createdAt: string;
  operationId: string;
  revertedAt?: string;
  status: "applied" | "reverted";
}

function applyJsonPluginToggle(
  document: Record<string, unknown>,
  instruction: Extract<MutationInstruction, { driver: "json-plugin-toggle" }>,
  after: unknown,
): Record<string, unknown> {
  const enabledPlugins =
    document.enabledPlugins && typeof document.enabledPlugins === "object" && !Array.isArray(document.enabledPlugins)
      ? { ...(document.enabledPlugins as Record<string, unknown>) }
      : {};

  enabledPlugins[instruction.pluginId] = after;

  return {
    ...document,
    enabledPlugins,
  };
}

function applyTomlPluginToggle(
  contents: string,
  instruction: Extract<MutationInstruction, { driver: "toml-plugin-toggle" }>,
  after: unknown,
): string {
  const renderedValue = after === true ? "true" : "false";
  const sectionHeader = `[plugins."${instruction.pluginId}"]`;
  const lines = contents.split(/\r?\n/u);
  let sectionStart = -1;
  let sectionEnd = lines.length;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line === sectionHeader) {
      sectionStart = index;
      continue;
    }

    if (sectionStart !== -1 && line.startsWith("[")) {
      sectionEnd = index;
      break;
    }
  }

  if (sectionStart === -1) {
    const trimmed = contents.trimEnd();
    return `${trimmed}${trimmed.length > 0 ? "\n\n" : ""}${sectionHeader}\nenabled = ${renderedValue}\n`;
  }

  for (let index = sectionStart + 1; index < sectionEnd; index += 1) {
    if (/^enabled\s*=/.test(lines[index].trim())) {
      lines[index] = `enabled = ${renderedValue}`;
      return `${lines.join("\n").replace(/\n*$/u, "")}\n`;
    }
  }

  lines.splice(sectionEnd, 0, `enabled = ${renderedValue}`);
  return `${lines.join("\n").replace(/\n*$/u, "")}\n`;
}

async function atomicWriteFile(filePath: string, contents: string): Promise<void> {
  const tempPath = join(dirname(filePath), `.agentctl-write-${randomUUID()}.tmp`);
  await mkdir(dirname(tempPath), { recursive: true });
  await writeFile(tempPath, contents, "utf8");
  await rename(tempPath, filePath);
}

async function writeJsonChangeFile(file: ChangeFile): Promise<void> {
  const contents = await readFile(file.filePath, "utf8");
  let document = JSON.parse(contents) as Record<string, unknown>;

  for (const mutation of file.mutations) {
    if (mutation.instruction?.driver !== "json-plugin-toggle") {
      throw new Error(`unsupported JSON mutation: ${mutation.keyPath}`);
    }

    document = applyJsonPluginToggle(document, mutation.instruction, mutation.after);
  }

  await atomicWriteFile(file.filePath, `${JSON.stringify(document, null, 2)}\n`);
}

async function writeTomlChangeFile(file: ChangeFile): Promise<void> {
  let contents = await readFile(file.filePath, "utf8");

  for (const mutation of file.mutations) {
    if (mutation.instruction?.driver !== "toml-plugin-toggle") {
      throw new Error(`unsupported TOML mutation: ${mutation.keyPath}`);
    }

    contents = applyTomlPluginToggle(contents, mutation.instruction, mutation.after);
  }

  await atomicWriteFile(file.filePath, contents);
}

async function writeMutations(changeSet: ChangeSet): Promise<void> {
  for (const file of changeSet.files) {
    const driver = file.mutations[0]?.instruction?.driver;
    if (driver === "json-plugin-toggle") {
      await writeJsonChangeFile(file);
      continue;
    }

    if (driver === "toml-plugin-toggle") {
      await writeTomlChangeFile(file);
      continue;
    }

    throw new Error(`unsupported mutation driver for ${file.filePath}`);
  }
}

export async function applyChangeSet(
  changeSet: ChangeSet,
  context: ApplyContext = {},
): Promise<AppliedOperation> {
  const pendingSnapshots = await createSnapshots(
    changeSet.files.map((file) => file.filePath),
    { stateRoot: context.stateRoot },
  );

  await writeMutations(changeSet);

  const beforeSnapshots = await finalizeSnapshots(pendingSnapshots);
  return (await storeNamedOperation(
    {
      operationId: randomUUID(),
      beforeSnapshots,
      changeSet,
      createdAt: context.now?.() ?? new Date().toISOString(),
      status: "applied",
    },
    { stateRoot: context.stateRoot },
  )) as AppliedOperation;
}

export async function revertOperation(
  operationId: string,
  context: ApplyContext = {},
): Promise<AppliedOperation> {
  const operation = await readOperation<AppliedOperation>(operationId, { stateRoot: context.stateRoot });
  for (const snapshot of operation.beforeSnapshots) {
    await restoreSnapshot(snapshot);
  }

  return (await updateOperation(
    operationId,
    {
      revertedAt: context.now?.() ?? new Date().toISOString(),
      status: "reverted",
    },
    { stateRoot: context.stateRoot },
  )) as AppliedOperation;
}
