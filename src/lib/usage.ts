import { invoke } from "@tauri-apps/api/core";
import type { UiLanguage } from "./settings";
import { isTauriRuntime } from "./tauri";

export interface UsageLimit {
  minutes: number;
  used_percent: number;
  resets_at: number | null;
}

export interface CliUsage {
  cli: "claude" | "codex";
  limits: UsageLimit[];
  /** When the CLI reported it, in seconds since 1970. */
  at: number;
}

export async function readUsage(): Promise<CliUsage[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CliUsage[]>("read_usage");
}

/** Windows that have started over since the CLI reported them say nothing about now. */
export function currentUsage(list: CliUsage[], nowSeconds: number): CliUsage[] {
  return list
    .map((u) => ({
      ...u,
      limits: u.limits.filter((l) =>
        l.resets_at !== null ? l.resets_at > nowSeconds : u.at + l.minutes * 60 > nowSeconds
      ),
    }))
    .filter((u) => u.limits.length > 0);
}

export function windowName(lang: UiLanguage, minutes: number): string {
  const ko = lang === "ko";
  if (minutes % 10_080 === 0) return ko ? `${minutes / 10_080}주` : `${minutes / 10_080}w`;
  if (minutes % 1_440 === 0) return ko ? `${minutes / 1_440}일` : `${minutes / 1_440}d`;
  if (minutes % 60 === 0) return ko ? `${minutes / 60}시간` : `${minutes / 60}h`;
  return ko ? `${minutes}분` : `${minutes}m`;
}

export function untilReset(lang: UiLanguage, seconds: number): string {
  const ko = lang === "ko";
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes >= 1_440) {
    const days = Math.floor(minutes / 1_440);
    const hours = Math.floor((minutes % 1_440) / 60);
    return ko ? `${days}일 ${hours}시간 뒤 초기화` : `resets in ${days}d ${hours}h`;
  }
  if (minutes >= 60) {
    return ko
      ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분 뒤 초기화`
      : `resets in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  return ko ? `${minutes}분 뒤 초기화` : `resets in ${minutes}m`;
}
