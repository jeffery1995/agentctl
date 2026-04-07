import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import type { PickerSession } from "../../src/ui/picker.ts";
import { runPicker } from "../../src/ui/picker.ts";

class FakeSession implements PickerSession {
  readonly messages: string[] = [];

  constructor(
    private readonly answers: {
      chooseMany: string[][];
      chooseOne: string[];
      confirm: boolean[];
    },
  ) {}

  async chooseMany(): Promise<string[]> {
    return this.answers.chooseMany.shift() ?? [];
  }

  async chooseOne(): Promise<string> {
    const next = this.answers.chooseOne.shift();
    if (!next) {
      throw new Error("missing chooseOne answer");
    }
    return next;
  }

  async confirm(): Promise<boolean> {
    return this.answers.confirm.shift() ?? false;
  }

  async print(message: string): Promise<void> {
    this.messages.push(message);
  }
}

describe("runPicker", () => {
  it("routes the user through agent choice, kind choice, preview, and apply", async () => {
    const stateRoot = await mkdtemp(join(tmpdir(), "agentctl-picker-state-"));
    const homeDir = await mkdtemp(join(tmpdir(), "agentctl-picker-home-"));
    const session = new FakeSession({
      chooseOne: ["codex", "plugin"],
      chooseMany: [["github@openai-curated"]],
      confirm: [false, true],
    });

    try {
      await cp(join(import.meta.dirname, "..", "fixtures", "codex"), homeDir, { recursive: true });

      const result = await runPicker(session, {
        homeDir,
        stateRoot,
      });

      expect(result.action).toBe("apply");
      expect(result.selectedAgent).toBe("codex");
      expect(result.selectedKind).toBe("plugin");
      expect(result.selectedItemIds).toEqual(["github@openai-curated"]);
      expect(result.preview).toContain("disabled: github@openai-curated");

      const configPath = join(homeDir, ".codex", "config.toml");
      const config = await readFile(configPath, "utf8");
      expect(config).toContain('[plugins."github@openai-curated"]');
      expect(config).toContain("enabled = false");
    } finally {
      await rm(homeDir, { recursive: true, force: true });
      await rm(stateRoot, { recursive: true, force: true });
    }
  });
});
