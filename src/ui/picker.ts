import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";

import type { AgentId, AgentInstallation, ConfigItem } from "../adapters/base.ts";
import { detectClaude } from "../adapters/claude/detect.js";
import { listClaudeItems } from "../adapters/claude/list-items.js";
import { planClaudePluginMutation } from "../adapters/claude/plan-mutations.js";
import { detectCodex } from "../adapters/codex/detect.js";
import { listCodexItems } from "../adapters/codex/list-items.js";
import { planCodexPluginMutation } from "../adapters/codex/plan-mutations.js";
import { applyChangeSet, buildChangeSet, revertOperation } from "../core/changeset.js";
import type { ChangeSet, ConfigKind, DesiredState, PlannedMutation } from "../core/types.ts";
import { setOverlayState } from "../overlay/registry.js";
import { summarizePendingChanges, summarizePreview } from "./render.js";

type PickerAgentContext = {
  homeDir: string;
  stateRoot?: string;
};

export interface PickerContext extends PickerAgentContext {
  now?: () => string;
}

export interface PickerSession {
  chooseMany(options: { choices: string[]; message: string }): Promise<string[]>;
  chooseOne(options: { choices: string[]; message: string }): Promise<string>;
  confirm(options: { message: string }): Promise<boolean>;
  close?(): void;
  print(message: string): Promise<void> | void;
}

export interface PickerResult {
  action: "apply" | "exit" | "revert";
  message?: string;
  preview?: string;
  selectedAgent?: AgentId;
  selectedItemIds?: string[];
  selectedKind?: ConfigKind;
}

type AgentRuntime = {
  detect(context: PickerAgentContext): Promise<AgentInstallation>;
  listItems(kind: ConfigKind, context: PickerAgentContext): Promise<ConfigItem[]>;
};

const AGENTS: Record<AgentId, AgentRuntime> = {
  claude: {
    detect: detectClaude,
    listItems: listClaudeItems,
  },
  codex: {
    detect: detectCodex,
    listItems: listCodexItems,
  },
};

const KINDS: ConfigKind[] = ["plugin", "skill", "prompt"];

function defaultHomeDir(): string {
  return process.env.AGENTCTL_HOME ?? homedir();
}

async function detectSupportedAgents(context: PickerAgentContext): Promise<AgentId[]> {
  const detected: AgentId[] = [];
  for (const agent of Object.keys(AGENTS) as AgentId[]) {
    const installation = await AGENTS[agent].detect(context);
    if (installation.detected) {
      detected.push(agent);
    }
  }
  return detected;
}

function buildPlannedMutations(
  agent: AgentId,
  kind: ConfigKind,
  items: ConfigItem[],
  selectedIds: readonly string[],
): PlannedMutation[] {
  if (kind !== "plugin") {
    return [];
  }

  const selected = items.filter((item) => selectedIds.includes(item.id));
  if (agent === "claude") {
    return selected.map((item) =>
      planClaudePluginMutation(
        item.sourcePaths.at(-1) ?? item.sourcePaths[0],
        item.id,
        item.enabled,
        !item.enabled,
      ),
    );
  }

  return selected.map((item) =>
    planCodexPluginMutation(
      item.sourcePaths.at(-1) ?? item.sourcePaths[0],
      item.id,
      item.enabled,
      !item.enabled,
    ),
  );
}

function buildDesiredStateMap(items: ConfigItem[], selectedIds: readonly string[]): Map<string, DesiredState> {
  const desiredState = new Map<string, DesiredState>();
  for (const item of items) {
    if (!selectedIds.includes(item.id)) {
      continue;
    }

    desiredState.set(item.id, item.enabled ? "disabled" : "enabled");
  }
  return desiredState;
}

