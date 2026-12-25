import { useSyncExternalStore } from "react";
import { writeSession } from "./tauri";
import { listIsOpen, screenLines, terminalText, type ReplyCli } from "./terminalText";

/** What became of a command that gets no answer, such as /model. Kept until the app is closed. */
export interface CommandNote {
  command: string;
  /** The last turn when it was sent (`ReplyTurn.at`). */
  after: string | null;
  /** Its list waits in the terminal for the user to choose. */
  open: boolean;
  /** What the CLI wrote about it, in its own words. Null when it wrote nothing that can be read. */
  result: string | null;
}

const NONE: CommandNote[] = [];
const notes = new Map<string, CommandNote[]>();
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};
const put = (sessionId: string, note: CommandNote, next: CommandNote | null) => {
  const others = (notes.get(sessionId) ?? NONE).filter((n) => n !== note);
  notes.set(sessionId, next ? [...others, next] : others);
  listeners.forEach((notify) => notify());
};
export const useCommandNotes = (sessionId: string): CommandNote[] =>
  useSyncExternalStore(subscribe, () => notes.get(sessionId) ?? NONE);

const LONGEST = 3;
/**
 * The result of a command on the screen. Claude Code writes it below the command, Codex as a line of
 * its own that was not there before. The other two write nothing.
 */
export function resultOf(lines: string[], before: string[], cli: ReplyCli, command: string): string | null {
  if (cli === "codex") {
    const count = (all: string[], line: string) => all.filter((l) => l === line).length;
    const line = lines.filter((l) => /^• \S/.test(l) && count(lines, l) > count(before, l)).pop();
    return line?.slice(2).trim() ?? null;
  }
  if (cli !== "claude") return null;
  const at = lines.map((l) => l.startsWith("❯") && l.slice(1).trim() === command).lastIndexOf(true);
  const first = /^\s*⎿\s+(\S.*)$/.exec(at < 0 ? "" : (lines[at + 1] ?? ""))?.[1];
  if (!first || first === "(no content)") return null;
  const rest: string[] = [];
  for (const line of lines.slice(at + 2)) {
    if (!/^\s{4,}\S/.test(line)) break;
    rest.push(line.trim());
  }
  // More than a wrapped line is a page of its own, such as that of /context.
  return rest.length >= LONGEST ? null : [first, ...rest].join(" ");
}

const OPENS_MS = 3000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Follows a command in the terminal, also while the chat is not shown. `before` is the screen before it. */
export async function watchCommand(sessionId: string, cli: ReplyCli, command: string, after: string | null, before: string[]) {
  const isOpen = () => listIsOpen(terminalText(sessionId));
  let opened = false;
  for (const end = Date.now() + OPENS_MS; !opened && Date.now() < end; ) {
    await wait(150);
    opened = isOpen();
  }
  const note: CommandNote = { command, after, open: opened, result: null };
  if (opened) {
    put(sessionId, note, note);
    // One list can follow another, such as how much to think after the model.
    for (let closed = 0; closed < 3; closed = isOpen() ? 0 : closed + 1) await wait(300);
  }
  const result = resultOf(screenLines(sessionId), before, cli, command);
  if (opened || result) put(sessionId, note, { ...note, open: false, result });
}

/** Leaves the list without choosing, as the CLI itself says at its end. */
export function closeList(sessionId: string): void {
  if (listIsOpen(terminalText(sessionId))) void writeSession(sessionId, "\x1b").catch(() => {});
}
