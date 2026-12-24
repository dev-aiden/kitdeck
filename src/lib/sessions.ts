import { tr } from "./i18n";
import { folderNameFromPath, normalizePathKey, type Project } from "./projects";
import type { UiLanguage } from "./settings";
import type { AgentStatus, SessionMeta } from "./tauri";
import { savedTaskName } from "./taskNames";

// Stored in saved data and in running daemons, so it keeps the former app name.
const QUICK_FOLDER_KEY = "reynr.quickFolder.v1";

/** Where Quick Chat starts, or null for the home folder. */
export function loadQuickFolder(): string | null {
  try {
    return localStorage.getItem(QUICK_FOLDER_KEY) || null;
  } catch {
    return null;
  }
}

export function saveQuickFolder(path: string | null): void {
  try {
    localStorage.setItem(QUICK_FOLDER_KEY, path ?? "");
  } catch {
    // Ignore storage errors
  }
}

export const QUICK_CHAT_PROJECT_ID = "__kitdeck_quick_chat__";

export interface TerminalSession {
  id: string;
  projectId: string;
  title: string;
  /** Given by the user, shown instead of the title. */
  name?: string;
  cwd: string;
  command?: string;
  /** Extra arguments for this start only, e.g. to continue the last conversation. */
  args?: string[];
  /** Options that chose its model, used again when it is resumed. */
  modelArgs?: string[];
  initialInput?: string;
  detectedUrl?: string;
  worktreePath?: string;
  worktreeBranch?: string;
  reattached?: boolean;
  /** Counts how often it was started again under the same id. */
  run?: number;
  status: AgentStatus;
  statusMessage: string | null;
  /** When the session started waiting for the user (ms). */
  blockedSince?: number;
  /** When it finished without the user looking (ms). */
  unseenSince?: number;
  /** The CLI has reported its own status, so it does not have to be guessed. */
  statusKnown?: boolean;
}

/** A quick question can go to a project while its agent is not in the middle of something. */
export const canMove = (s: TerminalSession): boolean =>
  s.projectId === QUICK_CHAT_PROJECT_ID && (!s.command || (s.status !== "working" && s.status !== "blocked"));

export const STATUS_BADGE: Record<
  AgentStatus,
  { label: string; dot: string; badge: string }
> = {
  blocked: {
    label: "확인 필요",
    dot: "bg-amber-400 animate-pulse",
    badge: "text-amber-300 font-medium",
  },
  working: {
    label: "작업 중",
    dot: "bg-sky-400 animate-pulse",
    badge: "text-sky-300",
  },
  done: {
    label: "완료",
    dot: "bg-emerald-400",
    badge: "text-emerald-300",
  },
  idle: {
    label: "대기",
    dot: "bg-zinc-500",
    badge: "text-zinc-500",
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
      name: savedTaskName(meta.session_id),
      cwd: meta.cwd,
      command: meta.command ?? undefined,
      modelArgs: meta.model_args,
      detectedUrl: meta.detected_url ?? undefined,
      status,
      blockedSince: status === "blocked" ? Date.now() : undefined,
      statusKnown: meta.status?.source === "osc",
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
        meta.status?.message ?? meta.worktree_branch ?? null,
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
    case "copilot":
    case "omp":
      return [sharesFolder ? "--resume" : "--continue"];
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
