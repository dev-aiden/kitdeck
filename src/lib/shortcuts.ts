import { useSyncExternalStore } from "react";
import type { UiLanguage } from "./settings";
import { saveJson } from "./storage";
import { isMacOS } from "./tauri";

/**
 * Every keyboard shortcut of the app, in one place. The terminal asks here which keys to leave
 * alone, the app window which action to run, and the shortcut list shows and changes them.
 *
 * A chord is written "Mod+K" or "Mod+Shift+K". Mod is ⌘ on macOS and Ctrl elsewhere. Outside macOS
 * a plain Ctrl+letter belongs to the program in the terminal, so the defaults add Shift.
 */
type Text = { ko: string; en: string };
export type ShortcutGroup = "go" | "view" | "do";

const define = (group: ShortcutGroup, ko: string, en: string, mac: string, other: string) => ({
  group,
  label: { ko, en } as Text,
  mac,
  other,
});

export const SHORTCUTS = {
  palette: define("go", "모두 찾기", "Search everything", "Mod+K", "Mod+K"),
  goToFile: define("go", "파일 이름으로 열기", "Open a file by name", "Mod+P", "Mod+Shift+O"),
  back: define("go", "이동하기 전 코드로", "Back to the code before a jump", "Mod+Shift+B", "Mod+Shift+B"),
  nextWaiting: define("go", "다음 확인할 작업", "Next task to review", "Mod+Shift+U", "Mod+Shift+U"),
  prevTask: define("go", "이전 작업", "Previous task", "Mod+Shift+[", "Mod+Shift+["),
  nextTask: define("go", "다음 작업", "Next task", "Mod+Shift+]", "Mod+Shift+]"),
  prevProject: define("go", "이전 프로젝트", "Previous project", "Mod+Shift+Up", "Mod+Shift+PageUp"),
  nextProject: define("go", "다음 프로젝트", "Next project", "Mod+Shift+Down", "Mod+Shift+PageDown"),
  prevInstruction: define("go", "이전 지시", "Previous instruction", "Mod+Up", "Mod+Shift+Up"),
  nextInstruction: define("go", "다음 지시", "Next instruction", "Mod+Down", "Mod+Shift+Down"),

  answers: define("view", "터미널과 답변 전환", "Switch terminal and answers", "Mod+J", "Mod+Shift+J"),
  split: define("view", "오른쪽에 나누기", "Split right", "Mod+\\", "Mod+\\"),
  splitDown: define("view", "아래에 나누기", "Split down", "Mod+Shift+\\", "Mod+Shift+\\"),
  panel: define("view", "오른쪽 패널 열고 닫기", "Show or hide the right panel", "Mod+L", "Mod+Shift+L"),
  explorer: define("view", "탐색", "Files", "Mod+Shift+E", "Mod+Shift+E"),
  changes: define("view", "변경", "Changes", "Mod+Shift+G", "Mod+Shift+G"),
  history: define("view", "기록", "History", "Mod+Shift+H", "Mod+Shift+H"),
  preview: define("view", "미리보기", "Preview", "Mod+Shift+P", "Mod+Shift+P"),

  newTask: define("do", "새 작업", "New task", "Mod+N", "Mod+Shift+N"),
  newTerminal: define("do", "새 터미널", "New terminal", "Mod+T", "Mod+Shift+T"),
  checkpoint: define("do", "체크포인트 저장", "Save a checkpoint", "Mod+Shift+S", "Mod+Shift+S"),
  settings: define("do", "설정", "Settings", "Mod+,", "Mod+,"),
  shortcuts: define("do", "단축키 목록", "Keyboard shortcuts", "Mod+/", "Mod+Shift+/"),
} as const;

export type ShortcutId = keyof typeof SHORTCUTS;
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** Keys that stay as they are: the system menu or the terminal handles them, or they are a range. */
export const FIXED_SHORTCUTS: { group: ShortcutGroup; label: Text; mac: string; other: string }[] = [
  define("go", "이 프로젝트의 1~9번째 작업", "Task 1 to 9 of this project", "Mod+1–9", "Mod+1–9"),
  define("go", "이름의 정의나 쓰는 곳 (F12)", "Definition or uses of a name (F12)", "Mod+Click", "Mod+Click"),
  define("view", "글자 크게 · 작게 · 원래대로", "Larger, smaller, normal text", "Mod+= - 0", "Mod+= - 0"),
  define("do", "화면에서 찾기", "Find on screen", "Mod+F", "Mod+Shift+F"),
  define("do", "보고 있는 탭 닫기", "Close the current tab", "Mod+W", "Mod+Shift+W"),
];

const RESERVED = {
  mac: ["Q", "H", "M", "C", "V", "X", "A", "Z", "Shift+Z", "F", "W", "Shift+W"],
  other: ["C", "V", "X", "A", "Z", "Shift+C", "Shift+V", "Shift+F", "Shift+W"],
};

type KeyInput = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

