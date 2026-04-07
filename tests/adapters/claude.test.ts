import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { detectClaude } from "../../src/adapters/claude/detect.ts";
import { listClaudeItems } from "../../src/adapters/claude/list-items.ts";
import { planClaudePluginMutation } from "../../src/adapters/claude/plan-mutations.ts";

const fixtureHome = join(import.meta.dirname, "..", "fixtures", "claude");

describe("detectClaude", () => {
  it("detects a Claude installation from ~/.claude/settings.json", async () => {
    const installation = await detectClaude({ homeDir: fixtureHome });

    expect(installation.detected).toBe(true);
    expect(installation.agent).toBe("claude");
    expect(installation.rootPath).toBe(join(fixtureHome, ".claude"));
  });
});

describe("listClaudeItems", () => {
  it("lists Claude plugins from enabledPlugins with local overrides applied", async () => {
    const items = await listClaudeItems("plugin", { homeDir: fixtureHome });

    expect(items).toEqual([
      {
        id: "code-review@claude-plugins-official",
        kind: "plugin",
        enabled: false,
        managementMode: "native",
        sourcePaths: [join(fixtureHome, ".claude", "settings.json")],
      },
      {
        id: "frontend-design@claude-plugins-official",
        kind: "plugin",
        enabled: true,
        managementMode: "native",
        sourcePaths: [join(fixtureHome, ".claude", "settings.local.json")],
      },
      {
        id: "superpowers@claude-plugins-official",
        kind: "plugin",
        enabled: false,
        managementMode: "native",
        sourcePaths: [
          join(fixtureHome, ".claude", "settings.json"),
          join(fixtureHome, ".claude", "settings.local.json"),
        ],
      },
    ]);
  });

  it("returns an empty list for skill overlays when no registry entries exist", async () => {
    await expect(listClaudeItems("skill", { homeDir: fixtureHome })).resolves.toEqual([]);
  });
});

describe("planClaudePluginMutation", () => {
  it("creates a planned mutation against the enabledPlugins map", () => {
    expect(
      planClaudePluginMutation(
        "/tmp/settings.json",
        "superpowers@claude-plugins-official",
        true,
        false,
      ),
    ).toEqual({
      filePath: "/tmp/settings.json",
      keyPath: 'enabledPlugins["superpowers@claude-plugins-official"]',
      before: true,
      after: false,
      instruction: {
        driver: "json-plugin-toggle",
        pluginId: "superpowers@claude-plugins-official",
      },
    });
  });
});
