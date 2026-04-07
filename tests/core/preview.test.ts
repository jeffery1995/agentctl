import { describe, expect, it } from "vitest";

import { buildChangeSet } from "../../src/core/changeset.ts";
import { renderPreview } from "../../src/core/preview.ts";

describe("renderPreview", () => {
  it("renders a readable preview summary", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: 'enabledPlugins["x"]',
        before: true,
        after: false,
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("affected files");
    expect(preview).toContain("/tmp/settings.json");
    expect(preview).toContain('enabledPlugins["x"]');
    expect(preview).toContain("true -> false");
  });

  it("escapes control characters so preview lines cannot be forged", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json\nINJECTED",
        keyPath: 'enabledPlugins["x"]\rEXTRA',
        before: "line 1\nline 2",
        after: "done\tok",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\nINJECTED");
    expect(preview).toContain("\\rEXTRA");
    expect(preview).toContain("line 1\\nline 2");
    expect(preview).toContain("done\\tok");
    expect(preview.split("\n")).toHaveLength(4);
  });

  it("escapes unicode line separators as literal text", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json\u2028INJECTED",
        keyPath: 'enabledPlugins["x"]\u2029EXTRA',
        before: "line 1\u2028line 2",
        after: "done\u2029ok",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\u2028INJECTED");
    expect(preview).toContain("\\u2029EXTRA");
    expect(preview).toContain("line 1\\u2028line 2");
    expect(preview).toContain("done\\u2029ok");
    expect(preview).not.toContain("\u2028");
    expect(preview).not.toContain("\u2029");
  });

  it("formats preserved structured snapshots instead of collapsing them", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "structured.values",
        before: new Map([
          ["beta", new Set([2, 1])],
          ["alpha", /foo/gi],
        ]),
        after: new Set([new Map([["x", 1]]), /bar/m]),
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("Map{");
    expect(preview).toContain('"alpha" => RegExp(/foo/gi)');
    expect(preview).toContain('"beta" => Set[1, 2]');
    expect(preview).toContain("Set[");
    expect(preview).toContain('Map{"x" => 1}');
    expect(preview).toContain("RegExp(/bar/m)");
    expect(preview).not.toContain("{}");
    expect(preview).not.toContain("[]");
  });

  it("escapes bidi override and isolation controls", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/\u202Esettings.json",
        keyPath: "\u2066enabledPlugins\u2069",
        before: "\u202Aleft\u202Bright\u202C",
        after: "\u2068inner\u2069",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\u202Esettings.json");
    expect(preview).toContain("\\u2066enabledPlugins\\u2069");
    expect(preview).toContain("\\u202Aleft\\u202Bright\\u202C");
    expect(preview).toContain("\\u2068inner\\u2069");
    expect(preview).not.toContain("\u202A");
    expect(preview).not.toContain("\u202B");
    expect(preview).not.toContain("\u202C");
    expect(preview).not.toContain("\u202D");
    expect(preview).not.toContain("\u202E");
    expect(preview).not.toContain("\u2066");
    expect(preview).not.toContain("\u2067");
    expect(preview).not.toContain("\u2068");
    expect(preview).not.toContain("\u2069");
  });

  it("renders invalid dates with a stable placeholder", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "metadata.updatedAt",
        before: new Date("invalid"),
        after: new Date("invalid"),
      },
    ]);

    expect(() => renderPreview(sampleChangeSet)).not.toThrow();

    const preview = renderPreview(sampleChangeSet);
    expect(preview).toContain("Invalid Date");
    expect(preview).not.toContain("NaN");
  });

  it("escapes C1 control characters such as U+0085", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json\u0085INJECTED",
        keyPath: "metadata.note",
        before: "alpha\u0085beta",
        after: "gamma\u009Fdelta",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\u0085INJECTED");
    expect(preview).toContain("alpha\\u0085beta");
    expect(preview).toContain("gamma\\u009Fdelta");
    expect(preview).not.toContain("\u0085");
    expect(preview).not.toContain("\u009F");
  });

  it("escapes left-to-right and right-to-left marks and Arabic letter mark", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/\u200Esettings\u200F.json",
        keyPath: "\u061Cmetadata.note",
        before: "alpha\u200Ebeta",
        after: "gamma\u200Fdelta\u061C",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\u200Esettings\\u200F.json");
    expect(preview).toContain("\\u061Cmetadata.note");
    expect(preview).toContain("alpha\\u200Ebeta");
    expect(preview).toContain("gamma\\u200Fdelta\\u061C");
    expect(preview).not.toContain("\u200E");
    expect(preview).not.toContain("\u200F");
    expect(preview).not.toContain("\u061C");
  });

  it("escapes zero-width format characters", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/zero\u200Bwidth.json",
        keyPath: "\u2060metadata.note",
        before: "alpha\u200Cbeta",
        after: "gamma\u200Ddelta",
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("\\u200Bwidth.json");
    expect(preview).toContain("\\u2060metadata.note");
    expect(preview).toContain("alpha\\u200Cbeta");
    expect(preview).toContain("gamma\\u200Ddelta");
    expect(preview).not.toContain("\u200B");
    expect(preview).not.toContain("\u200C");
    expect(preview).not.toContain("\u200D");
    expect(preview).not.toContain("\u2060");
  });

  it("renders symbol-keyed properties and bigint values distinctly", () => {
    const token = Symbol("token");
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "structured.values",
        before: { [token]: 42n },
        after: { [token]: 99n },
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("[Symbol(token)#");
    expect(preview).toContain("42n");
    expect(preview).toContain("99n");
    expect(preview).not.toContain("42 ->");
    expect(preview).not.toContain("99 ->");
  });

  it("renders tagged primitive snapshots for nested bigints", () => {
    const tag = Symbol("tag");
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "structured.values",
        before: { nested: 42n, [tag]: "marker" },
        after: { nested: 99n, [tag]: "marker" },
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("nested: 42n");
    expect(preview).toContain("nested: 99n");
    expect(preview).not.toContain("__snapshotKind");
    expect(preview).not.toContain('"value":"42n"');
    expect(preview).not.toContain('"value":"99n"');
  });

  it("treats forged snapshot tags as ordinary user data", () => {
    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "structured.values",
        before: { __snapshotKind: "Map" },
        after: { __snapshotKind: "Map" },
      },
    ]);

    expect(() => renderPreview(sampleChangeSet)).not.toThrow();

    const preview = renderPreview(sampleChangeSet);
    expect(preview).toContain('{__snapshotKind: "Map"}');
    expect(preview).not.toContain("Map{");
  });

  it("renders sparse array holes distinctly from explicit undefined values", () => {
    const sparse = [1, , undefined, 4] as Array<number | undefined> & { note?: string };
    sparse.note = "sparse";

    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "structured.values",
        before: sparse,
        after: sparse,
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("Array[1, <hole>, undefined, 4]");
    expect(preview).toContain('note: "sparse"');
    expect(preview).not.toContain("Array[1, undefined, undefined, 4]");
  });

  it("renders tagged fallback maps with distinct non-cloneable keys", () => {
    const first = function firstKey() {};
    const second = function secondKey() {};

    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: new Map([
          [first, "first"],
          [second, "second"],
        ]),
        after: new Set([first, second]),
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("Map{");
    expect(preview).toContain("Function(firstKey)#");
    expect(preview).toContain("Function(secondKey)#");
    expect(preview).toContain('=> "first"');
    expect(preview).toContain('=> "second"');
    expect(preview).toContain("Set[");
    expect(preview).toContain("Function(firstKey)#");
    expect(preview).toContain("Function(secondKey)#");
  });

  it("renders expando metadata on arrays and dates", () => {
    const tag = Symbol("tag");
    const array = [1, 2] as number[] & { note?: string; [tag]?: string };
    array.note = "array-note";
    array[tag] = "array-symbol";

    const date = new Date("2020-01-02T03:04:05.000Z") as Date & { note?: string; [tag]?: string };
    date.note = "date-note";
    date[tag] = "date-symbol";

    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: array,
        after: date,
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("Array[1, 2]");
    expect(preview).toContain("note: \"array-note\"");
    expect(preview).toContain("[Symbol(tag)#");
    expect(preview).toContain("Date(2020-01-02T03:04:05.000Z)");
    expect(preview).toContain("date-note");
    expect(preview).toContain("date-symbol");
  });

  it("renders function own properties in preview output", () => {
    const tag = Symbol("tag");
    function handler() {}
    handler.label = "handler-label";
    handler[tag] = "handler-symbol";

    const sampleChangeSet = buildChangeSet([
      {
        filePath: "/tmp/settings.json",
        keyPath: "featureFlags.experimental",
        before: handler,
        after: handler,
      },
    ]);

    const preview = renderPreview(sampleChangeSet);

    expect(preview).toContain("Function(handler)#");
    expect(preview).toContain("label: \"handler-label\"");
    expect(preview).toContain("[Symbol(tag)#");
    expect(preview).toContain("handler-symbol");
  });
});
