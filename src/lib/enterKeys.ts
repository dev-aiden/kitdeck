import type { Terminal } from "@xterm/xterm";

/** What a terminal sends for Enter with Shift or Ctrl once the program has asked for it. */
export function enterSequence(ev: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey">): string | null {
  if (ev.key !== "Enter" || ev.altKey || ev.metaKey || !(ev.shiftKey || ev.ctrlKey)) return null;
  return `\x1b[13;${1 + (ev.shiftKey ? 1 : 0) + (ev.ctrlKey ? 4 : 0)}u`;
}

/**
 * Terminals send the same for Enter, Shift+Enter and Ctrl+Enter, unless the program turns on the
 * kitty keyboard protocol, which xterm.js does not know. Claude Code asks whether it is there and
 * offers other keys if not (Ctrl+X Ctrl+S in place of Ctrl+Enter). Only Enter is told apart here;
 * programs keep reading the usual form of all other keys. `asked` says whether it was turned on by a
 * program that started before Reynr was opened.
 */
export function attachEnterKeys(term: Terminal, answers: () => boolean, asked: () => boolean) {
  let known: number | null = null;
  const depth = () => known ?? (asked() ? 1 : 0);
  const handlers = [
    term.parser.registerCsiHandler({ prefix: "?", final: "u" }, () => {
      if (answers()) term.input(`\x1b[?${depth() > 0 ? 1 : 0}u`, false);
      return true;
    }),
    term.parser.registerCsiHandler({ prefix: ">", final: "u" }, () => {
      known = depth() + 1;
      return true;
    }),
    term.parser.registerCsiHandler({ prefix: "<", final: "u" }, (params) => {
      known = Math.max(0, depth() - (Number(params[0]) || 1));
      return true;
    }),
  ];
  return {
    /** For xterm's key handler: true when the key has been sent. */
    send(ev: KeyboardEvent): boolean {
      const data = depth() > 0 && answers() ? enterSequence(ev) : null;
      if (!data) return false;
      ev.preventDefault();
      if (ev.type === "keydown") term.input(data);
      return true;
    },
    dispose: () => handlers.forEach((h) => h.dispose()),
  };
}
