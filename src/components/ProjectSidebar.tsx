import { t } from "../lib/i18n";
import type { Project } from "../lib/projects";
import { STATUS_BADGE, type TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import type { DetectedCli } from "../lib/tauri";

export interface ProjectSidebarProps {
  lang?: UiLanguage;
  projects: Project[];
  activeProjectId: string | null;
  sessions: TerminalSession[];
  activeSessionId: string | null;
  secondarySessionId: string | null;
  clis: DetectedCli[];
  onAddProject: () => void;
  onRemoveProject: (projectId: string) => void;
  onSelectProject: (projectId: string) => void;
  onSelectSession: (projectId: string, sessionId: string) => void;
  onCloseSession: (sessionId: string) => void;
  onOpenNewSession: (projectId: string) => void;
  onOpenProjectWindow: (projectId: string, projectName: string) => void;
  onOpenKitroom: () => void;
}

export function ProjectSidebar({
  lang = "ko",
  projects,
  activeProjectId,
  sessions,
  activeSessionId,
  secondarySessionId,
  clis,
  onAddProject,
  onRemoveProject,
  onSelectProject,
  onSelectSession,
  onCloseSession,
  onOpenNewSession,
  onOpenProjectWindow,
  onOpenKitroom,
}: ProjectSidebarProps) {
  const blockedSessions = sessions.filter((s) => s.status === "blocked");

  return (
    <aside className="w-64 shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col justify-between min-h-0">
      <div className="p-3 space-y-3 overflow-y-auto flex-1 min-h-0">
        {/* Global Attention Banner across all projects */}
        {blockedSessions.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const first = blockedSessions[0];
              onSelectSession(first.projectId, first.id);
            }}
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
                {blockedSessions[0].title}
                {blockedSessions[0].statusMessage ? ` · ${blockedSessions[0].statusMessage}` : ""}
              </p>
            </div>
            <span className="text-xs text-amber-300 shrink-0">→</span>
          </button>
        )}

        {/* Projects Header */}
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
            {t(lang, "projects")} ({projects.length})
          </span>
          <button
            type="button"
            onClick={onAddProject}
            className="text-xs text-blue-400 hover:underline"
          >
            {t(lang, "addFolder")}
          </button>
        </div>

        {/* 2-Level Project → Sessions Hierarchy */}
        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-3 space-y-2 text-center">
            <p className="text-xs text-zinc-400 leading-relaxed">
              {t(lang, "noProjectsHint")}
            </p>
            <button
              type="button"
              onClick={onAddProject}
              className="w-full py-1.5 px-2.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
            >
              {t(lang, "addFirstFolder")}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {projects.map((proj) => {
              const isExpanded = proj.id === activeProjectId;
              const projSessions = sessions.filter((s) => s.projectId === proj.id);
              const hasBlocked = projSessions.some((s) => s.status === "blocked");
              const hasWorking = projSessions.some((s) => s.status === "working");

              return (
                <div key={proj.id} className="space-y-1">
                  {/* Level 1: Project Row */}
                  <div
                    onClick={() => onSelectProject(proj.id)}
                    className={`group cursor-pointer flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md transition ${
                      isExpanded
                        ? "bg-zinc-800/80 text-zinc-100"
                        : "text-zinc-300 hover:bg-zinc-800/40"
                    }`}
                    title={proj.path}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] text-zinc-500 shrink-0">
                        {isExpanded ? "▼" : "▶"}
                      </span>
                      <span className="text-xs font-semibold truncate">{proj.name}</span>
                      {!isExpanded && hasBlocked && (
                        <span
                          className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"
                          title="확인 필요"
                        />
                      )}
                      {!isExpanded && !hasBlocked && hasWorking && (
                        <span
                          className="w-2 h-2 rounded-full bg-blue-400 animate-pulse shrink-0"
                          title="작업 중"
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {proj.branch && (
                        <span className="text-[11px] font-mono text-zinc-400 max-w-20 truncate">
                          {proj.branch}
                        </span>
                      )}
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
                        title="새 창으로 열기 (듀얼 모니터)"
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
                        title="목록에서 제거 (실제 폴더는 삭제되지 않음)"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {/* Level 2: Session Cards under Active Project */}
                  {isExpanded && (
                    <div className="pl-2.5 space-y-1">
                      {projSessions.map((s) => {
                        const meta = STATUS_BADGE[s.status];
                        const isActive = s.id === activeSessionId;
                        const isSecondary = s.id === secondarySessionId;
                        return (
                          <div
                            key={s.id}
                            onClick={() => onSelectSession(proj.id, s.id)}
                            className={`group cursor-pointer rounded-lg border p-2 transition ${
                              isActive
                                ? "bg-zinc-900 border-blue-500"
                                : isSecondary
                                  ? "bg-zinc-900/70 border-zinc-600"
                                  : "border-transparent hover:bg-zinc-900/60 hover:border-zinc-800"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                                <span className="text-xs font-medium truncate">{s.title}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span
                                  className={`text-[11px] px-1.5 py-0.5 rounded border ${meta.badge}`}
                                >
                                  {meta.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onCloseSession(s.id);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 px-1 text-xs text-zinc-500 hover:text-zinc-200 transition"
                                  title="세션 종료"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                            {(s.statusMessage || (s.changedFilesCount ?? 0) > 0) && (
                              <div className="flex items-center justify-between gap-1.5 mt-1 pl-4">
                                <div className="text-xs text-zinc-400 truncate">
                                  {s.statusMessage ?? ""}
                                </div>
                                {(s.changedFilesCount ?? 0) > 0 && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 font-mono shrink-0">
                                    Δ {s.changedFilesCount}개 변경
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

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
          title="자매 앱 Kitroom에서 에이전트·스킬·MCP·권한 설정 열기"
        >
          <span>{t(lang, "openKitroom")}</span>
          <span className="text-zinc-500">↗</span>
        </button>
      </div>
    </aside>
  );
}
