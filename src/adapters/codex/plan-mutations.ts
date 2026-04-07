import type { PlannedMutation } from "../../core/types.ts";

export function planCodexPluginMutation(
  pluginId: string,
  before: boolean,
  after: boolean,
): PlannedMutation {
  return {
    filePath: "~/.codex/config.toml",
    keyPath: `[plugins."${pluginId}"].enabled`,
    before,
    after,
    instruction: {
      driver: "toml-plugin-toggle",
      pluginId,
    },
  };
}
