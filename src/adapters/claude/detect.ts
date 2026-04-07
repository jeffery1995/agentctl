import { access } from "node:fs/promises";
import { join } from "node:path";

import type { AdapterContext, AgentInstallation } from "../base.ts";

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function detectClaude(context: AdapterContext): Promise<AgentInstallation> {
  const rootPath = join(context.homeDir, ".claude");
  const detected =
    (await pathExists(join(rootPath, "settings.json"))) ||
    (await pathExists(join(rootPath, "settings.local.json")));

  return {
    agent: "claude",
    detected,
    homeDir: context.homeDir,
    rootPath,
  };
}
