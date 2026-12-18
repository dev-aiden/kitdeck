export type ThemeMode = "dark" | "light" | "system";
export type UiLanguage = "ko" | "en";

export interface AppSettings {
  theme: ThemeMode;
  language: UiLanguage;
  fontSize: number;
  checkUpdates: boolean;
}

const SETTINGS_KEY = "kitdeck.settings.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  language: "ko",
  fontSize: 13,
  checkUpdates: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      theme:
        parsed?.theme === "light" || parsed?.theme === "dark" || parsed?.theme === "system"
          ? parsed.theme
          : DEFAULT_SETTINGS.theme,
      language: parsed?.language === "en" ? "en" : "ko",
      fontSize:
        typeof parsed?.fontSize === "number" && parsed.fontSize >= 10 && parsed.fontSize <= 22
          ? parsed.fontSize
          : DEFAULT_SETTINGS.fontSize,
      checkUpdates:
        typeof parsed?.checkUpdates === "boolean"
          ? parsed.checkUpdates
          : DEFAULT_SETTINGS.checkUpdates,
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
