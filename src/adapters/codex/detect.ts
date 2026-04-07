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

export async function detectCodex(context: AdapterContext): Promise<AgentInstallation> {
  const rootPath = join(context.homeDir, ".codex");
  const detected = await pathExists(join(rootPath, "config.toml"));

  return {
    agent: "codex",
    detected,
    homeDir: context.homeDir,
    rootPath,
  };
}
