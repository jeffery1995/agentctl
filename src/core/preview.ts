import type { ChangeSet, PlannedMutation } from "./types.ts";

type PreviewContext = {
  nextObjectId: number;
  nextSymbolId: number;
  objectIds: WeakMap<object, number>;
  symbolIds: Map<symbol, number>;
};

type TaggedSnapshot = {
  __snapshotKind: string;
  [key: string]: unknown;
};

type TaggedProperty = {
  key: string | symbol | { description: string | null; id: number };
  value: unknown;
};

type TaggedArraySnapshot = TaggedSnapshot & { __snapshotKind: "Array"; items: unknown[] };
type TaggedPrimitiveSnapshot = TaggedSnapshot & { __snapshotKind: "Primitive"; value: unknown };
type TaggedHoleSnapshot = TaggedSnapshot & { __snapshotKind: "Hole" };
type TaggedMapSnapshot = TaggedSnapshot & { __snapshotKind: "Map"; entries: Array<{ key: unknown; value: unknown }> };
type TaggedSetSnapshot = TaggedSnapshot & { __snapshotKind: "Set"; items: unknown[] };
type TaggedObjectSnapshot = TaggedSnapshot & {
  __snapshotKind: "Object";
  entries: TaggedProperty[];
};
type TaggedFunctionSnapshot = TaggedSnapshot & {
  __snapshotKind: "Function";
  id: number;
  name: string;
};
type TaggedSymbolSnapshot = TaggedSnapshot & {
  __snapshotKind: "Symbol";
  description: string | null;
  id: number;
};
type TaggedDateSnapshot = TaggedSnapshot & { __snapshotKind: "Date"; iso: string };
type TaggedRegExpSnapshot = TaggedSnapshot & { __snapshotKind: "RegExp"; flags: string; source: string };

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

function createPreviewContext(): PreviewContext {
  return {
    nextObjectId: 1,
    nextSymbolId: 1,
    objectIds: new WeakMap<object, number>(),
    symbolIds: new Map<symbol, number>(),
  };
}

function getObjectId(context: PreviewContext, value: object): number {
  const existing = context.objectIds.get(value);
  if (existing !== undefined) {
    return existing;
  }

  const id = context.nextObjectId;
  context.nextObjectId += 1;
  context.objectIds.set(value, id);
  return id;
}

function getSymbolId(context: PreviewContext, value: symbol): number {
  const existing = context.symbolIds.get(value);
  if (existing !== undefined) {
    return existing;
  }

  const id = context.nextSymbolId;
  context.nextSymbolId += 1;
  context.symbolIds.set(value, id);
  return id;
}

