import { describe, expect, it } from "vitest";
import {
  chordFor,
  chordOf,
  cleanShortcuts,
  isReserved,
  matchShortcut,
  SHORTCUT_IDS,
  showChord,
  usedBy,
} from "../shortcuts";

const press = (key: string, code: string, mods: { meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean }) => ({
  key,
  code,
  metaKey: Boolean(mods.meta),
  ctrlKey: Boolean(mods.ctrl),
  shiftKey: Boolean(mods.shift),
  altKey: Boolean(mods.alt),
});

describe("shortcuts", () => {
  it("has no two actions on one key, and none on a key that is taken", () => {
    for (const mac of [true, false]) {
      const chords = SHORTCUT_IDS.map((id) => chordFor(id, {}, mac));
      expect(new Set(chords).size).toBe(chords.length);
      expect(chords.filter((c) => isReserved(c, mac))).toEqual([]);
    }
  });

  it("leaves plain Ctrl+letter to the terminal outside macOS, except for search", () => {
    const plain = SHORTCUT_IDS.map((id) => chordFor(id, {}, false)).filter((c) => /^Mod\+[A-Z]$/.test(c));
    expect(plain).toEqual(["Mod+K"]);
  });

  it("matches the same key with a Korean layout on", () => {
    expect(matchShortcut(press("ㅏ", "KeyK", { meta: true }), {}, true)).toBe("palette");
    expect(matchShortcut(press("₩", "Backslash", { meta: true }), {}, true)).toBe("split");
    expect(matchShortcut(press("ㅜ", "KeyN", { ctrl: true, shift: true }), {}, false)).toBe("newTask");
  });

  it("matches punctuation with Shift, arrows, and task numbers", () => {
    expect(matchShortcut(press("}", "BracketRight", { meta: true, shift: true }), {}, true)).toBe("nextTask");
    expect(matchShortcut(press("?", "Slash", { ctrl: true, shift: true }), {}, false)).toBe("shortcuts");
    expect(matchShortcut(press("ArrowUp", "ArrowUp", { ctrl: true, shift: true }), {}, false)).toBe("prevInstruction");
    expect(matchShortcut(press("3", "Digit3", { meta: true }), {}, true)).toEqual({ task: 3 });
  });

  it("needs exactly ⌘ or Ctrl", () => {
    expect(chordOf(press("k", "KeyK", { ctrl: true }), true)).toBeNull();
    expect(chordOf(press("k", "KeyK", { ctrl: true, alt: true }), false)).toBeNull();
    expect(chordOf(press("k", "KeyK", {}), true)).toBeNull();
    expect(chordOf(press("Shift", "ShiftLeft", { meta: true, shift: true }), true)).toBeNull();
  });

  it("uses the user's key instead of the default", () => {
    const own = { palette: "Mod+Shift+Y", split: "" };
    expect(matchShortcut(press("y", "KeyY", { meta: true, shift: true }), own, true)).toBe("palette");
    expect(matchShortcut(press("k", "KeyK", { meta: true }), own, true)).toBeNull();
    expect(matchShortcut(press("\\", "Backslash", { meta: true }), own, true)).toBeNull();
    expect(usedBy("Mod+Shift+Y", "newTask", own, true)).toBe("palette");
    expect(usedBy("Mod+K", "newTask", own, true)).toBeNull();
  });

  it("drops saved keys that can't be used", () => {
    expect(
      cleanShortcuts({ palette: "Mod+C", split: "K", newTask: "", settings: 3, gone: "Mod+Y", answers: "Mod+Shift+Y" }, true)
    ).toEqual({ newTask: "", answers: "Mod+Shift+Y" });
    expect(cleanShortcuts(null, true)).toEqual({});
  });

  it("shows keys the way each system writes them", () => {
    expect(showChord("Mod+Shift+Up", true)).toBe("⌘⇧↑");
    expect(showChord("Mod+Shift+PageDown", false)).toBe("Ctrl+Shift+PgDn");
    expect(showChord("Mod+\\", false)).toBe("Ctrl+\\");
  });
});
