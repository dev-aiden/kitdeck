import { beforeEach, describe, expect, it, vi } from "vitest";
import { firstRunStep, firstRunWork, loadFirstRun, saveFirstRun } from "../firstRun";
import type { GitCheckpoint, TurnInfo } from "../tauri";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

const entry = (kind: TurnInfo["kind"], started_ms: number, files = 1): GitCheckpoint => ({
  id: `${kind}-${started_ms}`,
  ref_name: `refs/reynr/turns/${kind}-${started_ms}`,
  label: "",
  created_at: 0,
  commit: "c",
  turn: { kind, title: "Claude Code", command: "claude", started_ms, ended_ms: started_ms + 1, files, names: [], together: [], interrupted: false },
});

describe("first run guide", () => {
  it("starts once on a new computer and goes on after a restart", () => {
    expect(loadFirstRun(100)).toEqual({ startedAt: 100, ended: false });
    store.set("reynr.settings.v1", "{}");
    expect(loadFirstRun(200)).toEqual({ startedAt: 100, ended: false });
  });

  it("stays away from people who already use Reynr", () => {
    store.set("reynr.settings.v1", "{}");
    expect(loadFirstRun(100).ended).toBe(true);
    store.clear();
    store.set("reynr.projects.v1", "[]");
    expect(loadFirstRun(100).ended).toBe(true);
  });

  it("does not come back after it ended, or when what was saved is damaged", () => {
    saveFirstRun({ startedAt: 100, ended: true });
    expect(loadFirstRun(200).ended).toBe(true);
    store.set("reynr.firstRun.v1", "{oops");
    expect(loadFirstRun(200).ended).toBe(true);
  });

  it("goes through the four steps in order", () => {
    const at = { hasCli: false, hasFolder: false, hasTask: false, undone: false };
    expect(firstRunStep(at)).toBe("cli");
    expect(firstRunStep({ ...at, hasFolder: true })).toBe("cli");
    expect(firstRunStep({ ...at, hasCli: true })).toBe("folder");
    expect(firstRunStep({ ...at, hasCli: true, hasFolder: true })).toBe("task");
    expect(firstRunStep({ ...at, hasCli: true, hasFolder: true, hasTask: true })).toBe("undo");
    expect(firstRunStep({ hasCli: true, hasFolder: true, hasTask: true, undone: true })).toBe("done");
  });

  it("counts only work that changed files after the guide started", () => {
    expect(firstRunWork([entry("turn", 50), entry("undo", 60), entry("turn", 120, 0)], 100)).toEqual({ task: null, undone: false });
    const manual: GitCheckpoint = { id: "cp", ref_name: "refs/reynr/checkpoints/cp", label: "", created_at: 0, commit: "c" };
    const found = firstRunWork([entry("undo", 300), entry("turn", 200), entry("turn", 150), manual], 100);
    expect(found.task?.id).toBe("turn-200");
    expect(found.undone).toBe(true);
  });
});
