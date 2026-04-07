import type { PlannedMutation } from "../../core/types.ts";

export function planClaudePluginMutation(
  filePath: string,
  pluginId: string,
  before: boolean,
  after: boolean,
): PlannedMutation {
  return {
    filePath,
    keyPath: `enabledPlugins["${pluginId}"]`,
    before,
    after,
    instruction: {
      driver: "json-plugin-toggle",
      pluginId,
    },
  };
}
