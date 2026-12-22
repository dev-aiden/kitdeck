import type { UiLanguage } from "./settings";
import type { Helper, ReplyTurn, Step, StepKind } from "./tauri";

/** An agent that stopped without saying so, as when its task was closed, goes quiet. */
const QUIET_MS = 120_000;

const VERBS: Record<StepKind, { ko: string; en: string }> = {
  read: { ko: "읽기", en: "Read" },
  search: { ko: "찾기", en: "Search" },
  run: { ko: "실행", en: "Run" },
  edit: { ko: "수정", en: "Edit" },
  web: { ko: "웹", en: "Web" },
  agent: { ko: "맡김", en: "Agent" },
  other: { ko: "도구", en: "Tool" },
  think: { ko: "", en: "" },
  say: { ko: "", en: "" },
};

export const stepVerb = (kind: StepKind, lang: UiLanguage) => VERBS[kind][lang];

const time = (at: string | null | undefined) => (at ? Date.parse(at) : NaN);

/** Milliseconds between two moments, or null when either is unknown. */
export function between(from: string | null, to: string | number | null): number | null {
  const ms = (typeof to === "number" ? to : time(to)) - time(from);
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}

export function duration(ms: number, lang: UiLanguage): string {
  const total = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const parts = h > 0 ? [[h, "시간", "h"], [m, "분", "m"]] : m > 0 ? [[m, "분", "m"], [s, "초", "s"]] : [[s, "초", "s"]];
  return parts.map(([n, ko, en]) => `${n}${lang === "ko" ? ko : en}`).join(" ");
}

export function helperAlive(helper: Helper, busy: boolean, now: number): boolean {
  if (helper.done || helper.failed) return false;
  return busy || now - time(helper.ended ?? helper.at) < QUIET_MS;
}

/** What is going on right now: the newest unfinished step, else the last one. */
export function currentStep(steps: Step[]): Step | null {
  return steps.filter((s) => !s.ended && s.kind !== "agent").at(-1) ?? steps.at(-1) ?? null;
}

/**
 * Whether the record is about the work that began at `since`. Until the CLI has written the new
 * request, its record still ends with the previous one.
 */
export function isCurrent(turn: ReplyTurn, since: number | null): boolean {
  return since === null || time(turn.at) > since - 15_000 || time(turn.ended) > since;
}
