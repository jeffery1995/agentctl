import { homedir } from "node:os";
import { join } from "node:path";

export function resolveStateRoot(explicit?: string): string {
  if (explicit === undefined) {
    return join(homedir(), ".local", "state", "agentctl");
  }

  if (explicit.trim().length === 0) {
    throw new Error("state root must not be blank");
  }

  return explicit;
}
