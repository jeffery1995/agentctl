import type { ConfigItem } from "../adapters/base.ts";
import type { ChangeSet, DesiredState } from "../core/types.ts";
import { renderPreview } from "../core/preview.js";

export function formatAgentChoice(agent: string): string {
  return agent;
}

export function formatKindChoice(kind: string): string {
  return kind;
}

export function formatItemChoice(item: ConfigItem): string {
  const stateLabel = item.enabled ? "enabled" : "disabled";
  const managementLabel = item.managementMode === "overlay" ? "tool-managed" : "native";
  return `${item.id} [${stateLabel}; ${managementLabel}]`;
}

export function summarizePendingChanges(
  items: ConfigItem[],
  selectedIds: readonly string[],
): string {
  const pending = items
    .filter((item) => selectedIds.includes(item.id))
    .map((item) => `${item.id}: ${item.enabled ? "disable" : "enable"}`);

  return pending.length === 0 ? "No pending changes" : pending.join("\n");
}

export function summarizePreview(
  changeSet: ChangeSet,
  desiredStateByItemId: ReadonlyMap<string, DesiredState>,
): string {
  const summaryLines = [...desiredStateByItemId.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([itemId, desiredState]) => `${desiredState}: ${itemId}`);

  if (changeSet.files.length === 0) {
    return summaryLines.join("\n");
  }

  return `${summaryLines.join("\n")}\n\n${renderPreview(changeSet)}`.trim();
}
