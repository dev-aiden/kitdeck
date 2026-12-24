import type { ITheme } from "@xterm/xterm";
import type { UiLanguage } from "./settings";

/**
 * Colour themes. "mint" is the hand-picked set in index.css and terminalTheme below. The others
 * are worked out from two hues at fixed lightness steps, so every theme reads equally well.
 */
interface Palette {
  ko: string;
  en: string;
  /** Hue and strength of the surfaces and text. */
  base: [hue: number, chroma: number];
  /** Hue and strength of buttons, links and the cursor. */
  accent: [hue: number, chroma: number];
}

export const PALETTES = {
  mint: { ko: "민트", en: "Mint", base: [200, 0.01], accent: [185, 0.09] },
  graphite: { ko: "흑연", en: "Graphite", base: [260, 0.003], accent: [260, 0.012] },
  ocean: { ko: "바다", en: "Ocean", base: [257, 0.018], accent: [250, 0.115] },
  violet: { ko: "보라", en: "Violet", base: [295, 0.015], accent: [295, 0.125] },
  rose: { ko: "장미", en: "Rose", base: [355, 0.009], accent: [357, 0.115] },
  sunset: { ko: "노을", en: "Sunset", base: [55, 0.008], accent: [48, 0.11] },
  forest: { ko: "숲", en: "Forest", base: [145, 0.01], accent: [148, 0.1] },
} satisfies Record<string, Palette>;

export type PaletteId = keyof typeof PALETTES;
export type ThemeTone = "dark" | "light";

export const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[];
export const paletteName = (id: PaletteId, lang: UiLanguage) => PALETTES[id][lang];

export function toPaletteId(value: unknown): PaletteId {
  return typeof value === "string" && Object.hasOwn(PALETTES, value) ? (value as PaletteId) : "mint";
}

/** OKLCH to #rrggbb. Less colour is used where the screen can't show that much. */
export function oklch(l: number, c: number, h: number): string {
  const channels = (chroma: number) => {
    const a = chroma * Math.cos((h * Math.PI) / 180);
    const b = chroma * Math.sin((h * Math.PI) / 180);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ];
  };
  let chroma = c;
  while (chroma > 0.001 && channels(chroma).some((v) => v < -0.0005 || v > 1.0005)) chroma -= 0.002;
  return `#${channels(Math.max(chroma, 0))
    .map((v) => {
      const x = Math.min(Math.max(v, 0), 1);
      const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(s * 255).toString(16).padStart(2, "0");
    })
    .join("")}`;
}

/** Lightness of each token: [dark, light], measured from the mint theme. */
const BASE_STEPS: Record<string, [number, number]> = {
  canvas: [0.155, 0.935],
  raised: [0.255, 0.99],
  "zinc-50": [1, 0],
  "zinc-100": [0.96, 0.235],
  "zinc-200": [0.93, 0.315],
  "zinc-300": [0.865, 0.4],
  "zinc-400": [0.775, 0.475],
  "zinc-500": [0.7, 0.515],
  "zinc-600": [0.43, 0.77],
  "zinc-700": [0.32, 0.88],
  "zinc-800": [0.255, 0.942],
  "zinc-900": [0.197, 0.985],
  "zinc-950": [0.172, 1],
};
const ACCENT_STEPS: Record<string, [number, number]> = {
  "blue-300": [0.86, 0.44],
  "blue-400": [0.79, 0.49],
  "blue-500": [0.555, 0.555],
  "blue-600": [0.505, 0.505],
  "blue-950": [0.27, 0.93],
};

