import type { ReplyTurn } from "./tauri";

/** A message sent from the chat that the CLI has not written to its record yet. */
export interface SentMessage {
  text: string;
  /** The last turn when it was sent (`ReplyTurn.at`). */
  after: string | null;
  /** Sent while the agent worked: it is taken up at the next step. */
  waiting: boolean;
}

/** Kept while the chat is not on the screen, such as when the user looks at the terminal. */
const kept = new Map<string, SentMessage[]>();
export const sentTo = (sessionId: string): SentMessage[] => kept.get(sessionId) ?? [];
export function keepSent(sessionId: string, sent: SentMessage[]): void {
  if (sent.length > 0) kept.set(sessionId, sent);
  else kept.delete(sessionId);
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

export function stillPending(sent: SentMessage[], turns: Pick<ReplyTurn, "prompt" | "at">[]): SentMessage[] {
  const last = turns[turns.length - 1]?.at ?? null;
  return sent.filter((m) => {
    if (last === m.after) return true;
    // Any new turn is the one of a message that was sent to a free agent.
    if (!m.waiting) return false;
    const since = turns.slice(turns.findIndex((t) => t.at === m.after) + 1);
    return !since.some((t) => plain(t.prompt).includes(plain(m.text)));
  });
}
