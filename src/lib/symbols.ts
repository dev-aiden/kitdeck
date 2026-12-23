import type { Place } from "./fileTabs";
import type { SymbolMatch, SymbolSearch } from "./tauri";

/** A name the user pointed at in a file. */
export interface NameAt {
  name: string;
  line: number;
  /** Written after a dot, as in `cart.pay`: it belongs to something else. */
  member: boolean;
}

/** Everywhere a name appears, shown in the project search. */
export interface SymbolResults extends SymbolSearch {
  name: string;
  /** Where the user came from, to go back to. */
  from: Place;
}

const NAME_CHAR = /[\p{L}\p{N}_$]/u;

export function nameRange(line: string, at: number): { from: number; to: number } | null {
  let from = at;
  let to = at;
  while (from > 0 && NAME_CHAR.test(line[from - 1])) from--;
  while (to < line.length && NAME_CHAR.test(line[to])) to++;
  return to > from && !/\d/.test(line[from]) ? { from, to } : null;
}

export function isMember(before: string): boolean {
  return /(\.|->|::)\s*$/.test(before) && !/(\.\.\.|\b(this|self|super|Self)\s*(\?\.|\.|->|::))\s*$/.test(before);
}

/**
 * The one place a name can mean, or null when the user should choose: several places define it,
 * none does, or the user is already on the definition and wants to see its uses.
 */
export function definitionFor(at: NameAt, path: string, matches: SymbolMatch[]): SymbolMatch | null {
  const defined = matches.filter((m) => m.kind === "definition" || (m.kind === "local" && m.rel_path === path));
  if (defined.some((m) => m.rel_path === path && m.line_number === at.line)) return null;
  const here = defined.filter((m) => m.rel_path === path);
  const candidates = here.length > 0 && !at.member ? here : defined;
  return candidates.length === 1 ? candidates[0] : null;
}

/** Definitions the user could mean, then every other mention. */
export function groupMatches({ matches, from }: SymbolResults) {
  const isDefinition = (m: SymbolMatch) =>
    m.kind === "definition" || (m.kind === "local" && m.rel_path === from.path);
  return {
    definitions: matches.filter(isDefinition),
    uses: matches.filter((m) => !isDefinition(m)),
  };
}
