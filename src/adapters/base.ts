import type { ConfigKind, DesiredState } from "../core/types.ts";

export type AgentId = "claude" | "codex";

export interface AdapterContext {
  homeDir: string;
  stateRoot?: string;
}

export interface AgentInstallation {
  agent: AgentId;
  detected: boolean;
  homeDir: string;
  rootPath: string;
}

export interface ConfigItem {
  id: string;
  kind: ConfigKind;
  enabled: boolean;
  managedState?: DesiredState;
  managementMode?: "native" | "overlay";
  sourcePaths: string[];
}

export interface AgentAdapter {
  detect(context: AdapterContext): Promise<AgentInstallation>;
  listItems(kind: ConfigKind, context: AdapterContext): Promise<ConfigItem[]>;
}
