import type { Terminal } from "@xterm/xterm";

/** Lines from the end of the terminal, enough to recognise the conversation shown in it. */
const LINES = 400;

const terminals = new Map<string, Terminal>();

export function registerTerminal(sessionId: string, term: Terminal): () => void {
  terminals.set(sessionId, term);
  return () => {
    if (terminals.get(sessionId) === term) terminals.delete(sessionId);
  };
}

export function terminalText(sessionId: string): string {
  const buffer = terminals.get(sessionId)?.buffer.active;
  if (!buffer) return "";
  const lines: string[] = [];
  for (let y = Math.max(0, buffer.length - LINES); y < buffer.length; y++) {
    lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
  }
  return lines.join("\n");
}

export type ReplyCli = "claude" | "codex" | "copilot";

/** The CLI whose saved conversation can be shown, or null for a shell or another program. */
export function replyCli(command: string | undefined): ReplyCli | null {
  const program = command?.trim().split(/\s+/)[0].split(/[\\/]/).pop()?.replace(/\.(exe|cmd)$/i, "");
  return program === "claude" || program === "codex" || program === "copilot" ? program : null;
}