/** CSS variables of a theme. Empty for mint, whose values are in index.css. */
export function paletteTokens(id: PaletteId, tone: ThemeTone): Record<string, string> {
  if (id === "mint") return {};
  const { base, accent } = PALETTES[id];
  const tokens: Record<string, string> = {};
  const add = (steps: typeof BASE_STEPS, [hue, chroma]: readonly number[]) => {
    for (const [name, [dark, light]] of Object.entries(steps)) {
      const l = tone === "dark" ? dark : light;
      // Pale tints need far less colour than buttons to look equally strong.
      const strength = name === "blue-950" ? 0.35 : l > 0.97 ? 0.3 : 1;
      tokens[`--color-${name}`] = oklch(l, chroma * strength, hue);
    }
  };
  add(BASE_STEPS, base);
  add(ACCENT_STEPS, accent);
  return tokens;
}

const TOKEN_NAMES = [...Object.keys(BASE_STEPS), ...Object.keys(ACCENT_STEPS)].map((n) => `--color-${n}`);

export function applyTheme(id: PaletteId, tone: ThemeTone): void {
  const root = document.documentElement;
  root.dataset.theme = tone;
  const tokens = paletteTokens(id, tone);
  for (const name of TOKEN_NAMES) {
    if (tokens[name]) root.style.setProperty(name, tokens[name]);
    else root.style.removeProperty(name);
  }
}

/** Two colours that stand for a theme in the settings. */
export function paletteSwatch(id: PaletteId, tone: ThemeTone): { surface: string; accent: string } {
  if (id === "mint") {
    return tone === "dark"
      ? { surface: "#111415", accent: "#6fd0c3" }
      : { surface: "#fafbfb", accent: "#17716a" };
  }
  const tokens = paletteTokens(id, tone);
  return { surface: tokens["--color-zinc-900"], accent: tokens["--color-blue-400"] };
}

const DARK_TERMINAL = {
  background: "#111415",
  foreground: "#e8eded",
  cursor: "#8fe0d4",
  selectionBackground: "#26857d66",
  black: "#111415",
  red: "#ea7f8c",
  green: "#6fcf97",
  yellow: "#e9b95f",
  blue: "#6cb2f0",
  magenta: "#bb9af0",
  cyan: "#6fd0c3",
  white: "#d0d9da",
  brightBlack: "#75868a",
  brightRed: "#f3a8b0",
  brightGreen: "#97e3b4",
  brightYellow: "#f2cb86",
  brightBlue: "#9ccbf5",
  brightMagenta: "#d3bdf7",
  brightCyan: "#9be3d8",
  brightWhite: "#fafafa",
};

const LIGHT_TERMINAL = {
  background: "#ffffff",
  foreground: "#18181b",
  cursor: "#1d746d",
  selectionBackground: "#1d746d33",
  black: "#18181b",
  red: "#dc2626",
  green: "#15803d",
  yellow: "#a16207",
  blue: "#1d4ed8",
  magenta: "#7e22ce",
  cyan: "#0e7490",
  white: "#e4e4e7",
  brightBlack: "#71717a",
  brightRed: "#ef4444",
  brightGreen: "#16a34a",
  brightYellow: "#ca8a04",
  brightBlue: "#2563eb",
  brightMagenta: "#9333ea",
  brightCyan: "#0891b2",
  brightWhite: "#fafafa",
};

// Claude Code·Codex 는 어두운 배경 기준의 옅은 24비트 색(연보라·하늘색)을 쓴다.

export function terminalTheme(id: PaletteId, tone: ThemeTone): ITheme {
  const theme = tone === "light" ? LIGHT_TERMINAL : DARK_TERMINAL;
  if (id === "mint") return theme;
  const tokens = paletteTokens(id, tone);
  // Red, green and the other colours keep their meaning in every theme.
  const background = tone === "light" ? "#ffffff" : tokens["--color-zinc-900"];
  return {
    ...theme,
    background,
    foreground: tokens[tone === "light" ? "--color-zinc-100" : "--color-zinc-200"],
    cursor: tokens[tone === "light" ? "--color-blue-600" : "--color-blue-300"],
    selectionBackground: `${tokens["--color-blue-500"]}${tone === "light" ? "33" : "66"}`,
    black: tone === "light" ? theme.black : background,
  };
}
