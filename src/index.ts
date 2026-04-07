import { homedir } from "node:os";

import { createTerminalSession, runPicker, type PickerSession } from "./ui/picker.js";

export interface RunCliOptions {
  homeDir?: string;
  session?: PickerSession;
  stateRoot?: string;
}

export async function runCli(options: RunCliOptions = {}) {
  const session = options.session ?? createTerminalSession();

  try {
    const result = await runPicker(session, {
      homeDir: options.homeDir ?? process.env.AGENTCTL_HOME ?? homedir(),
      stateRoot: options.stateRoot ?? process.env.AGENTCTL_STATE_ROOT,
    });

    if (result.action === "exit" && result.message) {
      return {
        exitCode: 1,
        message: result.message,
      };
    }

    return {
      exitCode: 0,
      message: result.message ?? "agentctl completed",
    };
  } finally {
    session.close?.();
  }
}
