import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { listClaudeItems } from "../../src/adapters/claude/list-items.ts";
import { listCodexItems } from "../../src/adapters/codex/list-items.ts";
import {
  getOverlayState,
  overlayRegistryPath,
  setOverlayState,
} from "../../src/overlay/registry.ts";

const claudeFixtureHome = join(import.meta.dirname, "..", "fixtures", "claude");
const codexFixtureHome = join(import.meta.dirname, "..", "fixtures", "codex");

describe("overlay registry", () => {
  it("stores disabled skills by agent and item id", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-overlay-"));

    try {
      await setOverlayState(
        {
          agent: "codex",
          kind: "skill",
          itemId: "superpowers",
          desiredState: "disabled",
        },
        { stateRoot: tempDir },
      );

      await expect(getOverlayState("codex", "skill", "superpowers", { stateRoot: tempDir })).resolves.toBe(
        "disabled",
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("surfaces Claude overlay-backed prompts through the adapter list path", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-overlay-"));

    try {
      await setOverlayState(
        {
          agent: "claude",
          kind: "prompt",
          itemId: "pm-refinement",
          desiredState: "disabled",
        },
        { stateRoot: tempDir },
      );

      await expect(
        listClaudeItems("prompt", { homeDir: claudeFixtureHome, stateRoot: tempDir }),
      ).resolves.toEqual([
        {
          id: "pm-refinement",
          kind: "prompt",
          enabled: false,
          managedState: "disabled",
          managementMode: "overlay",
          sourcePaths: [overlayRegistryPath(tempDir)],
        },
      ]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("surfaces Codex overlay-backed skills through the adapter list path", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-overlay-"));

    try {
      await setOverlayState(
        {
          agent: "codex",
          kind: "skill",
          itemId: "superpowers",
          desiredState: "disabled",
        },
        { stateRoot: tempDir },
      );

      await expect(
        listCodexItems("skill", { homeDir: codexFixtureHome, stateRoot: tempDir }),
      ).resolves.toEqual([
        {
          id: "superpowers",
          kind: "skill",
          enabled: false,
          managedState: "disabled",
          managementMode: "overlay",
          sourcePaths: [overlayRegistryPath(tempDir)],
        },
      ]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
