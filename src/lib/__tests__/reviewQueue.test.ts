import { describe, expect, it } from "vitest";
import { contentsChanged, formatCheckPrompt, plainOutput, type CheckState } from "../checks";
import { isStatusUnknown } from "../customClis";
import { isStillChanged, nextInQueue, nextUnreviewed, pendingWork, reviewQueue } from "../reviewQueue";
import type { TerminalSession } from "../sessions";
import type { ChangedFile, GitCheckpoint } from "../tauri";
import { jumpTarget } from "../terminalText";
import { validMarks } from "../useReviewedFiles";

const session = (id: string, extra: Partial<TerminalSession>): TerminalSession => ({
  id,
  projectId: "p",
  title: id,
  cwd: "/p",
  command: "claude",
  status: "idle",
  statusMessage: null,
  ...extra,
});
const record = (session: string, ended_ms: number, files = 1, kind: "turn" | "undo" = "turn"): GitCheckpoint => ({
  id: `${ended_ms}`,
  ref_name: `refs/reynr/turns/t-${ended_ms}`,
  label: "",
  created_at: 0,
  commit: "",
  turn: { kind, title: "", command: "claude", session, started_ms: 0, ended_ms, files, names: [], together: [], interrupted: false },
});
const file = (path: string): ChangedFile => ({ path, status: "M", additions: 1, deletions: 0 });

describe("review queue", () => {
  it("collects a session's records since the last review", () => {
    const history = [record("a", 30, 2), record("b", 40), record("a", 20, 5), record("a", 10), record("a", 50, 1, "undo")];
    expect(pendingWork("a", "/p", history, 10)).toEqual({
      root: "/p",
      upTo: 30,
      refs: ["refs/reynr/turns/t-30", "refs/reynr/turns/t-20"],
      files: 5,
    });
    expect(pendingWork("a", "/p", history, 30)).toBeNull();
    expect(pendingWork("", "/p", [{ ...record("", 5), turn: { ...record("", 5).turn!, session: undefined } }], 0)).toBeNull();
  });

  it("puts waiting sessions first, then finished ones, and moves through them in turn", () => {
    const list = [
      session("answered", { status: "done", unseenSince: 250 }),
      session("new", { status: "blocked", blockedSince: 200 }),
      session("busy", { status: "working" }),
      session("changed", { status: "done" }),
      session("old", { status: "blocked", blockedSince: 100 }),
      session("quiet", {}),
    ];
    const work = { root: "/p", upTo: 150, refs: [], files: 1 };
    const queue = reviewQueue(list, { changed: work, busy: work });
    expect(queue.map((s) => s.id)).toEqual(["old", "new", "changed", "answered"]);
    expect(nextInQueue(queue, "busy")?.id).toBe("old");
    expect(nextInQueue(queue, "old")?.id).toBe("new");
    expect(nextInQueue(queue, "answered")?.id).toBe("old");
    expect(nextInQueue([], "busy")).toBeNull();
  });

  it("goes to the next unreviewed file and starts over at the top", () => {
    const paths = ["a", "b", "big/", "c"];
    expect(nextUnreviewed(paths, "a", () => false)).toBe("b");
    expect(nextUnreviewed(paths, "b", (p) => p === "c")).toBe("a");
    expect(nextUnreviewed(paths, "c", (p) => p !== "c")).toBeNull();
  });

  it("finds a file inside a folder listed as one entry", () => {
    expect(isStillChanged("big/x.ts", [file("big/")])).toBe(true);
    expect(isStillChanged("bigger.ts", [file("big/"), file("a")])).toBe(false);
  });
});

describe("reviewed marks", () => {
  it("drops files that changed again or are no longer changed", () => {
    const marks = { same: "1", edited: "1", committed: "1", gone: "deleted" };
    const now = { same: "1", edited: "2", committed: "1", gone: "deleted" };
    expect(validMarks(marks, now, [file("same"), file("edited"), file("gone")])).toEqual({ same: "1", gone: "deleted" });
  });
});

describe("checks", () => {
  it("knows when a result is out of date", () => {
    expect(contentsChanged({ a: "1" }, { a: "1" })).toBe(false);
    expect(contentsChanged({ a: "1" }, { a: "2" })).toBe(true);
    expect(contentsChanged({ a: "1" }, { a: "1", b: "1" })).toBe(true);
  });

  it("cleans terminal output and keeps the prompt on one line", () => {
    expect(plainOutput("\x1b[31mFAIL\x1b[0m a\r\n10%\r100%\nend\x07\n")).toBe("FAIL a\n100%\nend");
    const state: CheckState = { state: "failed", command: "npm test", at: 0, output: `${"x ".repeat(2000)}\nFAIL a`, code: 1, stale: false };
    const prompt = formatCheckPrompt(state);
    expect(prompt).toMatch(/^`npm test` failed with exit code 1\./);
    expect(prompt).not.toContain("\n");
    expect(prompt.endsWith("FAIL a")).toBe(true);
    expect(prompt.length).toBeLessThan(1800);
  });
});

describe("other CLIs", () => {
  it("says the status is unknown until the CLI reports it", () => {
    expect(isStatusUnknown({ command: "gemini --yolo" })).toBe(true);
    expect(isStatusUnknown({ command: "gemini", statusKnown: true })).toBe(false);
    expect(isStatusUnknown({ command: "claude" })).toBe(false);
    expect(isStatusUnknown({ command: undefined })).toBe(false);
  });
});

describe("moving between instructions", () => {
  it("picks the nearest line above or below the top of the screen", () => {
    expect(jumpTarget([5, 20, 40], 20, -1)).toBe(5);
    expect(jumpTarget([5, 20, 40], 20, 1)).toBe(40);
    expect(jumpTarget([5], 5, -1)).toBeNull();
  });
});
