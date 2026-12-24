import type { Terminal } from "@xterm/xterm";

/**
 * Tells programs that asked for it (mode 2031) when the window turns dark or light. `asked` says
 * whether to expect that of a program whose request is not known, because Reynr was opened after it.
 */
export function attachColorNotice(term: Terminal, asked: () => boolean) {
  let wanted: boolean | null = null;
  const listen = (final: "h" | "l") =>
    term.parser.registerCsiHandler({ prefix: "?", final }, (params) => {
      if (params.includes(2031)) wanted = final === "h";
      // xterm.js still handles the other modes.
      return false;
    });
  const handlers = [listen("h"), listen("l")];
  return {
    changed: (dark: boolean) => {
      if (wanted ?? asked()) term.input(`\x1b[?997;${dark ? 1 : 2}n`, false);
    },
    dispose: () => handlers.forEach((h) => h.dispose()),
  };
}
