import { useEffect, useState } from "react";
import { FolderIcon, SessionKindIcon } from "./Icons";
import { displaySessionTitle, statusLabel, t } from "../lib/i18n";
import { folderNameFromPath, type Project } from "../lib/projects";
import {
  QUICK_CHAT_PROJECT_ID,
  STATUS_BADGE,
  waitingSessions,
  type TerminalSession,
} from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import type { DetectedCli, SessionMeta } from "../lib/tauri";

export interface ProjectSidebarProps {
  lang?: UiLanguage;
  width?: number;
  projects: Project[];
  activeProjectId: string | null;
  sessions: TerminalSession[];
  interrupted: SessionMeta[];
  nextWaitingShortcut: string;
  activeSessionId: string | null;
  secondarySessionId: string | null;
  clis: DetectedCli[];
  onAddProject: () => void;
  onRemoveProject: (projectId: string) => void;
  onSelectProject: (projectId: string) => void;
  onSelectSession: (projectId: string, sessionId: string) => void;
  onNextWaiting: () => void;
  onResumeInterrupted: (sessionIds: string[]) => void;
  onDismissInterrupted: () => void;
  onCloseSession: (sessionId: string) => void;
  onOpenNewSession: (projectId: string) => void;
  onLaunchQuickChat: (title: string, command?: string) => void;
  onOpenProjectWindow: (projectId: string, projectName: string) => void;
  onOpenKitroom: () => void;
}

