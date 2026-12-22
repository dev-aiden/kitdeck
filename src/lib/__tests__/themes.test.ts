import { describe, expect, it } from "vitest";
import { oklch, PALETTE_IDS, paletteTokens, terminalTheme, toPaletteId } from "../themes";
import { replyCli } from "../terminalText";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("colour themes", () => {
  it("converts OKLCH", () => {
    expect(oklch(1, 0, 0)).toBe("#ffffff");
    expect(oklch(0, 0, 0)).toBe("#000000");
    expect(oklch(0.628, 0.2577, 29.23)).toMatch(/^#f[ef]0[0-9a-f]0[0-9a-f]$/);
  });

  it("falls back to mint for unknown names", () => {
    expect(toPaletteId("ocean")).toBe("ocean");
    expect(toPaletteId("toString")).toBe("mint");
    expect(toPaletteId(undefined)).toBe("mint");
  });

  for (const id of PALETTE_IDS.filter((p) => p !== "mint")) {
    for (const tone of ["dark", "light"] as const) {
      it(`${id} ${tone} is readable`, () => {
        const t = paletteTokens(id, tone);
        const c = (n: string) => t[`--color-${n}`];
        for (const surface of ["canvas", "zinc-900", "zinc-950"]) {
          for (const text of ["zinc-100", "zinc-200", "zinc-300", "zinc-400", "zinc-500", "blue-300", "blue-400"]) {
            expect(contrast(c(text), c(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
          }
        }
        expect(contrast("#ffffff", c("blue-600")), "button").toBeGreaterThanOrEqual(4.5);
        expect(contrast("#ffffff", c("blue-500")), "button hover").toBeGreaterThanOrEqual(4.5);
        const term = terminalTheme(id, tone);
        expect(contrast(term.foreground!, term.background!)).toBeGreaterThanOrEqual(7);
      });
    }
  }
});

describe("replyCli", () => {
  it("knows the CLIs whose answers can be shown", () => {
    expect(replyCli("claude --continue")).toBe("claude");
    expect(replyCli("/opt/bin/codex")).toBe("codex");
    expect(replyCli("C:\\npm\\claude.cmd")).toBe("claude");
    expect(replyCli("npm run dev")).toBeNull();
    expect(replyCli(undefined)).toBeNull();
  });
});
