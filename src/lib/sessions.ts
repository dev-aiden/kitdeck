import type { AgentStatus } from "./tauri";

// Stored in saved data and in running daemons, so it keeps the former app name.
export const QUICK_CHAT_PROJECT_ID = "__kitdeck_quick_chat__";

export interface TerminalSession {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  command?: string;
  initialInput?: string;
  detectedUrl?: string;
  worktreePath?: string;
  worktreeBranch?: string;
  reattached?: boolean;
  changedFilesCount?: number;
  status: AgentStatus;
  statusMessage: string | null;
}

export const STATUS_BADGE: Record<
  AgentStatus,
  { label: string; dot: string; badge: string }
> = {
  blocked: {
    label: "확인 필요",
    dot: "bg-amber-400 animate-pulse",
    badge: "border-amber-500/60 text-amber-300",
  },
  working: {
    label: "작업 중",
    dot: "bg-blue-400 animate-pulse",
    badge: "border-blue-500/60 text-blue-300",
  },
  done: {
    label: "완료",
    dot: "bg-emerald-400",
    badge: "border-emerald-500/60 text-emerald-300",
  },
  idle: {
    label: "대기",
    dot: "bg-zinc-500",
    badge: "border-zinc-700 text-zinc-400",
  },
};
