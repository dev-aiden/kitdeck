import { describe, expect, it } from "vitest";
import {
  fileTabId,
  fromEditorText,
  MAX_FILE_TABS,
  minimalChange,
  nextActiveTab,
  openTab,
  toEditorText,
  type FileTab,
} from "../fileTabs";

const open = (tabs: FileTab[], path: string, now: number, root = "/p") =>
  openTab(tabs, { root, path, view: "edit" }, now);
const keepAll = (tabs: FileTab[], change: Partial<FileTab> = {}) =>
  tabs.map((t) => ({ ...t, preview: false, ...change }));
const paths = (tabs: FileTab[]) => tabs.map((t) => t.path);

describe("file tabs", () => {
  it("reuses the tab of a file that was only looked at", () => {
    let tabs = open([], "a.ts", 1);
    tabs = open(tabs, "b.ts", 2);
    expect(paths(tabs)).toEqual(["b.ts"]);
    tabs = open(keepAll(tabs), "c.ts", 3);
    expect(paths(tabs)).toEqual(["b.ts", "c.ts"]);
    expect(paths(open(tabs, "b.ts", 4))).toEqual(["b.ts", "c.ts"]);
  });

  it("closes the least recently viewed tab over the limit, never unsaved or pinned ones", () => {
    let tabs: FileTab[] = [];
    for (let i = 0; i < MAX_FILE_TABS; i++) tabs = keepAll(open(tabs, `${i}.ts`, i));
    tabs[0].dirty = true;
    tabs[1].pinned = true;
    tabs = open(tabs, "new.ts", 100);
    expect(tabs).toHaveLength(MAX_FILE_TABS);
    expect(paths(tabs)).toEqual(expect.arrayContaining(["0.ts", "1.ts", "new.ts"]));
    expect(paths(tabs)).not.toContain("2.ts");

    let unsaved: FileTab[] = [];
    for (let i = 0; i < MAX_FILE_TABS; i++) unsaved = keepAll(open(unsaved, `${i}.ts`, i), { dirty: true });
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
    ["a", "b", "c"].forEach((p, i) => (tabs = keepAll(open(tabs, p, i))));
    tabs = open(tabs, "a", 10);
    expect(nextActiveTab(tabs, fileTabId("/p", "c"))).toBe(fileTabId("/p", "a"));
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