async function tryRevert(session: PickerSession, context: PickerContext): Promise<PickerResult | undefined> {
  const wantsRevert = await session.confirm({ message: "Revert the most recent operation first?" });
  if (!wantsRevert) {
    return undefined;
  }

  const { readdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const stateRoot = context.stateRoot ?? join(defaultHomeDir(), ".local", "state", "agentctl");
  try {
    const entries = (await readdir(join(stateRoot, "operations")))
      .filter((entry) => entry.endsWith(".json"))
      .sort()
      .reverse();
    const latest = entries[0];
    if (!latest) {
      await session.print("No operations available to revert.");
      return { action: "exit", message: "No operations available to revert." };
    }

    const operationId = latest.replace(/\.json$/u, "");
    await revertOperation(operationId, context);
    await session.print(`Reverted ${operationId}`);
    return { action: "revert", message: `Reverted ${operationId}` };
  } catch {
    await session.print("No operations available to revert.");
    return { action: "exit", message: "No operations available to revert." };
  }
}

export async function runPicker(
  session: PickerSession,
  context: PickerContext = { homeDir: defaultHomeDir() },
): Promise<PickerResult> {
  const agentContext: PickerAgentContext = {
    homeDir: context.homeDir,
    stateRoot: context.stateRoot,
  };

  const detectedAgents = await detectSupportedAgents(agentContext);
  if (detectedAgents.length === 0) {
    return {
      action: "exit",
      message: "No supported local agents found",
    };
  }

  const revertResult = await tryRevert(session, context);
  if (revertResult) {
    return revertResult;
  }

  const selectedAgent = (await session.chooseOne({
    message: "Choose a local agent",
    choices: detectedAgents,
  })) as AgentId;
  const selectedKind = (await session.chooseOne({
    message: "Choose a config kind",
    choices: KINDS,
  })) as ConfigKind;

  const items = await AGENTS[selectedAgent].listItems(selectedKind, agentContext);
  if (items.length === 0) {
    const message = `No ${selectedKind} items found for ${selectedAgent}`;
    await session.print(message);
    return {
      action: "exit",
      message,
      selectedAgent,
      selectedKind,
    };
  }

  const selectedItemIds = await session.chooseMany({
    message: "Search and toggle items",
    choices: items.map((item) => item.id),
  });

  if (selectedItemIds.length === 0) {
    return {
      action: "exit",
      message: "No items selected",
      selectedAgent,
      selectedKind,
    };
  }

  await session.print(summarizePendingChanges(items, selectedItemIds));

  const plannedMutations = buildPlannedMutations(selectedAgent, selectedKind, items, selectedItemIds);
  const desiredStateByItemId = buildDesiredStateMap(items, selectedItemIds);
  const changeSet: ChangeSet = buildChangeSet(plannedMutations);
  const preview = summarizePreview(changeSet, desiredStateByItemId);
  await session.print(preview);

  const shouldApply = await session.confirm({ message: "Apply these changes?" });
  if (!shouldApply) {
    return {
      action: "exit",
      message: "Canceled before apply",
      preview,
      selectedAgent,
      selectedItemIds,
      selectedKind,
    };
  }

  if (selectedKind === "plugin") {
    await applyChangeSet(changeSet, context);
  } else {
    for (const [itemId, desiredState] of desiredStateByItemId.entries()) {
      await setOverlayState(
        {
          agent: selectedAgent,
          kind: selectedKind,
          itemId,
          desiredState,
        },
        { stateRoot: context.stateRoot },
      );
    }
  }

  return {
    action: "apply",
    preview,
    selectedAgent,
    selectedItemIds,
    selectedKind,
  };
}

export function createTerminalSession(): PickerSession {
  const readline = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  async function chooseOne(options: { choices: string[]; message: string }): Promise<string> {
    const lines = [
      options.message,
      ...options.choices.map((choice, index) => `${index + 1}. ${choice}`),
      "> ",
    ];
    const answer = await readline.question(lines.join("\n"));
    const index = Number.parseInt(answer.trim(), 10) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= options.choices.length) {
      throw new Error(`invalid selection for "${options.message}"`);
    }
    return options.choices[index];
  }

  async function chooseMany(options: { choices: string[]; message: string }): Promise<string[]> {
    const lines = [
      options.message,
      ...options.choices.map((choice, index) => `${index + 1}. ${choice}`),
      "Use comma-separated numbers.",
      "> ",
    ];
    const answer = await readline.question(lines.join("\n"));
    const indexes = [...new Set(answer.split(",").map((value) => Number.parseInt(value.trim(), 10) - 1))].filter(
      (value) => Number.isInteger(value) && value >= 0 && value < options.choices.length,
    );
    return indexes.map((index) => options.choices[index]);
  }

  async function confirm(options: { message: string }): Promise<boolean> {
    const answer = await readline.question(`${options.message} [y/N] `);
    return /^y(es)?$/iu.test(answer.trim());
  }

  return {
    chooseMany,
    chooseOne,
    confirm,
    close() {
      readline.close();
    },
    async print(message: string) {
      await new Promise<void>((resolve) => {
        process.stdout.write(`${message}\n`, () => resolve());
      });
    },
  };
}
