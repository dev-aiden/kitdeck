import { describe, expect, it } from "vitest";
import { migrateStorageKeys } from "../migrateStorage";

function fakeStorage(initial: Record<string, string>): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

describe("migrateStorageKeys", () => {
  it("moves every kitdeck key and keeps newer reynr values", () => {
    const s = fakeStorage({
      "kitdeck.projects.v1": "[1]",
      "kitdeck.panel.leftWidth.v1": "240",
      "kitdeck.settings.v1": "old",
      "reynr.settings.v1": "new",
      other: "x",
    });
    migrateStorageKeys(s);
    expect(s.getItem("reynr.projects.v1")).toBe("[1]");
    expect(s.getItem("reynr.panel.leftWidth.v1")).toBe("240");
    expect(s.getItem("reynr.settings.v1")).toBe("new");
    expect(s.getItem("other")).toBe("x");
    expect(s.length).toBe(4);
  });
});
