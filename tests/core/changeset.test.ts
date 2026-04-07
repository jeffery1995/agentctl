import { describe, expect, it } from "vitest";

import { buildChangeSet } from "../../src/core/changeset.ts";

describe("buildChangeSet", () => {
  it("groups pending mutations by file path", () => {
    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: 'enabledPlugins["x"]',
        before: true,
        after: false,
      },
      {
        filePath: "/tmp/settings.json",
        keyPath: 'enabledPlugins["y"]',
        before: false,
        after: true,
      },
      {
        filePath: "/tmp/other.json",
        keyPath: "featureFlags.beta",
        before: false,
        after: true,
      },
    ]);

    expect(changeSet.files).toHaveLength(2);
    expect(changeSet.files[0].filePath).toBe("/tmp/settings.json");
    expect(changeSet.files[0].mutations).toHaveLength(2);
    expect(changeSet.files[0].mutations[0].after).toBe(false);
    expect(changeSet.files[1].filePath).toBe("/tmp/other.json");
  });

  it("snapshots grouped mutations so later caller changes do not leak", () => {
    const mutation = {
      filePath: "/tmp/settings.json",
      keyPath: "featureFlags.experimental",
      before: { enabled: true },
      after: { enabled: false },
    };

    const changeSet = buildChangeSet([mutation]);
    const planned = changeSet.files[0].mutations[0];

    mutation.filePath = "/tmp/changed.json";
    mutation.keyPath = "featureFlags.changed";
    mutation.before.enabled = false;
    mutation.after.enabled = true;

    expect(planned).not.toBe(mutation);
    expect(planned.filePath).toBe("/tmp/settings.json");
    expect(planned.keyPath).toBe("featureFlags.experimental");
    expect(planned.before).toEqual({ enabled: true });
    expect(planned.after).toEqual({ enabled: false });
  });

  it("falls back to a deterministic snapshot when structuredClone cannot clone a value", () => {
    const mutation = {
      filePath: "/tmp/settings.json",
      keyPath: "featureFlags.experimental",
      before: { mode: Symbol("legacy") },
      after: { mode: Symbol("modern") },
    };

    const changeSet = buildChangeSet([mutation]);
    const planned = changeSet.files[0].mutations[0];

    expect(planned.before).toEqual({
      mode: {
        __snapshotKind: "Symbol",
        description: "legacy",
        id: expect.any(Number),
      },
    });
    expect(planned.after).toEqual({
      mode: {
        __snapshotKind: "Symbol",
        description: "modern",
        id: expect.any(Number),
      },
    });
    expect(() => buildChangeSet([mutation])).not.toThrow();
  });

  it("preserves symbol-keyed properties in snapshots", () => {
    const token = Symbol("token");
    const mutation = {
      filePath: "/tmp/settings.json",
      keyPath: "featureFlags.experimental",
      before: { [token]: { enabled: true } },
      after: { [token]: { enabled: false } },
    };

    const changeSet = buildChangeSet([mutation]);
    const planned = changeSet.files[0].mutations[0];

    expect(Object.getOwnPropertySymbols(planned.before)).toEqual([token]);
    expect(Object.getOwnPropertySymbols(planned.after)).toEqual([token]);
    expect((planned.before as Record<symbol, { enabled: boolean }>)[token]).toEqual({ enabled: true });
    expect((planned.after as Record<symbol, { enabled: boolean }>)[token]).toEqual({ enabled: false });
  });

  it("preserves distinct non-cloneable map keys without collapsing them", () => {
    const first = function firstKey() {};
    const second = function secondKey() {};

    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: new Map([
          [first, "first"],
          [second, "second"],
        ]),
        after: new Map([
          [first, "after-first"],
          [second, "after-second"],
        ]),
      },
    ]);

    const planned = changeSet.files[0].mutations[0];

    expect(planned.before).toEqual({
      __snapshotKind: "Map",
      entries: [
        {
          key: {
            __snapshotKind: "Function",
            id: expect.any(Number),
            name: "firstKey",
          },
          value: "first",
        },
        {
          key: {
            __snapshotKind: "Function",
            id: expect.any(Number),
            name: "secondKey",
          },
          value: "second",
        },
      ],
    });
    expect(planned.after).toEqual({
      __snapshotKind: "Map",
      entries: [
        {
          key: {
            __snapshotKind: "Function",
            id: expect.any(Number),
            name: "firstKey",
          },
          value: "after-first",
        },
        {
          key: {
            __snapshotKind: "Function",
            id: expect.any(Number),
            name: "secondKey",
          },
          value: "after-second",
        },
      ],
    });
  });

  it("preserves expandos on arrays and dates instead of losing them to structuredClone", () => {
    const tag = Symbol("tag");
    const array = [1, 2] as number[] & { note?: string; [tag]?: string };
    array.note = "array-note";
    array[tag] = "array-symbol";

    const date = new Date("2020-01-02T03:04:05.000Z") as Date & { note?: string; [tag]?: string };
    date.note = "date-note";
    date[tag] = "date-symbol";

    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: array,
        after: date,
      },
    ]);

    const planned = changeSet.files[0].mutations[0];

    expect(planned.before).toEqual({
      __snapshotKind: "Array",
      items: [1, 2],
      properties: [
        { key: "note", value: "array-note" },
        {
          key: {
            __snapshotKind: "Symbol",
            description: "tag",
            id: expect.any(Number),
          },
          value: "array-symbol",
        },
      ],
    });
    expect(planned.after).toEqual({
      __snapshotKind: "Date",
      iso: "2020-01-02T03:04:05.000Z",
      properties: [
        { key: "note", value: "date-note" },
        {
          key: {
            __snapshotKind: "Symbol",
            description: "tag",
            id: expect.any(Number),
          },
          value: "date-symbol",
        },
      ],
    });
  });

  it("preserves function own properties in the tagged snapshot", () => {
    const tag = Symbol("tag");
    function handler() {}
    handler.label = "handler-label";
    handler[tag] = "handler-symbol";

    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: handler,
        after: handler,
      },
    ]);

    const planned = changeSet.files[0].mutations[0];

    expect(planned.before).toEqual({
      __snapshotKind: "Function",
      id: expect.any(Number),
      name: "handler",
      properties: [
        { key: "label", value: "handler-label" },
        {
          key: {
            __snapshotKind: "Symbol",
            description: "tag",
            id: expect.any(Number),
          },
          value: "handler-symbol",
        },
      ],
    });
  });

  it("preserves self-referential function payloads without recursing forever", () => {
    const tag = Symbol("tag");
    function handler() {}
    handler.self = handler;
    handler.label = "handler-label";
    handler[tag] = "handler-symbol";

    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: handler,
        after: handler,
      },
    ]);

    const planned = changeSet.files[0].mutations[0];
    const functionSnapshot = planned.before as {
      __snapshotKind: "Function";
      id: number;
      name: string;
      properties: Array<{ key: string | { __snapshotKind: "Symbol"; description: string | null; id: number }; value: unknown }>;
    };
    const selfProperty = functionSnapshot.properties.find((entry) => entry.key === "self");

    expect(functionSnapshot.name).toBe("handler");
    expect(functionSnapshot.properties).toEqual(
      expect.arrayContaining([
        { key: "label", value: "handler-label" },
        {
          key: {
            __snapshotKind: "Symbol",
            description: "tag",
            id: expect.any(Number),
          },
          value: "handler-symbol",
        },
      ]),
    );
    expect(selfProperty).toBeDefined();
    expect(selfProperty?.value).toBe(functionSnapshot);
  });

  it("keeps tagged ids unique across multiple mutations in one change set", () => {
    function firstHandler() {}
    function secondHandler() {}

    const changeSet = buildChangeSet([
      {
        filePath: "/tmp/a.json",
        keyPath: "first",
        before: firstHandler,
        after: firstHandler,
      },
      {
        filePath: "/tmp/b.json",
        keyPath: "second",
        before: secondHandler,
        after: secondHandler,
      },
    ]);

    const first = changeSet.files[0].mutations[0].before as { id: number; properties?: unknown[] };
    const second = changeSet.files[1].mutations[0].before as { id: number; properties?: unknown[] };

    expect(first.id).toBeLessThan(second.id);
    expect(first.id).toBe(1);
    expect(second.id).toBe(2);
  });
});
