import { describe, expect, it } from "vitest";
import { definitionFor, groupMatches, isMember, nameRange } from "../symbols";
import type { SymbolMatch } from "../tauri";

const at = (line: number, member = false) => ({ name: "pay", line, member });
const match = (kind: SymbolMatch["kind"], rel_path: string, line_number: number): SymbolMatch => ({
  kind,
  rel_path,
  line_number,
  line_text: "",
});

describe("names in code", () => {
  it.each([
    ["cart.pay(total)", 5, "pay"],
    ["cart.pay(total)", 8, "pay"],
    ["$store._id", 1, "$store"],
    ["const 합계 = 1", 7, "합계"],
    ["x = 42", 4, null],
    ["a  b", 2, null],
  ])("reads the name in %j at %i", (line, pos, name) => {
    const range = nameRange(line, pos);
    expect(range && line.slice(range.from, range.to)).toBe(name);
  });

  it.each([
    ["cart.", true],
    ["cart?.", true],
    ["Cart::", true],
    ["this.", false],
    ["self.", false],
    ["[...", false],
    ["return ", false],
  ])("after %j a name belongs to something else: %s", (before, member) => {
    expect(isMember(before)).toBe(member);
  });
});

describe("following a name", () => {
  const defined = match("definition", "pay.ts", 4);

  it("goes to the only definition", () => {
    expect(definitionFor(at(9), "app.ts", [defined, match("use", "app.ts", 9)])).toBe(defined);
  });

  it("prefers the file's own, unless the name belongs to something else", () => {
    const own = match("local", "app.ts", 2);
    expect(definitionFor(at(9), "app.ts", [own, defined])).toBe(own);
    expect(definitionFor(at(9, true), "app.ts", [own, defined])).toBeNull();
  });

  it("ignores variables inside the functions of other files", () => {
    const elsewhere = match("local", "other.ts", 7);
    expect(definitionFor(at(9), "app.ts", [defined, elsewhere])).toBe(defined);
    expect(definitionFor(at(9), "app.ts", [elsewhere])).toBeNull();
  });

  it("leaves the choice to the user when there are several, none, or it is already here", () => {
    expect(definitionFor(at(9), "app.ts", [defined, match("definition", "b.ts", 1)])).toBeNull();
    expect(definitionFor(at(9), "app.ts", [match("use", "app.ts", 9)])).toBeNull();
    expect(definitionFor(at(4), "pay.ts", [defined])).toBeNull();
  });

  it("lists definitions apart from uses", () => {
    const own = match("local", "app.ts", 2);
    const elsewhere = match("local", "other.ts", 7);
    const use = match("use", "app.ts", 9);
    const from = { path: "app.ts", view: "edit" as const, line: 9 };
    expect(groupMatches({ name: "pay", from, more: false, matches: [defined, own, elsewhere, use] })).toEqual({
      definitions: [defined, own],
      uses: [elsewhere, use],
    });
  });
});