function escapeCodePoint(codePoint: number): string {
  switch (codePoint) {
    case 0x08:
      return "\\b";
    case 0x09:
      return "\\t";
    case 0x0a:
      return "\\n";
    case 0x0b:
      return "\\v";
    case 0x0c:
      return "\\f";
    case 0x0d:
      return "\\r";
    case 0x061c:
      return "\\u061C";
    case 0x200e:
      return "\\u200E";
    case 0x200f:
      return "\\u200F";
    case 0x2028:
      return "\\u2028";
    case 0x2029:
      return "\\u2029";
    case 0x202a:
      return "\\u202A";
    case 0x202b:
      return "\\u202B";
    case 0x202c:
      return "\\u202C";
    case 0x202d:
      return "\\u202D";
    case 0x202e:
      return "\\u202E";
    case 0x2066:
      return "\\u2066";
    case 0x2067:
      return "\\u2067";
    case 0x2068:
      return "\\u2068";
    case 0x2069:
      return "\\u2069";
  }

  if (codePoint <= 0xffff) {
    return `\\u${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
  }

  return `\\u{${codePoint.toString(16).toUpperCase()}}`;
}

function escapeControlCharacters(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (char) => {
    const codePoint = char.codePointAt(0);
    return codePoint === undefined ? char : escapeCodePoint(codePoint);
  });
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isTaggedArraySnapshot(value: unknown): value is TaggedArraySnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Array" && Array.isArray(value.items);
}

function isTaggedPrimitiveSnapshot(value: unknown): value is TaggedPrimitiveSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Primitive" && "value" in value;
}

function isTaggedHoleSnapshot(value: unknown): value is TaggedHoleSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Hole";
}

function isTaggedDateSnapshot(value: unknown): value is TaggedDateSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Date" && typeof value.iso === "string";
}

function isTaggedRegExpSnapshot(value: unknown): value is TaggedRegExpSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "RegExp" && typeof value.source === "string" && typeof value.flags === "string";
}

function isTaggedSymbolSnapshot(value: unknown): value is TaggedSymbolSnapshot {
  return (
    isObjectRecord(value) &&
    value.__snapshotKind === "Symbol" &&
    (typeof value.description === "string" || value.description === null) &&
    typeof value.id === "number"
  );
}

function isTaggedFunctionSnapshot(value: unknown): value is TaggedFunctionSnapshot {
  return isObjectRecord(value) &&
    value.__snapshotKind === "Function" &&
    typeof value.id === "number" &&
    typeof value.name === "string";
}

function isTaggedMapSnapshot(value: unknown): value is TaggedMapSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Map" && Array.isArray(value.entries);
}

function isTaggedSetSnapshot(value: unknown): value is TaggedSetSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Set" && Array.isArray(value.items);
}

function isTaggedObjectSnapshot(value: unknown): value is TaggedObjectSnapshot {
  return isObjectRecord(value) && value.__snapshotKind === "Object" && Array.isArray(value.entries);
}

function renderActualSymbolReference(value: symbol, id: number): string {
  const description = escapeControlCharacters(value.description ?? "");
  const label = description ? `Symbol(${description})` : "Symbol";
  return `${label}#${id}`;
}

function renderTaggedSymbolReference(value: { description: string | null; id: number }): string {
  const description = escapeControlCharacters(value.description ?? "");
  const label = description ? `Symbol(${description})` : "Symbol";
  return `${label}#${value.id}`;
}

function renderFunctionReference(value: { id: number; name: string }): string {
  return `Function(${escapeControlCharacters(value.name)})#${value.id}`;
}

function renderPropertyKey(
  value: string | symbol | { description: string | null; id: number },
  context: PreviewContext,
): string {
  if (typeof value === "string") {
    return escapeControlCharacters(value);
  }

  return typeof value === "symbol"
    ? `[${renderActualSymbolReference(value, getSymbolId(context, value))}]`
    : `[${renderTaggedSymbolReference(value)}]`;
}

function renderTaggedProperties(properties: TaggedProperty[] | undefined, context: PreviewContext, seen: WeakMap<object, string>): string {
  if (!properties || properties.length === 0) {
    return "";
  }

  const entries = properties.map((entry, index) => ({
    index,
    keyLabel: renderPropertyKey(entry.key, context),
    rendered: `${renderPropertyKey(entry.key, context)}: ${formatStructuredValue(entry.value, context, seen)}`,
  }));
  entries.sort((left, right) => compareStrings(left.keyLabel, right.keyLabel) || left.index - right.index);
  return `{${entries.map((entry) => entry.rendered).join(", ")}}`;
}

function renderTaggedMap(value: TaggedSnapshot, context: PreviewContext, seen: WeakMap<object, string>): string {
  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  seen.set(value, "Map{[Circular]}");
  const entries = (value.entries as Array<{ key: unknown; value: unknown }>).map((entry, index) => ({
    index,
    keyLabel: formatStructuredValue(entry.key, context, seen),
    rendered: `${formatStructuredValue(entry.key, context, seen)} => ${formatStructuredValue(entry.value, context, seen)}`,
  }));

  entries.sort((left, right) => compareStrings(left.keyLabel, right.keyLabel) || left.index - right.index);
  const rendered = `Map{${entries.map((entry) => entry.rendered).join(", ")}}${renderTaggedProperties(
    value.properties as TaggedProperty[] | undefined,
    context,
    seen,
  )}`;
  seen.set(value, rendered);
  return rendered;
}

function renderTaggedSet(value: TaggedSnapshot, context: PreviewContext, seen: WeakMap<object, string>): string {
  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  seen.set(value, "Set[[Circular]]");
  const items = (value.items as unknown[]).map((item, index) => ({
    index,
    itemLabel: formatStructuredValue(item, context, seen),
    rendered: formatStructuredValue(item, context, seen),
  }));
  items.sort((left, right) => compareStrings(left.itemLabel, right.itemLabel) || left.index - right.index);
  const rendered = `Set[${items.map((item) => item.rendered).join(", ")}]${renderTaggedProperties(
    value.properties as TaggedProperty[] | undefined,
    context,
    seen,
  )}`;
  seen.set(value, rendered);
  return rendered;
}

function renderTaggedObject(value: TaggedSnapshot, context: PreviewContext, seen: WeakMap<object, string>): string {
  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  const typeName = escapeControlCharacters(String(value.typeName ?? "Object"));
  const id = typeof value.id === "number" ? `#${value.id}` : "";
  seen.set(value, `${typeName}${id}{[Circular]}`);
  const entries = (value.entries as Array<{ key: string | { description: string | null; id: number }; value: unknown }>).map(
    (entry) => `${renderPropertyKey(entry.key, context)}: ${formatStructuredValue(entry.value, context, seen)}`,
  );
  const rendered = entries.length > 0 ? `${typeName}${id}{${entries.join(", ")}}` : `${typeName}${id}`;
  seen.set(value, rendered);
  return rendered;
}

function renderTaggedFunction(value: TaggedSnapshot, context: PreviewContext, seen: WeakMap<object, string>): string {
  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  const id = typeof value.id === "number" ? `#${value.id}` : "";
  const name = escapeControlCharacters(String(value.name ?? "anonymous"));
  seen.set(value, `Function(${name})${id}{[Circular]}`);
  const rendered = `Function(${name})${id}${renderTaggedProperties(
    value.properties as TaggedProperty[] | undefined,
    context,
    seen,
  )}`;
  seen.set(value, rendered);
  return rendered;
}

function formatStructuredValue(value: unknown, context: PreviewContext, seen = new WeakMap<object, string>()): string {
  if (typeof value === "string") {
    return escapeControlCharacters(JSON.stringify(value) ?? value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (typeof value === "bigint") {
    return `${value}n`;
  }

  if (value === undefined) {
    return "undefined";
  }

  if (value === null) {
    return "null";
  }

  if (typeof value === "symbol") {
    return renderActualSymbolReference(value, getSymbolId(context, value));
  }

  if (typeof value === "function") {
    return renderFunctionReference({
      id: getObjectId(context, value),
      name: value.name || "anonymous",
    });
  }

  if (typeof value !== "object") {
    return escapeControlCharacters(String(value));
  }

  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  if (isTaggedArraySnapshot(value)) {
    return `Array[${value.items.map((item) => formatStructuredValue(item, context, seen)).join(", ")}]${renderTaggedProperties(
      value.properties as TaggedProperty[] | undefined,
      context,
      seen,
    )}`;
  }

  if (isTaggedPrimitiveSnapshot(value)) {
    return formatStructuredValue(value.value, context, seen);
  }

  if (isTaggedHoleSnapshot(value)) {
    return "<hole>";
  }

  if (isTaggedDateSnapshot(value)) {
    return `Date(${escapeControlCharacters(value.iso)})${renderTaggedProperties(
      value.properties as TaggedProperty[] | undefined,
      context,
      seen,
    )}`;
  }

  if (isTaggedRegExpSnapshot(value)) {
    return `RegExp(/${escapeControlCharacters(value.source)}/${escapeControlCharacters(value.flags)})${renderTaggedProperties(
      value.properties as TaggedProperty[] | undefined,
      context,
      seen,
    )}`;
  }

  if (isTaggedSymbolSnapshot(value)) {
    return renderTaggedSymbolReference({
      description: value.description,
      id: value.id,
    });
  }

  if (isTaggedFunctionSnapshot(value)) {
    return renderTaggedFunction(value, context, seen);
  }

  if (isTaggedMapSnapshot(value)) {
    return renderTaggedMap(value, context, seen);
  }

  if (isTaggedSetSnapshot(value)) {
    return renderTaggedSet(value, context, seen);
  }

  if (isTaggedObjectSnapshot(value)) {
    return renderTaggedObject(value, context, seen);
  }

  if (value instanceof Date) {
    try {
      return escapeControlCharacters(`Date(${value.toISOString()})`);
    } catch {
      return "Date(Invalid Date)";
    }
  }

  if (value instanceof RegExp) {
    return escapeControlCharacters(`RegExp(${value.toString()})`);
  }

  if (Array.isArray(value)) {
    seen.set(value, "[Circular]");
    const rendered = `[${value.map((item) => formatStructuredValue(item, context, seen)).join(", ")}]`;
    seen.set(value, rendered);
    return rendered;
  }

  if (value instanceof Map) {
    seen.set(value, "Map{[Circular]}");
    const entries = [...value.entries()]
      .map(([key, entryValue], index) => ({
        index,
        keyLabel: formatStructuredValue(key, context, seen),
        rendered: `${formatStructuredValue(key, context, seen)} => ${formatStructuredValue(entryValue, context, seen)}`,
      }))
      .sort((left, right) => compareStrings(left.keyLabel, right.keyLabel) || left.index - right.index);
    const rendered = `Map{${entries.map((entry) => entry.rendered).join(", ")}}`;
    seen.set(value, rendered);
    return rendered;
  }

  if (value instanceof Set) {
    seen.set(value, "Set[[Circular]]");
    const items = [...value.values()]
      .map((item, index) => ({
        index,
        itemLabel: formatStructuredValue(item, context, seen),
        rendered: formatStructuredValue(item, context, seen),
      }))
      .sort((left, right) => compareStrings(left.itemLabel, right.itemLabel) || left.index - right.index);
    const rendered = `Set[${items.map((item) => item.rendered).join(", ")}]`;
    seen.set(value, rendered);
    return rendered;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return escapeControlCharacters(String(value));
  }

  seen.set(value, "{[Circular]}");
  const stringEntries = Object.keys(value)
    .sort(compareStrings)
    .map((key) => `${escapeControlCharacters(key)}: ${formatStructuredValue((value as Record<string, unknown>)[key], context, seen)}`);
  const symbolEntries = sortSymbols(Object.getOwnPropertySymbols(value)).map(
    (key) => `[${renderActualSymbolReference(key, getSymbolId(context, key))}]: ${formatStructuredValue((value as Record<symbol, unknown>)[key], context, seen)}`,
  );
  const rendered = `{${[...stringEntries, ...symbolEntries].join(", ")}}`;
  seen.set(value, rendered);
  return rendered;
}

function formatValue(value: PlannedMutation["before"], context: PreviewContext): string {
  return formatStructuredValue(value, context);
}

export function renderPreview(changeSet: ChangeSet): string {
  const context = createPreviewContext();
  const lines = ["preview", `affected files: ${changeSet.files.length}`];

  for (const file of changeSet.files) {
    lines.push(`- ${escapeControlCharacters(file.filePath)}`);
    for (const mutation of file.mutations) {
      lines.push(
        `  - ${escapeControlCharacters(mutation.keyPath)}: ${formatValue(mutation.before, context)} -> ${formatValue(mutation.after, context)}`,
      );
    }
  }

  return lines.join("\n");
}
