export type ConfigKind = "skill" | "plugin" | "prompt";

export type DesiredState = "enabled" | "disabled";

export type MutationInstruction =
  | {
      driver: "json-plugin-toggle";
      pluginId: string;
    }
  | {
      driver: "toml-plugin-toggle";
      pluginId: string;
    };

export interface PlannedMutation {
  filePath: string;
  keyPath: string;
  before: unknown;
  after: unknown;
  instruction?: MutationInstruction;
}

export interface ChangeFile {
  filePath: string;
  mutations: PlannedMutation[];
}

export interface ChangeSet {
  files: ChangeFile[];
}
