import { saveJson } from "./storage";
import type { GitCheckpoint } from "./tauri";

/** Only work done after the guide started counts, so it can be followed again later. */
export interface FirstRun {
  startedAt: number;
  ended: boolean;
}

export type FirstRunStep = "cli" | "folder" | "task" | "undo" | "done";

export const FIRST_RUN_STEPS = ["cli", "folder", "task", "undo"] as const;

const KEY = "reynr.firstRun.v1";
/** Saved as soon as the app has run once, also by versions without the guide. */
const USED_BEFORE = ["reynr.settings.v1", "reynr.projects.v1"];

export function saveFirstRun(state: FirstRun): void {
  saveJson(KEY, state);
}

/** Starts the guide on a computer that has never run Reynr. Call it before anything is saved. */
export function loadFirstRun(now = Date.now()): FirstRun {
  const ended = { startedAt: 0, ended: true };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      return typeof saved?.startedAt === "number" && saved.ended === false
        ? { startedAt: saved.startedAt, ended: false }
        : ended;
    }
    if (USED_BEFORE.some((key) => localStorage.getItem(key) !== null)) return ended;
  } catch {
    return ended;
  }
  const started = { startedAt: now, ended: false };
  saveFirstRun(started);
  return started;
}

/** The first task that changed files since the guide started, and whether one was undone after it. */
export function firstRunWork(
  entries: GitCheckpoint[],
  startedAt: number
): { task: GitCheckpoint | null; undone: boolean } {
  const recorded = entries
    .filter((e) => e.turn && e.turn.started_ms >= startedAt && e.turn.files > 0)
    .sort((a, b) => a.turn!.started_ms - b.turn!.started_ms);
  const tasks = recorded.filter((e) => e.turn!.kind === "turn");
  return {
    task: tasks[tasks.length - 1] ?? null,
    undone: tasks.length > 0 && recorded.some((e) => e.turn!.kind === "undo"),
  };
}

export function firstRunStep(state: {
  hasCli: boolean;
  hasFolder: boolean;
  hasTask: boolean;
  undone: boolean;
}): FirstRunStep {
  if (state.undone) return "done";
  if (state.hasTask) return "undo";
  if (!state.hasCli) return "cli";
  return state.hasFolder ? "task" : "folder";
}
