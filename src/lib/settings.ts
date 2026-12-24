import { toPaletteId, type PaletteId } from "./themes";

export type ThemeMode = "dark" | "light" | "system";
export type TerminalThemeMode = "dark" | "match";
export type UiLanguage = "ko" | "en";

export const TERMINAL_FONT_PRESETS = [
  {
    id: "system",
    // Bundled with the app (main.tsx). The id is kept because it is in saved settings.
    labelKo: "기본 (JetBrains Mono)",
    labelEn: "Default (JetBrains Mono)",
    css: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, "SFMono-Regular", "D2Coding", Consolas, monospace',
  },
  {
    id: "menlo",
    labelKo: "Menlo / Consolas",
    labelEn: "Menlo / Consolas",
    css: 'Menlo, "SFMono-Regular", ui-monospace, "Cascadia Code", "D2Coding", Consolas, monospace',
  },
  {
    id: "d2coding",
    labelKo: "D2Coding (한글 최적화)",
    labelEn: "D2Coding (Korean)",
    css: '"D2Coding", Menlo, "SFMono-Regular", Consolas, monospace',
  },
  {
    id: "meslo",
    labelKo: "MesloLGS NF (Powerlevel10k)",
    labelEn: "MesloLGS NF (Powerlevel10k)",
    css: '"MesloLGS NF", Menlo, "SFMono-Regular", "D2Coding", Consolas, monospace',
  },
  {
    id: "cascadia",
    labelKo: "Cascadia Code",
    labelEn: "Cascadia Code",
    css: '"Cascadia Code", Menlo, "SFMono-Regular", Consolas, monospace',
  },
] as const;

export type TerminalFontId = (typeof TERMINAL_FONT_PRESETS)[number]["id"];

export function resolveTerminalFontCss(id: TerminalFontId): string {
  return (
    TERMINAL_FONT_PRESETS.find((p) => p.id === id)?.css ?? TERMINAL_FONT_PRESETS[0].css
  );
}

export interface AppSettings {
  palette: PaletteId;
  theme: ThemeMode;
  terminalTheme: TerminalThemeMode;
  language: UiLanguage;
  fontSize: number;
  /** Size of everything in the window, in percent. */
  scale: number;
  fontFamily: TerminalFontId;
  checkUpdates: boolean;
  showActivity: boolean;
  showUsage: boolean;
}

/** Korean when the system is in Korean, English for everyone else. */
export function detectLanguage(systemLanguage: string): UiLanguage {
  return /^ko\b/i.test(systemLanguage) ? "ko" : "en";
}

const SETTINGS_KEY = "reynr.settings.v1";

export const SCALES = [90, 100, 110, 125];

export const DEFAULT_SETTINGS: AppSettings = {
  palette: "mint",
  theme: "dark",
  terminalTheme: "dark",
  language: detectLanguage(typeof navigator === "undefined" ? "" : navigator.language),
  fontSize: 13,
  scale: 100,
  fontFamily: "system",
  checkUpdates: true,
  showActivity: true,
  showUsage: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const validFont = TERMINAL_FONT_PRESETS.some((p) => p.id === parsed?.fontFamily)
      ? (parsed.fontFamily as TerminalFontId)
      : DEFAULT_SETTINGS.fontFamily;
    return {
      palette: toPaletteId(parsed?.palette),
      theme:
        parsed?.theme === "light" || parsed?.theme === "dark" || parsed?.theme === "system"
          ? parsed.theme
          : DEFAULT_SETTINGS.theme,
      terminalTheme:
        parsed?.terminalTheme === "match" || parsed?.terminalTheme === "dark"
          ? parsed.terminalTheme
          : DEFAULT_SETTINGS.terminalTheme,
      language:
        parsed?.language === "ko" || parsed?.language === "en"
          ? parsed.language
          : DEFAULT_SETTINGS.language,
      fontSize:
        typeof parsed?.fontSize === "number" && parsed.fontSize >= 10 && parsed.fontSize <= 22
          ? parsed.fontSize
          : DEFAULT_SETTINGS.fontSize,
      scale: SCALES.includes(parsed?.scale) ? parsed.scale : DEFAULT_SETTINGS.scale,
      fontFamily: validFont,
      checkUpdates:
        typeof parsed?.checkUpdates === "boolean"
          ? parsed.checkUpdates
          : DEFAULT_SETTINGS.checkUpdates,
      showActivity: parsed?.showActivity !== false,
      showUsage: parsed?.showUsage !== false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function resolveTheme(theme: ThemeMode): "dark" | "light" {
  if (theme === "dark" || theme === "light") return theme;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}