const PUNCTUATION: Record<string, string> = {
  Backslash: "\\",
  IntlBackslash: "\\",
  Comma: ",",
  Period: ".",
  Slash: "/",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
};
const NAMED = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Enter"];

/** The key itself, the same whether a Korean or an English layout is on. */
function keyName({ key, code, shiftKey }: KeyInput): string | null {
  if (NAMED.includes(key)) return key.replace("Arrow", "");
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (!shiftKey && Object.values(PUNCTUATION).includes(key)) return key;
  if (PUNCTUATION[code]) return PUNCTUATION[code];
  const other = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  return other ? (other[1] ?? other[2]) : null;
}

export function chordOf(ev: KeyInput, mac = isMacOS()): string | null {
  const mod = mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
  const key = keyName(ev);
  // Ctrl+Alt is how many Windows keyboards type characters.
  if (!mod || ev.altKey || !key) return null;
  return `Mod+${ev.shiftKey ? "Shift+" : ""}${key}`;
}

const STORAGE_KEY = "reynr.shortcuts.v1";
/** Only what the user changed. An empty string means no key. */
export type OwnShortcuts = Partial<Record<ShortcutId, string>>;

/** Leaves out what can't be used, so a broken entry goes back to its default. */
export function cleanShortcuts(value: unknown, mac = isMacOS()): OwnShortcuts {
  const own: OwnShortcuts = {};
  if (typeof value !== "object" || value === null) return own;
  for (const id of SHORTCUT_IDS) {
    const chord = (value as Record<string, unknown>)[id];
    if (typeof chord !== "string") continue;
    if (chord === "" || (/^Mod\+(Shift\+)?[^+\s]+$/.test(chord) && !isReserved(chord, mac))) own[id] = chord;
  }
  return own;
}

function load(): OwnShortcuts {
  try {
    return cleanShortcuts(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

let own: OwnShortcuts = load();
const listeners = new Set<() => void>();
const changed = (next: OwnShortcuts) => {
  own = next;
  listeners.forEach((l) => l());
};
// Another window of the app changed them.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) changed(load());
  });
}

/** Redraws the caller when a shortcut changes. */
export function useShortcuts(): OwnShortcuts {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => own
  );
}

export function defaultChord(id: ShortcutId, mac = isMacOS()): string {
  return SHORTCUTS[id][mac ? "mac" : "other"];
}

export function chordFor(id: ShortcutId, from: OwnShortcuts = own, mac = isMacOS()): string {
  return from[id] ?? defaultChord(id, mac);
}

/** `null` goes back to the default, an empty string takes the key away. */
export function setShortcut(id: ShortcutId, chord: string | null): void {
  const next = { ...own };
  if (chord === null || chord === defaultChord(id)) delete next[id];
  else next[id] = chord;
  saveJson(STORAGE_KEY, next);
  changed(next);
}

export function resetShortcuts(): void {
  saveJson(STORAGE_KEY, {});
  changed({});
}

export function isReserved(chord: string, mac = isMacOS()): boolean {
  const key = chord.replace("Mod+", "");
  return /^(Shift\+)?[0-9]$/.test(key) || RESERVED[mac ? "mac" : "other"].includes(key);
}

/** The other action already on this key. */
export function usedBy(chord: string, except: ShortcutId, from: OwnShortcuts = own, mac = isMacOS()): ShortcutId | null {
  return SHORTCUT_IDS.find((id) => id !== except && chordFor(id, from, mac) === chord) ?? null;
}

export function matchShortcut(
  ev: KeyInput,
  from: OwnShortcuts = own,
  mac = isMacOS()
): ShortcutId | { task: number } | null {
  const chord = chordOf(ev, mac);
  if (!chord) return null;
  const digit = /^Mod\+([1-9])$/.exec(chord);
  if (digit) return { task: Number(digit[1]) };
  return SHORTCUT_IDS.find((id) => chordFor(id, from, mac) === chord) ?? null;
}

const SYMBOLS: Record<string, string> = { Up: "↑", Down: "↓", Left: "←", Right: "→", PageUp: "PgUp", PageDown: "PgDn" };

export function showChord(chord: string, mac = isMacOS()): string {
  const shift = chord.startsWith("Mod+Shift+");
  const key = chord.slice(shift ? 10 : 4);
  const name = SYMBOLS[key] ?? key;
  return mac ? `⌘${shift ? "⇧" : ""}${name}` : `Ctrl+${shift ? "Shift+" : ""}${name}`;
}

/** What to show for an action, or nothing when it has no key. */
export function shortcutText(id: ShortcutId): string {
  const chord = chordFor(id);
  return chord && showChord(chord);
}

/** A tooltip with the key after it. */
export function withShortcut(title: string, id: ShortcutId): string {
  const key = shortcutText(id);
  return key ? `${title} (${key})` : title;
}

export function shortcutLabel(id: ShortcutId, lang: UiLanguage): string {
  return SHORTCUTS[id].label[lang];
}
