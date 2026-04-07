import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ConfigKind } from "../../core/types.ts";
import {
  listOverlayRecords,
  overlayRecordToItem,
} from "../../overlay/registry.js";
import type { AdapterContext, ConfigItem } from "../base.ts";

type PluginEntry = {
  enabled?: boolean;
};

async function readConfig(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "";
    }

    throw error;
  }
}

function parsePluginEntries(contents: string): Map<string, PluginEntry> {
  const plugins = new Map<string, PluginEntry>();
  let currentPluginId: string | null = null;

  for (const rawLine of contents.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }

    const pluginMatch = line.match(/^\[plugins\."(.+)"\]$/u);
    if (pluginMatch) {
      currentPluginId = pluginMatch[1];
      plugins.set(currentPluginId, plugins.get(currentPluginId) ?? {});
      continue;
    }

    if (line.startsWith("[")) {
      currentPluginId = null;
      continue;
    }

    if (currentPluginId === null) {
      continue;
    }

    const enabledMatch = line.match(/^enabled\s*=\s*(true|false)$/u);
    if (enabledMatch) {
      plugins.set(currentPluginId, {
        enabled: enabledMatch[1] === "true",
      });
    }
  }

  return plugins;
}

export async function listCodexItems(
  kind: ConfigKind,
  context: AdapterContext,
): Promise<ConfigItem[]> {
  if (kind === "skill" || kind === "prompt") {
    const overlays = await listOverlayRecords("codex", kind, { stateRoot: context.stateRoot });
    return overlays
      .sort((left, right) => left.itemId.localeCompare(right.itemId))
      .map((overlay) => overlayRecordToItem(overlay, { stateRoot: context.stateRoot }));
  }

  if (kind !== "plugin") {
    return [];
  }

  const configPath = join(context.homeDir, ".codex", "config.toml");
  const contents = await readConfig(configPath);
  const plugins = parsePluginEntries(contents);

  return [...plugins.entries()]
    .filter(([, plugin]) => typeof plugin.enabled === "boolean")
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([id, plugin]) => ({
      id,
      kind,
      enabled: plugin.enabled ?? false,
      managementMode: "native",
      sourcePaths: [configPath],
    }));
}
