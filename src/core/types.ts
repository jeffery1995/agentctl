export type ConfigKind = "skill" | "plugin" | "prompt";

export type DesiredState = "enabled" | "disabled";

export interface PlannedMutation {
  filePath: string;
  keyPath: string;
  before: unknown;
  after: unknown;
}

export interface ChangeFile {
  filePath: string;
  mutations: PlannedMutation[];
}

export interface ChangeSet {
  files: ChangeFile[];
}
