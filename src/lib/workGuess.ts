/**
 * For programs that do not report their status, output means work, but only after the user sent
 * something. Before that it is a start screen or the echo of what is being typed.
 */
const sent = new Map<string, boolean>();

const isPasteOrKey = (data: string) => data.startsWith("\x1b");

/** Follow what is written to a session, by the user or on their behalf. */
export function noteInput(sessionId: string, data: string): void {
  sent.set(sessionId, data.endsWith("\r") && !isPasteOrKey(data));
}

/** What went on before this window was open is not known, so its output counts as work. */
export function assumeSent(sessionId: string): void {
  if (!sent.has(sessionId)) sent.set(sessionId, true);
}

export const outputMeansWork = (sessionId: string): boolean => sent.get(sessionId) ?? false;
