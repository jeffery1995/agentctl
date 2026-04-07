import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ConfigKind } from "../../core/types.ts";
import {
  listOverlayRecords,
  overlayRecordToItem,
} from "../../overlay/registry.js";
import type { AdapterContext, ConfigItem } from "../base.ts";

type PluginState = {
  enabled: boolean;
  sourcePaths: Set<string>;
};

type ClaudeSettings = {
  enabledPlugins?: Record<string, boolean>;
};

async function readSettings(path: string): Promise<ClaudeSettings> {
  try {
    const contents = await readFile(path, "utf8");
    return JSON.parse(contents) as ClaudeSettings;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }

    throw error;
  }
}

export async function listClaudeItems(
  kind: ConfigKind,
  context: AdapterContext,
): Promise<ConfigItem[]> {
  if (kind === "skill" || kind === "prompt") {
    const overlays = await listOverlayRecords("claude", kind, { stateRoot: context.stateRoot });
    return overlays
      .sort((left, right) => left.itemId.localeCompare(right.itemId))
      .map((overlay) => overlayRecordToItem(overlay, { stateRoot: context.stateRoot }));
  }

  if (kind !== "plugin") {
    return [];
  }

  const rootPath = join(context.homeDir, ".claude");
  const settingsPaths = [join(rootPath, "settings.json"), join(rootPath, "settings.local.json")];
  const states = new Map<string, PluginState>();

  for (const settingsPath of settingsPaths) {
    const settings = await readSettings(settingsPath);
    for (const [pluginId, enabled] of Object.entries(settings.enabledPlugins ?? {})) {
      if (typeof enabled !== "boolean") {
        continue;
      }

      const existing = states.get(pluginId) ?? {
        enabled,
        sourcePaths: new Set<string>(),
      };
      existing.enabled = enabled;
      existing.sourcePaths.add(settingsPath);
      states.set(pluginId, existing);
    }
  }

  return [...states.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([id, state]) => ({
      id,
      kind,
      enabled: state.enabled,
      managementMode: "native",
      sourcePaths: [...state.sourcePaths].sort((left, right) => left.localeCompare(right)),
    }));
}
