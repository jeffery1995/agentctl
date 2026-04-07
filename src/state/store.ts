import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { resolveStateRoot } from "./paths.js";

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface StateContext {
  stateRoot?: string;
  hooks?: StoreOperationHooks;
}

export interface OperationRecord {
  operationId: string;
  [key: string]: unknown;
}

export interface StoreOperationHooks {
  beforeRename?(paths: { finalPath: string; tempPath: string }): void | Promise<void>;
}

function operationsDirectory(stateRoot: string): string {
  return join(stateRoot, "operations");
}

function operationPath(stateRoot: string, operationId: string): string {
  return join(operationsDirectory(stateRoot), `${operationId}.json`);
}

function tempOperationPath(stateRoot: string, operationId: string): string {
  return join(operationsDirectory(stateRoot), `.${operationId}.json.tmp`);
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sanitizeJsonValue(value: unknown, path: string, stack: WeakSet<object>): JsonValue {
  if (value === null) {
    return null;
  }

  switch (typeof value) {
    case "string":
    case "boolean":
      return value;
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error(`operation manifests must be JSON-safe: ${path} is not a finite number`);
      }
      return value;
    case "undefined":
      throw new Error(`operation manifests must be JSON-safe: ${path} is undefined`);
    case "bigint":
      throw new Error(`operation manifests must be JSON-safe: ${path} is a bigint`);
    case "symbol":
      throw new Error(`operation manifests must be JSON-safe: ${path} is a symbol`);
    case "function":
      throw new Error(`operation manifests must be JSON-safe: ${path} is a function`);
    case "object":
      break;
  }

  if (Array.isArray(value)) {
    if (stack.has(value)) {
      throw new Error(`operation manifests must be JSON-safe: ${path} contains a circular reference`);
    }

    stack.add(value);
    try {
      return value.map((item, index) => sanitizeJsonValue(item, `${path}[${index}]`, stack));
    } finally {
      stack.delete(value);
    }
  }

  if (!isPlainObject(value)) {
    const typeName = value.constructor?.name ?? "Object";
    throw new Error(`operation manifests must be JSON-safe: ${path} is a ${typeName}`);
  }

  if (stack.has(value)) {
    throw new Error(`operation manifests must be JSON-safe: ${path} contains a circular reference`);
  }

  const symbolKeys = Object.getOwnPropertySymbols(value);
  if (symbolKeys.length > 0) {
    throw new Error(`operation manifests must be JSON-safe: ${path} contains symbol keys`);
  }

  stack.add(value);
  try {
    const sanitized: { [key: string]: JsonValue } = {};
    for (const [key, child] of Object.entries(value)) {
      sanitized[key] = sanitizeJsonValue(child, `${path}.${key}`, stack);
    }
    return sanitized;
  } finally {
    stack.delete(value);
  }
}

function sanitizeOperation(operation: Record<string, unknown>): { [key: string]: JsonValue } {
  const sanitized = sanitizeJsonValue(operation, "operation", new WeakSet<object>());
  if (Array.isArray(sanitized) || sanitized === null || typeof sanitized !== "object") {
    throw new Error("operation manifests must be JSON-safe objects");
  }

  return sanitized as { [key: string]: JsonValue };
}

export async function storeOperation(
  operation: Omit<OperationRecord, "operationId">,
  context: StateContext = {},
): Promise<OperationRecord> {
  const stateRoot = resolveStateRoot(context.stateRoot);
  const operationId = randomUUID();
  const sanitizedOperation = sanitizeOperation(operation as Record<string, unknown>);
  const record: OperationRecord = {
    ...sanitizedOperation,
    operationId,
  };
  const finalPath = operationPath(stateRoot, operationId);
  const tempPath = tempOperationPath(stateRoot, operationId);

  await mkdir(operationsDirectory(stateRoot), { recursive: true });
  try {
    await writeFile(tempPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    await context.hooks?.beforeRename?.({ finalPath, tempPath });
    await rename(tempPath, finalPath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }

  return record;
}

export { resolveStateRoot } from "./paths.js";
