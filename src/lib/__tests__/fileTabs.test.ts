import { describe, expect, it } from "vitest";
import {
  addStep,
  fileTabId,
  fromEditorText,
  MAX_FILE_TABS,
  minimalChange,
  nextActiveTab,
  openTab,
  stepBack,
  toEditorText,
  type FileTab,
  type Place,
  type Step,
} from "../fileTabs";

const open = (tabs: FileTab[], path: string, now: number, root = "/p") =>
  openTab(tabs, { root, path, view: "edit" }, now);
const paths = (tabs: FileTab[]) => tabs.map((t) => t.path);

describe("file tabs", () => {
  it("opens every file in a tab of its own, once", () => {
    let tabs: FileTab[] = [];
    ["a.ts", "b.ts", "c.ts", "b.ts"].forEach((p, i) => (tabs = open(tabs, p, i)));
    expect(paths(tabs)).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  it("closes the least recently viewed tab over the limit, never unsaved or pinned ones", () => {
    let tabs: FileTab[] = [];
    for (let i = 0; i < MAX_FILE_TABS; i++) tabs = open(tabs, `${i}.ts`, i);
    tabs[0].dirty = true;
    tabs[1].pinned = true;
    tabs = open(tabs, "new.ts", 100);
    expect(tabs).toHaveLength(MAX_FILE_TABS);
    expect(paths(tabs)).toEqual(expect.arrayContaining(["0.ts", "1.ts", "new.ts"]));
    expect(paths(tabs)).not.toContain("2.ts");

    let unsaved: FileTab[] = [];
    for (let i = 0; i < MAX_FILE_TABS; i++) unsaved = open(unsaved, `${i}.ts`, i).map((t) => ({ ...t, dirty: true }));
    expect(open(unsaved, "new.ts", 100)).toHaveLength(MAX_FILE_TABS + 1);
  });

  it("keeps projects apart", () => {
    let tabs = open([], "a.ts", 1, "/p");
    tabs = open(tabs, "a.ts", 2, "/q");
    expect(tabs).toHaveLength(2);
    expect(nextActiveTab(tabs, fileTabId("/q", "a.ts"))).toBeNull();
  });

  it("shows the most recently viewed tab after closing one", () => {
    let tabs: FileTab[] = [];
    ["a", "b", "c"].forEach((p, i) => (tabs = open(tabs, p, i)));
    tabs = open(tabs, "a", 10);
    expect(nextActiveTab(tabs, fileTabId("/p", "c"))).toBe(fileTabId("/p", "a"));
  });
});

describe("going back after a jump", () => {
  const place = (path: string, line = 1): Place => ({ path, view: "edit", line });
  const step = (from: Place, to: string): Step => ({ root: "/p", from, to });

  it("retraces jumps one by one, and only from the file a jump led to", () => {
    const steps = addStep(addStep([], step(place("a", 3), "b")), step(place("b", 9), "c"));
    expect(stepBack(steps, "c")?.from).toEqual(place("b", 9));
    expect(stepBack(steps, "b")?.from).toEqual(place("a", 3));
    expect(stepBack(steps, "other")).toBeNull();
    expect(stepBack(steps, null)).toBeNull();
  });

  it("goes back to where the search started after trying several results", () => {
    const start = place("a", 3);
    const steps = addStep(addStep([], step(start, "b")), step(start, "c"));
    expect(steps).toHaveLength(1);
    expect(stepBack(steps, "c")?.from).toBe(start);
  });
});

describe("editor text", () => {
  it.each(["a\nb\n", "a\r\nb\r\n", "a\r\nb\nc\rd", "", "\r\n"])("saves %j back unchanged", (raw) => {
    const { text, eol } = toEditorText(raw);
    expect(fromEditorText(text, eol)).toBe(raw);
  });

  it.each([
    ["aaa", "aa"],
    ["abc", "axc"],
    ["", "new"],
    ["한글 파일", "한글 새 파일"],
    ["same", "same"],
  ])("turns %j into %j", (before, after) => {
    const { from, to, insert } = minimalChange(before, after);
    expect(before.slice(0, from) + insert + before.slice(to)).toBe(after);
  });
});
