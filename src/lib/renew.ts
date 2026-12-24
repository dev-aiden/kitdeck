import { resumeArgs, type TerminalSession } from "./sessions";
import { readReplies } from "./tauri";
import { replyCli, terminalText } from "./terminalText";

const UUID_AT_END = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Arguments that open exactly this conversation again, or null when its name is not usable. */
export function conversationArgs(command: string | undefined, conversation: string): string[] | null {
  // Codex names its files `rollout-<time>-<id>`, omp `<time>_<id>`.
  const id = UUID_AT_END.exec(conversation)?.[0];
  if (!id) return null;
  switch (command) {
    case "claude":
    case "omp":
      return ["--resume", id];
    case "codex":
      return ["resume", id];
    case "copilot":
      return [`--resume=${id}`];
    default:
      return null;
  }
}

/** The conversation each agent shows now. One that can't be told for sure is left out. */
export async function shownConversations(sessions: TerminalSession[]): Promise<Map<string, string>> {
  const found = await Promise.all(
    sessions.map(async (s) => {
      const cli = replyCli(s.command);
      const replies = cli && (await readReplies(cli, s.cwd, terminalText(s.id), null, false).catch(() => null));
      return [s.id, replies ? replies.id : null] as const;
    })
  );
  const ids = found.map(([, id]) => id);
  return new Map(
    found.filter((f): f is readonly [string, string] => f[1] !== null && ids.filter((id) => id === f[1]).length === 1)
  );
}

/**
 * The same session, started again. Its id stays, and with it its history and unsent question.
 * Without a known conversation the CLI shows its own list instead of opening a wrong one.
 */
export function startedAgain(s: TerminalSession, conversation: string | undefined): TerminalSession {
  return {
    ...s,
    run: (s.run ?? 0) + 1,
    args: (conversation && conversationArgs(s.command, conversation)) || resumeArgs(s.command, true),
    initialInput: undefined,
    reattached: false,
    detectedUrl: undefined,
    status: "idle",
    statusMessage: s.worktreeBranch ?? null,
    statusKnown: false,
    blockedSince: undefined,
    unseenSince: undefined,
  };
}
