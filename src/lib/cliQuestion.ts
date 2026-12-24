import type { ReplyCli } from "./terminalText";

/** A yes-or-no question a CLI asks before it runs or changes something, in its own words. */
export interface CliQuestion {
  ask: string;
  /** What it wants to do, with every remark the CLI makes about it. */
  subject: string;
  options: string[];
  /** The option Enter would choose now. */
  current: number;
}

/** How each CLI begins the questions that are read here. Any other question is left to the terminal. */
const ASKS: Record<ReplyCli, RegExp> = {
  claude: /^Do you want to .+\?$/,
  codex: /^Would you like to .+\?$/,
  copilot: /^Do you want to .+\?$/,
  omp: /^╭─ (Allow tool: \S+) ─+╮$/,
};
const FOOTERS: Record<ReplyCli, RegExp> = {
  claude: /\besc to cancel\b/i,
  codex: /^Press enter to confirm or esc to cancel$/i,
  copilot: /\benter to select · esc to cancel\b/i,
  omp: /⏎ select .*⎋ deny/,
};
const RULE = /^[─╌━╭╮╰╯├┤│┃\s]+$/;
const MARKED = /^[❯›]\s+/;

/** Without the frames that are drawn around it. */
function bare(line: string): string {
  let text = line.trimEnd();
  for (let i = 0; i < 2; i++) text = text.replace(/^\s?[│┃] ?/, "").replace(/\s*[│┃]$/, "");
  return text;
}

const lastIndex = (lines: string[], from: number, test: (line: string) => boolean) => {
  for (let i = from; i >= 0; i--) if (test(lines[i])) return i;
  return -1;
};

/**
 * The question at the end of the screen, or null when it is not exactly of a known shape: some
 * choices take text or allow several, and a cut-off command must not be approved unseen.
 */
export function readQuestion(screen: string, cli: ReplyCli): CliQuestion | null {
  const lines = screen.split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const text = lines.map((l) => bare(l).trim());
  const footer = lastIndex(text, text.length - 1, (l) => FOOTERS[cli].test(l));
  // omp keeps its input box below the question.
  if (footer < 0 || text.slice(footer + 1).filter((l) => !RULE.test(l)).length > (cli === "omp" ? 3 : 0)) return null;

  const asks = cli === "omp" ? lines.map((l) => l.trim()) : text;
  const askAt = lastIndex(asks, footer, (l) => ASKS[cli].test(l));
  const markAt = lastIndex(text, footer, (l) => MARKED.test(l));
  if (askAt < 0 || markAt < askAt) return null;

  const options: string[] = [];
  let current = -1;
  let first = -1;
  if (cli === "omp") {
    for (let i = markAt; i > askAt && !text[i].startsWith("Command:"); i--) first = i;
    for (let i = first; i < footer; i++) {
      if (!text[i] || RULE.test(text[i])) continue;
      if (MARKED.test(text[i])) current = options.length;
      options.push(text[i].replace(MARKED, ""));
    }
    // Not lines of a long command.
    if (options[0] !== "Approve") return null;
  } else {
    // A command may hold lines that look like a question or choices; the real ones come last.
    if (cli === "codex" && text.filter((l) => ASKS.codex.test(l)).length > 1) return null;
    const start = lastIndex(text, footer, (l) => /^([❯›]\s+)?1\. /.test(l));
    if (start < askAt) return null;
    for (let i = start; i < footer; i++) {
      const found = /^([❯›]\s+)?(\d+)\. (.+)$/.exec(text[i]);
      if (found && Number(found[2]) === options.length + 1) {
        if (first < 0) first = i;
        if (found[1]) current = options.length;
        options.push(found[3]);
      } else if (first >= 0 && text[i]) {
        // The rest of a long option.
        options[options.length - 1] += ` ${text[i]}`;
      }
    }
  }
  if (options.length < 2 || current < 0) return null;

  let subject: string[];
  if (cli === "codex" || cli === "omp") {
    subject = lines.slice(askAt + 1, first);
  } else {
    // Everything from the line drawn above the question.
    const top = lastIndex(lines, askAt, (l) => (cli === "claude" ? /^─{20,}$/ : /^╭─{20,}╮$/).test(l.trim()));
    if (top < 0) return null;
    subject = lines.slice(top + 1, askAt);
  }
  const shown = subject
    .map(bare)
    .map((l) => (RULE.test(l) ? "" : l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n");
  const indent = Math.min(...shown.filter(Boolean).map((l) => l.search(/\S/)));
  const what = shown.map((l) => l.slice(indent)).join("\n").trim();
  if (!what || (cli === "omp" && what.endsWith("…"))) return null;
  const ask = cli === "omp" ? ASKS.omp.exec(asks[askAt])![1] : text[askAt];
  return { ask, subject: what, options, current };
}

export function sameQuestion(a: CliQuestion | null, b: CliQuestion | null): boolean {
  return a !== null && b !== null && a.ask === b.ask && a.subject === b.subject && a.options.join("\n") === b.options.join("\n");
}

/**
 * Chooses an option the way the user would: moves to it, sees that the terminal marks it, then
 * presses Enter. Returns false, without Enter, if the terminal shows anything else on the way.
 */
export async function chooseOption(
  question: CliQuestion,
  index: number,
  terminal: { read: () => CliQuestion | null; press: (key: "up" | "down" | "enter") => Promise<void> },
  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
): Promise<boolean> {
  let now = terminal.read();
  if (!sameQuestion(question, now)) return false;
  while (now!.current !== index) {
    const next: number = now!.current + (index > now!.current ? 1 : -1);
    await terminal.press(index > now!.current ? "down" : "up");
    for (let i = 0; i < 40 && now?.current !== next; i++) {
      await wait(50);
      now = terminal.read();
      // A screen that is half drawn is read again.
      if (now && !sameQuestion(question, now)) return false;
    }
    if (now?.current !== next) return false;
  }
  await terminal.press("enter");
  return true;
}
