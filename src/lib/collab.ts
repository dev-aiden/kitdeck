import { invoke } from "./backend";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { modelArgs, type Role } from "./roles";
import type { UiLanguage } from "./settings";
import { isTauriRuntime } from "./tauri";

const STORAGE_KEY = "reynr.collab.v1";
/** The daemon accepts 8,000 characters; the rest of the message needs room too. */
const MAX_CONTEXT = 5_000;
const MAX_REQUEST = 2_500;

export type CollabAction =
  | { do: "send"; task: string; text: string }
  /** `cli` is a CLI or the name of a role. */
  | { do: "start"; cli: string; text: string; isolated?: boolean };

export interface HandedOver {
  id: number;
  from: string;
  from_title: string;
  to: string;
  to_title: string;
  by_user: boolean;
  text: string;
  state: "queued" | "working" | "done" | "closed";
  answer: string | null;
  at: number;
  ended: number | null;
}

export interface TeamBoard {
  requests: HandedOver[];
  notes: { id: number; author: string | null; text: string; at: number }[];
  /** Sessions that were told how to work with the others. */
  guided: string[];
}

export type BoardAction =
  | { do: "add_note"; text: string }
  | { do: "remove_note"; id: number }
  | { do: "cancel"; id: number };

export async function teamBoard(projectId: string, action?: BoardAction): Promise<TeamBoard> {
  if (!isTauriRuntime()) return { requests: [], notes: [], guided: [] };
  return invoke<TeamBoard>("team_board", { projectId, action: action ?? null });
}

export async function onBoardChanged(handler: (projectId: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("board-changed", (e) => handler(e.payload));
}

/** Projects whose agents may ask each other for work. */
export function loadCollabProjects(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function saveCollabProjects(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export async function setCollab(projectIds: string[], korean: boolean, roles: Role[]): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("set_collab", {
    projectIds,
    korean,
    roles: roles.map((r) => ({ name: r.name.trim(), cli: r.cli, args: modelArgs(r) })),
  });
}

export async function collabRequest(from: string, action: CollabAction): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("collab_request", { from, action });
}

/** The request, followed by the last answer of the task it comes from. */
export function withContext(lang: UiLanguage, request: string, title: string, answer: string | null): string {
  const text = request.trim().slice(0, MAX_REQUEST);
  if (!answer) return text;
  const clipped = answer.length > MAX_CONTEXT ? `${answer.slice(0, MAX_CONTEXT)}\n…` : answer;
  const heading = lang === "ko" ? `참고: "${title}" 작업의 마지막 답변` : `For context, the last answer of "${title}"`;
  return `${text}\n\n---\n${heading}\n\n${clipped}`;
}

/** What an agent needs to know to use the command, sent only when the user asks for it. */
export function collabGuide(lang: UiLanguage, windows: boolean): string {
  const cmd = windows ? "~/.reynr/bin/reynr.cmd task" : "~/.reynr/bin/reynr task";
  return lang === "ko"
    ? `이 프로젝트에서는 다른 AI 에이전트와 함께 일할 수 있습니다. 셸에서 \`${cmd} list\`로 누가 있는지, \`${cmd} read <id>\`로 그 답변을 볼 수 있고, \`${cmd} send <id> "요청"\`이나 \`${cmd} start <claude|codex|copilot|omp|역할 이름> "요청"\`으로 일을 맡길 수 있습니다. 모두가 알아야 할 결정은 \`${cmd} note "내용"\`으로 남기고 \`${cmd} notes\`로 읽습니다. 답변은 새 메시지로 자동으로 돌아오니 기다리지 마세요. 내가 시키거나 꼭 필요할 때만 쓰세요. 지금은 알겠다고만 답해 주세요.`
    : `You can work with the other AI agents in this project. In a shell, \`${cmd} list\` shows who is there, \`${cmd} read <id>\` shows their answers, and \`${cmd} send <id> "request"\` or \`${cmd} start <claude|codex|copilot|omp|role name> "request"\` hands over work. \`${cmd} note "text"\` saves a decision everyone should know, and \`${cmd} notes\` lists them. Answers come back on their own as a new message, so don't wait for them. Use this only when I ask or when it is really needed. For now, just confirm.`;
}