export function ProjectSidebar({
  lang = "ko",
  width = 256,
  projects,
  activeProjectId,
  sessions,
  interrupted,
  nextWaitingShortcut,
  activeSessionId,
  secondarySessionId,
  clis,
  onAddProject,
  onRemoveProject,
  onSelectProject,
  onSelectSession,
  onNextWaiting,
  onResumeInterrupted,
  onDismissInterrupted,
  onCloseSession,
  onOpenNewSession,
  onLaunchQuickChat,
  onOpenProjectWindow,
  onOpenKitroom,
}: ProjectSidebarProps) {
  const isKo = lang === "ko";
  const blockedSessions = waitingSessions(sessions);
  const quickChatSessions = sessions.filter((s) => s.projectId === QUICK_CHAT_PROJECT_ID);

  // Multi-expand state: all projects start expanded so users can monitor multiple projects at once.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(projects.map((p) => p.id))
  );
  const [knownProjectIds, setKnownProjectIds] = useState<Set<string>>(
    () => new Set(projects.map((p) => p.id))
  );

  // Auto-expand newly added projects without collapsing ones the user toggled.
  useEffect(() => {
    const newlyAdded = projects.filter((p) => !knownProjectIds.has(p.id));
    if (newlyAdded.length === 0) return;
    setKnownProjectIds((prev) => {
      const next = new Set(prev);
      newlyAdded.forEach((p) => next.add(p.id));
      return next;
    });
    setExpandedIds((prev) => {
      const next = new Set(prev);
      newlyAdded.forEach((p) => next.add(p.id));
      return next;
    });
  }, [projects, knownProjectIds]);

  const toggleExpand = (projectId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });
  };

  const allExpanded = projects.length > 0 && projects.every((p) => expandedIds.has(p.id));

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");

  const renderSessionCard = (s: TerminalSession, projectId: string) => {
    const meta = STATUS_BADGE[s.status];
    const isActive = s.id === activeSessionId;
    const isSecondary = s.id === secondarySessionId;
    return (
      <div
        key={s.id}
        onClick={() => onSelectSession(projectId, s.id)}
        className={`group cursor-pointer rounded-lg border p-2 transition ${
          isActive
            ? "bg-zinc-900 border-blue-500"
            : isSecondary
              ? "bg-zinc-900/70 border-zinc-600"
              : "border-transparent hover:bg-zinc-900/60 hover:border-zinc-800"
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} />
            <SessionKindIcon
              command={s.command}
              title={s.title}
              hasWorktree={Boolean(s.worktreePath)}
            />
            <span
              className="text-xs font-medium truncate"
              title={
                s.worktreeBranch
                  ? `${displaySessionTitle(lang, s.title)} (${s.worktreeBranch})`
                  : displaySessionTitle(lang, s.title)
              }
            >
              {displaySessionTitle(lang, s.title)}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className={`text-[11px] px-1.5 py-0.5 rounded border ${meta.badge}`}>
              {statusLabel(lang, s.status)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCloseSession(s.id);
              }}
              className="opacity-0 group-hover:opacity-100 px-1 text-xs text-zinc-500 hover:text-zinc-200 transition"
              title={isKo ? "세션 종료" : "Close session"}
            >
              ✕
            </button>
          </div>
        </div>
        {(s.statusMessage || (s.changedFilesCount ?? 0) > 0) && (
          <div className="flex items-center justify-between gap-1.5 mt-1 pl-4">
            <div className="text-xs text-zinc-400 truncate">{s.statusMessage ?? ""}</div>
            {(s.changedFilesCount ?? 0) > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 font-mono shrink-0">
                Δ {s.changedFilesCount}
                {isKo ? t(lang, "changedFilesBadge") : ` ${t(lang, "changedFilesBadge")}`}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="reynr-chrome text-zinc-100 shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col justify-between min-h-0"
    >
      <div className="p-3 space-y-3 overflow-y-auto flex-1 min-h-0">
        {/* Global Attention Banner across all projects */}
        {blockedSessions.length > 0 && (
          <button
            type="button"
            onClick={onNextWaiting}
            title={
              isKo
                ? `가장 오래 기다린 작업부터 열기 (${nextWaitingShortcut})`
                : `Open the longest-waiting agent first (${nextWaitingShortcut})`
            }
            className="w-full text-left p-2.5 rounded-lg border border-amber-500/60 bg-amber-950/30 hover:bg-amber-950/50 transition flex items-start justify-between gap-2"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                <span>
                  {t(lang, "waitingAgents")} ({blockedSessions.length})
                </span>
              </div>
              <p className="text-xs text-zinc-300 truncate">
                {displaySessionTitle(lang, blockedSessions[0].title)}
                {blockedSessions[0].statusMessage ? ` · ${blockedSessions[0].statusMessage}` : ""}
              </p>
            </div>
            <span className="text-xs text-amber-300 shrink-0">→</span>
          </button>
        )}

        {/* Sessions cut off by a reboot, resumed only when the user asks */}
        {interrupted.length > 0 && (
          <section className="p-2.5 rounded-lg border border-blue-500/50 bg-blue-950/20 space-y-2">
            <p className="text-xs font-semibold text-blue-300">
              {isKo
                ? `중단된 작업 ${interrupted.length}개`
                : `${interrupted.length} interrupted session${interrupted.length > 1 ? "s" : ""}`}
            </p>
            <ul className="space-y-0.5 max-h-40 overflow-y-auto">
              {interrupted.map((m) => (
                <li key={m.session_id}>
                  <button
                    type="button"
                    onClick={() => onResumeInterrupted([m.session_id])}
                    title={`${m.command ?? (isKo ? "셸" : "Shell")} · ${m.cwd}`}
                    className="w-full px-1.5 py-1 rounded flex items-center gap-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 transition"
                  >
                    <SessionKindIcon command={m.command ?? undefined} title={m.title} />
                    <span className="truncate flex-1">{displaySessionTitle(lang, m.title)}</span>
                    <span className="text-[11px] text-zinc-500 truncate max-w-[40%]">
                      {folderNameFromPath(m.cwd)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onResumeInterrupted(interrupted.map((m) => m.session_id))}
                className="flex-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
              >
                {isKo ? "모두 이어하기" : "Resume all"}
              </button>
              <button
                type="button"
                onClick={onDismissInterrupted}
                className="px-2 py-1 rounded text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
              >
                {isKo ? "목록 지우기" : "Dismiss"}
              </button>
            </div>
          </section>
        )}

        {/* Quick Chat (Project-less 1-click AI Q&A) */}
        <div
          className={`rounded-lg border p-2 space-y-1.5 transition ${
            activeProjectId === QUICK_CHAT_PROJECT_ID
              ? "border-blue-500/60 bg-blue-950/20"
              : "border-zinc-800 bg-zinc-950/40"
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => onSelectProject(QUICK_CHAT_PROJECT_ID)}
              className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200 hover:text-white truncate"
            >
              <span>💬</span>
              <span>{t(lang, "quickChat")}</span>
              {quickChatSessions.length > 0 && (
                <span className="text-[10px] px-1.5 rounded-full bg-zinc-800 text-zinc-300">
                  {quickChatSessions.length}
                </span>
              )}
            </button>
          </div>
          <div className="flex items-center gap-1">
              {/* Claude·Codex·셸을 항상 같은 자리에 보여 준다. 설치되지 않은 CLI 는 흐리게 두고 설치 방법을 알려 준다. */}
              {[
                { cli: claude, label: "Claude", install: "npm i -g @anthropic-ai/claude-code" },
                { cli: codex, label: "Codex", install: "npm i -g @openai/codex" },
              ].map(({ cli, label, install }) => {
                const installed = Boolean(cli?.installed);
                return (
                  <button
                    key={label}
                    type="button"
                    aria-disabled={!installed}
                    onClick={() => {
                      if (installed && cli) onLaunchQuickChat(label, cli.command);
                    }}
                    className={`flex-1 px-1.5 py-1 rounded border border-zinc-700 text-[11px] transition ${
                      installed
                        ? "text-zinc-200 hover:border-blue-500 hover:text-white"
                        : "text-zinc-500 opacity-50 cursor-help"
                    }`}
                    title={
                      installed
                        ? isKo
                          ? `프로젝트 없이 ${label} 빠른 질문 시작`
                          : `Start Quick Chat with ${label}`
                        : isKo
                          ? `${label} 이(가) 설치되어 있지 않습니다. 터미널에서 설치: ${install}`
                          : `${label} is not installed. Install it with: ${install}`
                    }
                  >
                    + {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onLaunchQuickChat(t(lang, "plainShell"))}
                className="flex-1 px-1.5 py-1 rounded border border-zinc-700 hover:border-blue-500 text-[11px] text-zinc-200 hover:text-white transition"
                title={isKo ? "프로젝트 없이 일반 셸 열기" : "Open a plain shell without a project"}
              >
                {t(lang, "quickChatShell")}
              </button>
          </div>

          {quickChatSessions.length > 0 ? (
            <div className="space-y-1">
              {quickChatSessions.map((s) => renderSessionCard(s, QUICK_CHAT_PROJECT_ID))}
            </div>
          ) : (
            <div className="text-[11px] text-zinc-500">{t(lang, "quickChatDesc")}</div>
          )}
        </div>

        {/* Projects Header */}
        <div className="flex items-center justify-between px-1 gap-1">
          <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider truncate">
            {t(lang, "projects")} ({projects.length})
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {projects.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  if (allExpanded) {
                    setExpandedIds(new Set());
                  } else {
                    setExpandedIds(new Set(projects.map((p) => p.id)));
                  }
                }}
                className="text-[11px] text-zinc-500 hover:text-zinc-200 transition"
                title={allExpanded ? t(lang, "collapseAll") : t(lang, "expandAll")}
              >
                {allExpanded ? "⊟" : "⊞"}
              </button>
            )}
            <button
              type="button"
              onClick={onAddProject}
              className="text-xs text-blue-400 hover:underline"
            >
              {t(lang, "addFolder")}
            </button>
          </div>
        </div>

        {/* 2-Level Project → Sessions Hierarchy (Multi-expand supported) */}
        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-3 space-y-2 text-center">
            <p className="text-xs text-zinc-400 leading-relaxed">{t(lang, "noProjectsHint")}</p>
            <button
              type="button"
              onClick={onAddProject}
              className="w-full py-1.5 px-2.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
            >
              {t(lang, "addFirstFolder")}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {projects.map((proj) => {
              const isSelectedProject = proj.id === activeProjectId;
              const isExpanded = expandedIds.has(proj.id);
              const projSessions = sessions.filter((s) => s.projectId === proj.id);
              const hasBlocked = projSessions.some((s) => s.status === "blocked");
              const hasWorking = projSessions.some((s) => s.status === "working");

              return (
                <div key={proj.id} className="space-y-1">
                  {/* Level 1: Project Row */}
                  <div
                    onClick={() => {
                      onSelectProject(proj.id);
                      if (!isExpanded) toggleExpand(proj.id);
                    }}
                    className={`group cursor-pointer flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md transition ${
                      isSelectedProject
                        ? "bg-zinc-800/90 text-zinc-100 ring-1 ring-blue-500/40"
                        : "text-zinc-300 hover:bg-zinc-800/40"
                    }`}
                    title={proj.path}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(proj.id);
                        }}
                        className="text-[10px] text-zinc-500 hover:text-zinc-200 px-0.5 shrink-0"
                        title={
                          isExpanded
                            ? isKo
                              ? "접기"
                              : "Collapse"
                            : isKo
                              ? "펼치기"
                              : "Expand"
                        }
                      >
                        {isExpanded ? "▼" : "▶"}
                      </button>
                      <FolderIcon open={isExpanded} isGit={proj.isGitRepo} />
                      <div className="min-w-0 flex flex-col">
                        <span className="text-xs font-semibold truncate">{proj.name}</span>
                        {proj.branch && (
                          <span
                            className="text-[11px] font-mono text-zinc-400 break-all leading-tight"
                            title={proj.branch}
                          >
                            {proj.branch}
                          </span>
                        )}
                      </div>
                      {!isExpanded && hasBlocked && (
                        <span
                          className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"
                          title={t(lang, "statusBlocked")}
                        />
                      )}
                      {!isExpanded && !hasBlocked && hasWorking && (
                        <span
                          className="w-2 h-2 rounded-full bg-blue-400 animate-pulse shrink-0"
                          title={t(lang, "statusWorking")}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isExpanded && projSessions.length > 0 && (
                        <span className="text-[11px] px-1.5 rounded-full bg-zinc-800 text-zinc-400">
                          {projSessions.length}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProjectWindow(proj.id, proj.name);
                        }}
                        className="opacity-0 group-hover:opacity-100 px-1 text-xs text-zinc-500 hover:text-zinc-200 transition"
                        title={isKo ? "새 창으로 열기 (듀얼 모니터)" : "Open in new window"}
                      >
                        ⧉
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveProject(proj.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 px-1 text-xs text-zinc-500 hover:text-zinc-200 transition"
                        title={
                          isKo
                            ? "목록에서 제거 (실제 폴더는 삭제되지 않음)"
                            : "Remove from list (folder is not deleted)"
                        }
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {/* Level 2: Session Cards */}
                  {isExpanded && (
                    <div className="pl-2.5 space-y-1">
                      {projSessions.map((s) => renderSessionCard(s, proj.id))}

                      <button
                        type="button"
                        onClick={() => onOpenNewSession(proj.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg border border-dashed border-zinc-800 hover:border-blue-500 text-xs text-zinc-400 hover:text-zinc-100 transition"
                      >
                        {t(lang, "startNewTask")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: Detected CLIs + Kitroom Integration */}
      <div className="p-3 border-t border-zinc-800 space-y-2.5 shrink-0">
        <div className="space-y-1.5">
          <div className="text-xs text-zinc-500">{t(lang, "detectedTools")}</div>
          <div className="flex flex-wrap gap-1.5">
            {clis.map((cli) => (
              <span
                key={cli.id}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-xs"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    cli.installed ? "bg-emerald-400" : "bg-zinc-500"
                  }`}
                />
                {cli.name}
              </span>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenKitroom}
          className="w-full py-1.5 px-2.5 rounded-md border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 text-xs text-zinc-300 hover:text-zinc-100 flex items-center justify-between transition"
          title={
            isKo
              ? "자매 앱 Kitroom에서 에이전트·스킬·MCP·권한 설정 열기"
              : "Open Kitroom to manage agents, skills, MCP, and permissions"
          }
        >
          <span>{t(lang, "openKitroom")}</span>
          <span className="text-zinc-500">↗</span>
        </button>
      </div>
    </aside>
  );
}
