import { useEffect, useState } from "react";
import { ChevronIcon, LineIcon, SessionKindIcon, StatusMark } from "./Icons";
import { displaySessionTitle, t } from "../lib/i18n";
import { folderNameFromPath, type Project } from "../lib/projects";
import {
  QUICK_CHAT_PROJECT_ID,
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
  newTaskShortcut: string;
  notificationsEnabled: boolean;
  onNewTask: () => void;
  onToggleNotifications: () => void;
  onOpenSettings: () => void;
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
  newTaskShortcut,
  notificationsEnabled,
  onNewTask,
  onToggleNotifications,
  onOpenSettings,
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

  const anyExpanded = projects.some((p) => expandedIds.has(p.id));

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");

  const renderSessionCard = (s: TerminalSession, projectId: string) => {
    const name = displaySessionTitle(lang, s.title);
    const changed = s.changedFilesCount ?? 0;
    return (
      <div
        key={s.id}
        className={`group relative rounded-lg transition ${
          s.id === activeSessionId
            ? "bg-raised"
            : s.id === secondarySessionId
              ? "bg-raised/50"
              : "hover:bg-raised/50"
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectSession(projectId, s.id)}
          aria-current={s.id === activeSessionId || undefined}
          title={s.worktreeBranch ? `${name} (${s.worktreeBranch})` : name}
          className="w-full px-2.5 py-2 text-left"
        >
          <span className="flex items-center gap-2 min-w-0">
            <SessionKindIcon command={s.command} title={s.title} hasWorktree={Boolean(s.worktreePath)} />
            <span className="flex-1 text-[13px] truncate">{name}</span>
            <span className="flex items-center gap-1.5 transition group-hover:opacity-0">
              {changed > 0 && (
                <span className="text-[11px] text-zinc-500" title={`${changed} ${t(lang, "changedFilesBadge")}`}>
                  {changed}
                </span>
              )}
              <StatusMark status={s.status} lang={lang} />
            </span>
          </span>
          {s.statusMessage && (
            <span className="block mt-0.5 pl-[22px] text-xs text-zinc-500 truncate">{s.statusMessage}</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => onCloseSession(s.id)}
          className="absolute right-1.5 top-1.5 w-6 h-6 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100 transition"
          title={isKo ? "세션 종료" : "Close session"}
          aria-label={isKo ? `${name} 세션 종료` : `Close ${name}`}
        >
          <LineIcon name="close" />
        </button>
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="reynr-side text-zinc-100 min-w-[190px] flex flex-col min-h-0"
    >
      <div className="px-1.5 pt-1 pb-3">
        <button
          type="button"
          onClick={onNewTask}
          title={`${t(lang, "newTask")} (${newTaskShortcut})`}
          className="w-full h-9 px-2.5 rounded-lg bg-raised hover:bg-zinc-700/70 flex items-center gap-2 text-[13px] font-medium text-zinc-100 transition"
        >
          <LineIcon name="plus" className="w-4 h-4 text-blue-300" />
          <span className="flex-1 text-left">{t(lang, "newTask")}</span>
          <span className="text-[11px] font-normal text-zinc-500">{newTaskShortcut}</span>
        </button>
      </div>
      <div className="px-1.5 pb-3 space-y-4 overflow-y-auto flex-1 min-h-0">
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
            className="w-full text-left p-2.5 rounded-lg bg-amber-950/70 hover:bg-amber-950 transition flex items-start justify-between gap-2"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                <span>
                  {t(lang, "waitingAgents")} ({blockedSessions.length})
                </span>
              </div>
              <p className="text-xs text-zinc-300 truncate">
                {displaySessionTitle(lang, blockedSessions[0].title)}
                {blockedSessions[0].statusMessage ? ` · ${blockedSessions[0].statusMessage}` : ""}
              </p>
            </div>
            <span className="text-amber-300 shrink-0 mt-0.5">
              <LineIcon name="arrowRight" />
            </span>
          </button>
        )}

        {/* Sessions cut off by a reboot, resumed only when the user asks */}
        {interrupted.length > 0 && (
          <section className="p-2.5 rounded-lg bg-blue-950/60 space-y-2">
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
                    className="w-full px-1.5 py-1 rounded flex items-center gap-1.5 text-left text-xs text-zinc-200 hover:bg-raised transition"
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
                className="px-2 py-1 rounded text-xs text-zinc-400 hover:text-zinc-100 hover:bg-raised transition"
              >
                {isKo ? "목록 지우기" : "Dismiss"}
              </button>
            </div>
          </section>
        )}

        {/* Quick questions without a project. A CLI that is not installed says how to install it. */}
        <section>
          <div className="flex items-center gap-0.5 mb-1">
            <button
              type="button"
              onClick={() => onSelectProject(QUICK_CHAT_PROJECT_ID)}
              title={t(lang, "quickChatDesc")}
              className={`flex-1 min-w-0 h-7 px-2.5 rounded-lg text-left text-xs font-medium truncate hover:text-zinc-200 transition ${
                activeProjectId === QUICK_CHAT_PROJECT_ID ? "text-zinc-200" : "text-zinc-500"
              }`}
            >
              {t(lang, "quickChat")}
            </button>
            {[
              { cli: claude, id: "claude", label: "Claude", install: "npm i -g @anthropic-ai/claude-code" },
              { cli: codex, id: "codex", label: "Codex", install: "npm i -g @openai/codex" },
            ].map(({ cli, id, label, install }) => {
              const installed = Boolean(cli?.installed);
              const hint = installed
                ? isKo
                  ? `${label}에게 바로 질문`
                  : `Ask ${label}`
                : isKo
                  ? `${label} 미설치. 터미널에서 설치: ${install}`
                  : `${label} is not installed. Install it with: ${install}`;
              return (
                <button
                  key={id}
                  type="button"
                  aria-disabled={!installed}
                  aria-label={hint}
                  title={hint}
                  onClick={() => {
                    if (installed && cli) onLaunchQuickChat(label, cli.command);
                  }}
                  className={`reynr-icon-btn ${installed ? "" : "opacity-40"}`}
                >
                  <SessionKindIcon command={id} />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onLaunchQuickChat(t(lang, "plainShell"))}
              className="reynr-icon-btn"
              aria-label={isKo ? "프로젝트 없이 셸 열기" : "Open a shell without a project"}
              title={isKo ? "프로젝트 없이 셸 열기" : "Open a shell without a project"}
            >
              <SessionKindIcon />
            </button>
          </div>
          <div className="space-y-0.5">
            {quickChatSessions.map((s) => renderSessionCard(s, QUICK_CHAT_PROJECT_ID))}
          </div>
        </section>

        {/* Projects Header */}
        <div className="flex items-center justify-between gap-1 !mb-1">
          <button
            type="button"
            disabled={projects.length === 0}
            aria-expanded={anyExpanded}
            onClick={() => setExpandedIds(new Set(anyExpanded ? [] : projects.map((p) => p.id)))}
            title={anyExpanded ? t(lang, "collapseAll") : t(lang, "expandAll")}
            className="min-w-0 h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium text-zinc-500 enabled:hover:text-zinc-200 enabled:hover:bg-raised/50 transition"
          >
            <span className="truncate">{t(lang, "projects")}</span>
            {projects.length > 0 && <ChevronIcon open={anyExpanded} />}
          </button>
          <button
            type="button"
            onClick={onAddProject}
            title={t(lang, "addFolder")}
            aria-label={t(lang, "addFolder")}
            className="reynr-icon-btn shrink-0"
          >
            <LineIcon name="folderPlus" className="w-4 h-4" />
          </button>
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
                        ? "text-zinc-100"
                        : "text-zinc-300 hover:bg-raised/40"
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
                        <ChevronIcon open={isExpanded} />
                      </button>
                      <div className="min-w-0 flex flex-col">
                        <span className="text-[13px] font-medium truncate">{proj.name}</span>
                        {proj.branch && (
                          <span
                            className="text-[11px] text-zinc-500 break-all leading-tight"
                            title={proj.branch}
                          >
                            {proj.branch}
                          </span>
                        )}
                      </div>
                      {!isExpanded && hasBlocked && (
                        <span
                          className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                          title={t(lang, "statusBlocked")}
                        />
                      )}
                      {!isExpanded && !hasBlocked && hasWorking && (
                        <span
                          className="w-2 h-2 rounded-full bg-sky-400 shrink-0"
                          title={t(lang, "statusWorking")}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {!isExpanded && projSessions.length > 0 && (
                        <span className="text-[11px] px-1 text-zinc-500">{projSessions.length}</span>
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
                        <LineIcon name="window" />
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
                        <LineIcon name="close" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenNewSession(proj.id);
                        }}
                        className={`px-1 text-zinc-500 hover:text-zinc-100 focus-visible:opacity-100 transition ${
                          isSelectedProject ? "" : "opacity-0 group-hover:opacity-100"
                        }`}
                        title={t(lang, "startNewTask")}
                        aria-label={`${proj.name}: ${t(lang, "startNewTask")}`}
                      >
                        <LineIcon name="plus" />
                      </button>
                    </div>
                  </div>

                  {/* Level 2: Session Cards */}
                  {isExpanded && (
                    <div className="pl-3 space-y-0.5">
                      {projSessions.map((s) => renderSessionCard(s, proj.id))}

                      {projSessions.length === 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenNewSession(proj.id)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-raised/50 text-xs text-zinc-500 hover:text-zinc-100 transition"
                        >
                          {t(lang, "startNewTask")}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="px-1.5 py-1 flex items-center gap-0.5 shrink-0">
        <button type="button" onClick={onOpenSettings} className="reynr-icon-btn flex-1 !justify-start">
          <LineIcon name="sliders" />
          {isKo ? "설정" : "Settings"}
        </button>
        <button
          type="button"
          onClick={onToggleNotifications}
          className="reynr-icon-btn"
          aria-pressed={notificationsEnabled}
          title={
            notificationsEnabled
              ? isKo
                ? "알림 켜짐 (눌러서 끄기)"
                : "Notifications on (click to turn off)"
              : isKo
                ? "알림 꺼짐 (눌러서 켜기)"
                : "Notifications off (click to turn on)"
          }
        >
          <LineIcon name={notificationsEnabled ? "bell" : "bellOff"} />
        </button>
      </div>
    </aside>
  );
}
