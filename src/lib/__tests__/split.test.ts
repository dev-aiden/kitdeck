import { beforeEach, describe, expect, it, vi } from "vitest";
import { tidyMenu, type MenuEntry } from "../contextMenu";
import { fullPath } from "../drop";
import { clampRatio } from "../split";
import { savedTaskName, saveTaskName, taskName } from "../taskNames";

const row = (label: string): MenuEntry => ({ label, onSelect: () => {} });
const shown = (entries: MenuEntry[]) => tidyMenu(entries).map((e) => (e === "line" ? "-" : e.label)).join("");

describe("right-click menu", () => {
  it("draws a line only between two groups", () => {
    expect(shown(["line", row("a"), "line", "line", row("b"), "line"])).toBe("a-b");
    expect(shown(["line", "line"])).toBe("");
  });
});

describe("split", () => {
  it("keeps both panes usable", () => {
    expect([0, 0.2, 0.65, 1].map(clampRatio)).toEqual([0.2, 0.2, 0.65, 0.8]);
    expect(clampRatio(Number(undefined))).toBe(0.5);
  });
});

describe("full path of a project file", () => {
  it("is written the way the system does", () => {
    expect(fullPath("/work/app/", "src/a.ts", false)).toBe("/work/app/src/a.ts");
    expect(fullPath("C:\\work\\app", "src/a.ts", true)).toBe("C:\\work\\app\\src\\a.ts");
  });
});

describe("task names", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });

  it("shows the given name and goes back to the title when it is emptied", () => {
    expect(saveTaskName("s1", "  요금 안내 ")).toBe("요금 안내");
    expect(savedTaskName("s1")).toBe("요금 안내");
    expect(taskName("ko", { title: "Claude Code", command: "claude", name: savedTaskName("s1") })).toBe("요금 안내");
    expect(saveTaskName("s1", "  ")).toBeUndefined();
    expect(taskName("ko", { title: "Claude Code", command: "claude", name: savedTaskName("s1") })).toBe("Claude Code");
  });

  it("survives damaged saved data", () => {
    localStorage.setItem("reynr.taskNames.v1", '{"a":1}');
    expect(savedTaskName("a")).toBeUndefined();
  });
});
