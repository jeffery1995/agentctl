import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { planClaudePluginMutation } from "../../src/adapters/claude/plan-mutations.ts";
import { applyChangeSet, buildChangeSet, revertOperation } from "../../src/core/changeset.ts";

describe("applyChangeSet and revertOperation", () => {
  it("applies a native-backed plugin change and restores it through revert", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "agentctl-apply-"));
    const settingsPath = join(tempDir, "settings.json");

    try {
      await writeFile(
        settingsPath,
        `${JSON.stringify(
          {
            enabledPlugins: {
              "superpowers@claude-plugins-official": true,
            },
          },
          null,
          2,
        )}\n`,
        "utf8",
      );

      const changeSet = buildChangeSet([
        planClaudePluginMutation(
          settingsPath,
          "superpowers@claude-plugins-official",
          true,
          false,
        ),
      ]);

      const operation = await applyChangeSet(changeSet, { stateRoot: tempDir });
      expect(operation.status).toBe("applied");
      expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual({
        enabledPlugins: {
          "superpowers@claude-plugins-official": false,
        },
      });

      const reverted = await revertOperation(operation.operationId, { stateRoot: tempDir });
      expect(reverted.status).toBe("reverted");
      expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual({
        enabledPlugins: {
          "superpowers@claude-plugins-official": true,
        },
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
