import { saveJson } from "./storage";

/**
 * Conversations that moved to another folder with their task. Codex and Copilot keep the file where
 * the conversation began, so looking in the task's folder would not find it.
 */
const KEY = "reynr.movedConversations.v1";
const MAX = 200;

function load(): [string, string][] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((e): e is [string, string] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string")
      : [];
  } catch {
    return [];
  }
}

export const movedConversation = (sessionId: string): string | null => load().find(([id]) => id === sessionId)?.[1] ?? null;

export function saveMovedConversation(sessionId: string, conversation: string): void {
  saveJson(KEY, [...load().filter(([id]) => id !== sessionId), [sessionId, conversation]].slice(-MAX));
}
