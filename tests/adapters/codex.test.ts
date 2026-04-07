import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { detectCodex } from "../../src/adapters/codex/detect.ts";
import { listCodexItems } from "../../src/adapters/codex/list-items.ts";
import { planCodexPluginMutation } from "../../src/adapters/codex/plan-mutations.ts";

const fixtureHome = join(import.meta.dirname, "..", "fixtures", "codex");

describe("detectCodex", () => {
  it("detects a Codex installation from ~/.codex/config.toml", async () => {
    const installation = await detectCodex({ homeDir: fixtureHome });

    expect(installation.detected).toBe(true);
    expect(installation.agent).toBe("codex");
    expect(installation.rootPath).toBe(join(fixtureHome, ".codex"));
  });
});

describe("listCodexItems", () => {
  it("lists Codex plugins from config.toml plugin tables", async () => {
    const items = await listCodexItems("plugin", { homeDir: fixtureHome });

    expect(items).toEqual([
      {
        id: "canva@openai-curated",
        kind: "plugin",
        enabled: false,
        managementMode: "native",
        sourcePaths: [join(fixtureHome, ".codex", "config.toml")],
      },
      {
        id: "github@openai-curated",
        kind: "plugin",
        enabled: true,
        managementMode: "native",
        sourcePaths: [join(fixtureHome, ".codex", "config.toml")],
      },
      {
        id: "gmail@openai-curated",
        kind: "plugin",
        enabled: true,
        managementMode: "native",
        sourcePaths: [join(fixtureHome, ".codex", "config.toml")],
      },
    ]);
  });

  it("returns an empty list for prompt overlays when no registry entries exist", async () => {
    await expect(listCodexItems("prompt", { homeDir: fixtureHome })).resolves.toEqual([]);
  });
});

describe("planCodexPluginMutation", () => {
  it("creates a planned mutation against a plugin table enabled field", () => {
    expect(
      planCodexPluginMutation("/tmp/config.toml", "github@openai-curated", true, false),
    ).toEqual({
      filePath: "/tmp/config.toml",
      keyPath: '[plugins."github@openai-curated"].enabled',
      before: true,
      after: false,
      instruction: {
        driver: "toml-plugin-toggle",
        pluginId: "github@openai-curated",
      },
    });
  });
});
