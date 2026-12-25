import { boxText, type ReplyCli } from "./terminalText";

export interface SlashItem {
  /** Without the slash. */
  name: string;
  about: string;
  /** Claude Code cuts the start of a long name in a narrow terminal, so it cannot be filled in. */
  cut?: boolean;
}

export interface SlashMenu {
  items: SlashItem[];
  /** How many the CLI has below the ones it shows. Null when it does not say. */
  more: number | null;
}

/** omp leaves out the slash and puts a symbol first; the others write "/name  what it does". */
const ROW: Record<ReplyCli, RegExp> = {
  claude: /^\s{0,4}(?:❯\s*)?(?:\/|(?=…))(…?[\w:.-]+)(?: \([^)]*\))?\s*?(?:\s{2,}(.*))?$/,
  codex: /^\s{0,4}(?:›\s*)?\/([\w:.-]+)\s{2,}(.*)$/,
  copilot: /^\s{0,4}┃?\s*(?:❯\s*)?\/([\w:.-]+)(?:\s{2,}(.*))?$/,
  omp: /^\s{0,4}(?:❯\s+)?[^\s\w]\S*\s+([a-z][\w:.-]*)(?:\s{2,}(.*))?$/,
};
const MORE = /↓\s+(\d+) more/;
/** The end of a long description, under itself. */
const GOES_ON = /^\s{8,}\S/;

/**
 * The commands a CLI lists after a slash, as they are on its screen, or null when its box does not
 * hold `typed` or nothing is listed. Claude Code and omp list them below the box, the others above.
 */
export function readSlashMenu(lines: string[], cli: ReplyCli, typed: string): SlashMenu | null {
  const box = boxText(lines, cli);
  if (!box || !box.text.startsWith(typed)) return null;
  const items: SlashItem[] = [];
  let more: number | null = null;
  const below = cli === "claude" || cli === "omp";
  // Past the frame of the box.
  let y = below ? box.row + (cli === "claude" ? 2 : 1) : box.row - 2;
  if (!below) {
    const end = y;
    while (y >= 0 && (ROW[cli].test(lines[y]) || GOES_ON.test(lines[y]))) y -= 1;
    lines = lines.slice(y + 1, end + 1);
    y = 0;
  }
  for (; y < lines.length; y++) {
    const line = lines[y].replace(/\s*[│█]+\s*$/, "");
    const row = ROW[cli].exec(line);
    const last = items[items.length - 1];
    if (row) items.push({ name: row[1], about: (row[2] ?? "").trim(), ...(row[1].startsWith("…") && { cut: true }) });
    else if (last && GOES_ON.test(line)) last.about += ` ${line.trim()}`;
    // Above the list, the end of what the agent wrote.
    else if (!last && !below) continue;
    else {
      more = Number(MORE.exec(line)?.[1] ?? NaN);
      if (Number.isNaN(more)) more = null;
      break;
    }
  }
  return items.length > 0 ? { items, more } : null;
}

/** Adds what came into view below. Null when nothing new did. */
export function addBelow(known: SlashMenu, seen: SlashMenu): SlashMenu | null {
  const at = seen.items.findIndex((i) => i.name === known.items[known.items.length - 1].name);
  if (at < 0) return null;
  const names = new Set(known.items.map((i) => i.name));
  const added = seen.items.slice(at + 1).filter((i) => !names.has(i.name));
  return added.length > 0 ? { items: [...known.items, ...added], more: seen.more } : null;
}
