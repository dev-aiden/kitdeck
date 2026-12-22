import type { TerminalSession } from "./sessions";
import { saveJson } from "./storage";
import { replyCli } from "./terminalText";

/** A coding CLI the user added. Reynr only starts its command. */
export interface CustomCli {
  id: string;
  name: string;
  command: string;
}

const CUSTOM_CLIS_KEY = "reynr.customClis.v1";

export function loadCustomClis(): CustomCli[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_CLIS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is CustomCli =>
        typeof c?.id === "string" && typeof c?.name === "string" && typeof c?.command === "string" && c.command.trim() !== ""
    );
  } catch {
    return [];
  }
}

export function saveCustomClis(clis: CustomCli[]): void {
  saveJson(CUSTOM_CLIS_KEY, clis);
}

/** Whether nothing reliable is known about what the session is doing: a CLI that never reported it. */
export function isStatusUnknown(s: Pick<TerminalSession, "command" | "statusKnown">): boolean {
  return Boolean(s.command) && replyCli(s.command) === null && !s.statusKnown;
}
