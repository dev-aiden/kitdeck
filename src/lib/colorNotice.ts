import type { Terminal } from "@xterm/xterm";

/** Tells programs that asked for it (mode 2031) when the window turns dark or light. */
export function attachColorNotice(term: Terminal) {
  let wanted = false;
  const listen = (final: "h" | "l") =>
    term.parser.registerCsiHandler({ prefix: "?", final }, (params) => {
      if (params.includes(2031)) wanted = final === "h";
      // xterm.js still handles the other modes.
      return false;
    });
  const handlers = [listen("h"), listen("l")];
  return {
    changed: (dark: boolean) => {
      if (wanted) term.input(`\x1b[?997;${dark ? 1 : 2}n`, false);
    },
    dispose: () => handlers.forEach((h) => h.dispose()),
  };
}
