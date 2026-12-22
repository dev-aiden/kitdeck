import { tr } from "./i18n";
import { folderNameFromPath, normalizePathKey, type Project } from "./projects";
import type { UiLanguage } from "./settings";
import type { AgentStatus, SessionMeta } from "./tauri";

// Stored in saved data and in running daemons, so it keeps the former app name.
export const QUICK_CHAT_PROJECT_ID = "__kitdeck_quick_chat__";

export interface TerminalSession {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  command?: string;
  /** Extra arguments for this start only, e.g. to continue the last conversation. */
  args?: string[];
  initialInput?: string;
  detectedUrl?: string;
  worktreePath?: string;
  worktreeBranch?: string;
  reattached?: boolean;
  changedFilesCount?: number;
  status: AgentStatus;
  statusMessage: string | null;
  /** When the session started waiting for the user (ms). */
  blockedSince?: number;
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

/** Turn the daemon's session records into sessions, adding a project for folders not listed yet. */
export function sessionsFromMetas(
  metas: SessionMeta[],
  projects: Project[],
  lang: UiLanguage
): { sessions: TerminalSession[]; newProjects: Project[] } {
  const newProjects: Project[] = [];
  const sessions = metas.map((meta): TerminalSession => {
    const status = meta.status?.status ?? "idle";
    const base = {
      id: meta.session_id,
      cwd: meta.cwd,
      command: meta.command ?? undefined,
      detectedUrl: meta.detected_url ?? undefined,
      status,
      blockedSince: status === "blocked" ? Date.now() : undefined,
    };
    if (meta.project_id === QUICK_CHAT_PROJECT_ID) {
      return {
        ...base,
        projectId: QUICK_CHAT_PROJECT_ID,
        title: meta.title || "Quick Chat",
        statusMessage: meta.status?.message ?? null,
      };
    }

    const known = [...projects, ...newProjects];
    let project =
      known.find((p) => p.id === meta.project_id) ??
      known.find((p) => normalizePathKey(p.path) === normalizePathKey(meta.cwd));
    if (!project) {
      project = {
        id: meta.project_id || `proj-daemon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: folderNameFromPath(meta.cwd),
        path: meta.cwd,
        branch: null,
        isGitRepo: false,
      };
      newProjects.push(project);
    }
    return {
      ...base,
      projectId: project.id,
      title: meta.title || tr(lang, "터미널", "Terminal"),
      worktreePath: meta.worktree_path ?? undefined,
      worktreeBranch: meta.worktree_branch ?? undefined,
      statusMessage:
        meta.status?.message ?? (meta.worktree_branch ? `🌿 ${meta.worktree_branch}` : null),
    };
  });
  return { sessions, newProjects };
}

/**
 * Arguments that bring back the CLI's previous conversation. When several sessions of the same
 * CLI share a folder, "most recent" would open one conversation twice, so the CLI's own picker
 * is shown instead.
 */
export function resumeArgs(command: string | undefined, sharesFolder: boolean): string[] {
  switch (command) {
    case "claude":
      return [sharesFolder ? "--resume" : "--continue"];
    case "codex":
      return sharesFolder ? ["resume"] : ["resume", "--last"];
    default:
      return [];
  }
}

/** Prepare interrupted sessions to start again in their folders. */
export function withResumeArgs(
  resumed: TerminalSession[],
  running: TerminalSession[]
): TerminalSession[] {
  const all = [...running, ...resumed];
  return resumed.map((s) => ({
    ...s,
    args: resumeArgs(
      s.command,
      all.some((o) => o.id !== s.id && o.command === s.command && o.cwd === s.cwd)
    ),
  }));
}

/** Sessions waiting for the user, longest wait first. */
export function waitingSessions(sessions: TerminalSession[]): TerminalSession[] {
  return sessions
    .filter((s) => s.status === "blocked")
    .sort((a, b) => (a.blockedSince ?? 0) - (b.blockedSince ?? 0));
}

/** The next waiting session to look at, moving on from the one already open. */
export function nextWaitingSession(
  sessions: TerminalSession[],
  currentId: string | null
): TerminalSession | null {
  const waiting = waitingSessions(sessions);
  const at = waiting.findIndex((s) => s.id === currentId);
  return waiting[(at + 1) % waiting.length] ?? null;
}
