import logoUrl from "./assets/reynr-logo.png";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandPalette, type CommandPaletteItem } from "./components/CommandPalette";
import { SessionKindIcon } from "./components/Icons";
import { GitSafetyPanel } from "./components/GitSafetyPanel";
import { LocalPreviewPanel } from "./components/LocalPreviewPanel";
import {
  NewSessionModal,
  type LaunchOptions,
  type PresetLaunchSpec,
} from "./components/NewSessionModal";
import { ProjectExplorerPanel } from "./components/ProjectExplorerPanel";
import { ProjectSidebar } from "./components/ProjectSidebar";
import { QuickPromptsBar } from "./components/QuickPromptsBar";
import { SettingsModal } from "./components/SettingsModal";
import { TerminalPane } from "./components/TerminalPane";
import {
  folderNameFromPath,
  loadActiveProjectId,
  loadSavedProjects,
  normalizePathKey,
  saveActiveProjectId,
  saveProjects,
  type Project,
} from "./lib/projects";
import { displaySessionTitle, statusLabel, t, tr } from "./lib/i18n";
import { loadCustomPresets, saveCustomPresets, type CustomPreset } from "./lib/presets";
import { loadQuickPrompts, saveQuickPrompts, type QuickPrompt } from "./lib/prompts";
import {
  nextWaitingSession,
  QUICK_CHAT_PROJECT_ID,
  sessionsFromMetas,
  STATUS_BADGE,
  withResumeArgs,
  type TerminalSession,
} from "./lib/sessions";
import {
  loadSettings,
  resolveTerminalFontCss,
  resolveTheme,
  saveSettings,
  type AppSettings,
} from "./lib/settings";
import {
  createGitCheckpoint,
  createGitWorktree,
  detectClis,
  getDefaultCwd,
  getGitStatus,
  isMacOS,
  killSession,
  listInterruptedSessions,
  listSessions,
  mergeGitWorktree,
  onMenuCloseTab,
  openExternalUrl,
  openInKitroom,
  openProjectWindow,
  pickProjectDirectory,
  removeGitWorktree,
  sendOsNotification,
  shutdownDaemon,
  submitPrompt,
  takeInterruptedSessions,
  type DetectedCli,
  type SessionMeta,
  type StatusUpdate,
} from "./lib/tauri";
import { checkForReleaseUpdate, type UpdateInfo } from "./lib/update";

interface InAppToast {
  id: string;
  projectId: string;
  sessionId: string;
  title: string;
  body: string;
  kind: "blocked" | "done";
}

const NOTIFY_STORAGE_KEY = "reynr.notifications.v1";
const LEFT_WIDTH_KEY = "reynr.panel.leftWidth.v1";
const RIGHT_WIDTH_KEY = "reynr.panel.rightWidth.v1";
const DEFAULT_LEFT_WIDTH = 256;
const DEFAULT_RIGHT_WIDTH = 360;
const MIN_LEFT_WIDTH = 190;
const MAX_LEFT_WIDTH = 460;
const MIN_RIGHT_WIDTH = 260;
const MAX_RIGHT_WIDTH = 680;

function loadPanelWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(parsed)) return Math.min(max, Math.max(min, parsed));
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

export default function App() {
  const [clis, setClis] = useState<DetectedCli[]>([]);
  const [projects, setProjects] = useState<Project[]>(() => loadSavedProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    const saved = loadSavedProjects();
    const urlProject =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("project")
        : null;
    if (urlProject && saved.some((p) => p.id === urlProject)) return urlProject;
    const lastId = loadActiveProjectId();
    if (lastId && saved.some((p) => p.id === lastId)) return lastId;
    return saved[0]?.id ?? null;
  });

  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const sessionsRef = useRef<TerminalSession[]>(sessions);
  sessionsRef.current = sessions;
  const [interrupted, setInterrupted] = useState<SessionMeta[]>([]);
  const [activeSessionByProject, setActiveSessionByProject] = useState<Record<string, string>>({});
  const [secondarySessionByProject, setSecondarySessionByProject] = useState<
    Record<string, string | null>
  >({});

  const [splitOpen, setSplitOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<"explorer" | "git" | "preview">("explorer");
  const [leftWidth, setLeftWidth] = useState<number>(() =>
    loadPanelWidth(LEFT_WIDTH_KEY, DEFAULT_LEFT_WIDTH, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH)
  );
  const [rightWidth, setRightWidth] = useState<number>(() =>
    loadPanelWidth(RIGHT_WIDTH_KEY, DEFAULT_RIGHT_WIDTH, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH)
  );
  const [resizingSide, setResizingSide] = useState<"left" | "right" | null>(null);
  const [previewUrlByProject, setPreviewUrlByProject] = useState<Record<string, string>>({});
  const [changedCount, setChangedCount] = useState(0);
  const [gitRefreshTick, setGitRefreshTick] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 콜백 안에서도 지금 언어를 쓰도록 ref 로 들고 있는다.
  const langRef = useRef(settings.language);
  langRef.current = settings.language;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickPrompts, setQuickPrompts] = useState<QuickPrompt[]>(() => loadQuickPrompts());
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadCustomPresets());
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [modalProjectId, setModalProjectId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LEFT_WIDTH_KEY, String(leftWidth));
    } catch {
      // Ignore storage errors
    }
  }, [leftWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_WIDTH_KEY, String(rightWidth));
    } catch {
      // Ignore storage errors
    }
  }, [rightWidth]);

  useEffect(() => {
    if (!resizingSide) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMove = (e: MouseEvent) => {
      if (resizingSide === "left") {
        const next = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, e.clientX));
        setLeftWidth(next);
      } else {
        const next = Math.min(
          MAX_RIGHT_WIDTH,
          Math.max(MIN_RIGHT_WIDTH, window.innerWidth - e.clientX)
        );
        setRightWidth(next);
      }
    };
    const handleUp = () => setResizingSide(null);

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [resizingSide]);

  const fontSize = settings.fontSize;
  const setFontSize = useCallback((updater: (prev: number) => number) => {
    setSettings((s) => ({ ...s, fontSize: updater(s.fontSize) }));
  }, []);

  const refreshClis = useCallback(() => {
    void detectClis()
      .then(setClis)
      .catch(() => setClis([]));
  }, []);

  // Detect installed CLIs once on startup
  useEffect(() => {
    refreshClis();
  }, [refreshClis]);

  // Refresh Git branch metadata for registered projects
  const refreshProjectGit = useCallback((projectId: string, dirPath: string) => {
    void getGitStatus(dirPath)
      .then((summary) => {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === projectId
              ? { ...p, isGitRepo: summary.is_repo, branch: summary.branch }
              : p
          )
        );
      })
      .catch(() => {});
  }, []);

  const addSessions = useCallback(
    (metas: SessionMeta[], prepare: (list: TerminalSession[]) => TerminalSession[]) => {
      const { sessions: found, newProjects } = sessionsFromMetas(
        metas,
        projectsRef.current,
        langRef.current
      );
      const added = prepare(found);
      if (newProjects.length > 0) {
        setProjects((prev) => [...prev, ...newProjects]);
        newProjects.forEach((p) => refreshProjectGit(p.id, p.path));
      }
      setSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...added.filter((s) => !seen.has(s.id))];
      });
      setActiveSessionByProject((prev) => {
        const next = { ...prev };
        for (const s of added) {
          if (!next[s.projectId]) next[s.projectId] = s.id;
        }
        return next;
      });
      return added;
    },
    [refreshProjectGit]
  );

  // Restore any live sessions still running in the local background daemon
  useEffect(() => {
    let cancelled = false;
    void listSessions()
      .then((live) => {
        if (cancelled || live.length === 0) return;

        const mapped = addSessions(live, (list) =>
          list.map((s) => ({ ...s, reattached: true }))
        );
        setActiveProjectId((curr) => curr ?? mapped[0]?.projectId ?? null);

        const toastId = `toast-reattach-${Date.now()}`;
        setToasts((list) => [
          ...list.slice(-3),
          {
            id: toastId,
            projectId: mapped[0].projectId,
            sessionId: mapped[0].id,
            title: tr(langRef.current, `백그라운드 세션 ${mapped.length}개 복구됨`, `Restored ${mapped.length} background session(s)`),
            body: tr(langRef.current, "앱을 닫은 동안 계속 실행되던 작업에 다시 연결했습니다.", "Reconnected to tasks that kept running while the app was closed."),
            kind: "done",
          },
        ]);
        setTimeout(() => {
          setToasts((list) => list.filter((t) => t.id !== toastId));
        }, 5000);
      })
      .catch(() => {
        // Ignore if daemon is not available (e.g. browser preview)
      });
    void listInterruptedSessions()
      .then((list) => {
        if (!cancelled) setInterrupted(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [addSessions]);

  const resumeInterrupted = useCallback(
    async (sessionIds: string[]) => {
      const taken = await takeInterruptedSessions(sessionIds).catch(() => []);
      setInterrupted((prev) => prev.filter((m) => !sessionIds.includes(m.session_id)));
      if (taken.length === 0) return;
      const added = addSessions(taken, (list) => withResumeArgs(list, sessionsRef.current));
      const first = added[0];
      setActiveProjectId(first.projectId);
      setActiveSessionByProject((prev) => ({ ...prev, [first.projectId]: first.id }));
    },
    [addSessions]
  );

  const dismissInterrupted = useCallback(() => {
    void takeInterruptedSessions(interrupted.map((m) => m.session_id)).catch(() => {});
    setInterrupted([]);
  }, [interrupted]);

  // Persist settings & apply light/dark theme attribute
  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.theme = resolveTheme(settings.theme);
  }, [settings]);

  useEffect(() => {
    saveQuickPrompts(quickPrompts);
  }, [quickPrompts]);

  useEffect(() => {
    saveCustomPresets(customPresets);
  }, [customPresets]);

  // Optional startup check for newer GitHub Releases
  useEffect(() => {
    if (!settings.checkUpdates) {
      setUpdateInfo(null);
      return;
    }
    void checkForReleaseUpdate().then(setUpdateInfo);
  }, [settings.checkUpdates]);

  // Persist projects & active project selection
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveActiveProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    projects.forEach((p) => {
      if (p.branch === null && !p.isGitRepo) {
        refreshProjectGit(p.id, p.path);
      }
    });
  }, [projects.length, refreshProjectGit]);

  const handleAddProject = useCallback(async () => {
    const picked = await pickProjectDirectory();
    if (!picked) return;

    const key = normalizePathKey(picked);
    const existing = projects.find((p) => normalizePathKey(p.path) === key);
    if (existing) {
      setActiveProjectId(existing.id);
      return;
    }

    const newProject: Project = {
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: folderNameFromPath(picked),
      path: picked,
      branch: null,
      isGitRepo: false,
    };

    setProjects((prev) => [...prev, newProject]);
    setActiveProjectId(newProject.id);
    setModalProjectId(newProject.id);
    refreshProjectGit(newProject.id, newProject.path);
  }, [projects, refreshProjectGit]);

  const handleRemoveProject = useCallback(
    (projectId: string) => {
      setSessions((prev) => {
        prev
          .filter((s) => s.projectId === projectId)
          .forEach((s) => {
            void killSession(s.id);
          });
        return prev.filter((s) => s.projectId !== projectId);
      });
      setActiveSessionByProject((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      setSecondarySessionByProject((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== projectId);
        if (activeProjectId === projectId) {
          setActiveProjectId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [activeProjectId]
  );

  const launchSession = useCallback(
    async (
      projectId: string,
      title: string,
      command?: string,
      initialInput?: string,
      options?: LaunchOptions
    ) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj) return;

      let cwd = proj.path;
      let worktreePath: string | undefined;
      let worktreeBranch: string | undefined;
      let displayTitle = title;

      if (options?.isolated) {
        try {
          const wt = await createGitWorktree(proj.path, options.taskName, options.copyEnv ?? true);
          cwd = wt.path;
          worktreePath = wt.path;
          worktreeBranch = wt.branch;
          displayTitle = `${title} · ${wt.name}`;
          if (wt.copied_env_files && wt.copied_env_files.length > 0) {
            const toastId = `toast-env-${Date.now()}`;
            setToasts((list) => [
              ...list.slice(-3),
              {
                id: toastId,
                projectId: proj.id,
                sessionId: "",
                title: tr(langRef.current, "독립 작업 공간 준비 완료", "Isolated workspace ready"),
                body: tr(langRef.current, `환경변수 파일 자동 복사됨: ${wt.copied_env_files!.join(", ")}`, `Copied env files: ${wt.copied_env_files!.join(", ")}`),
                kind: "done",
              },
            ]);
            setTimeout(() => {
              setToasts((list) => list.filter((t) => t.id !== toastId));
            }, 4500);
          }
        } catch (err) {
          const toastId = `toast-${Date.now()}`;
          setToasts((list) => [
            ...list.slice(-3),
            {
              id: toastId,
              projectId: proj.id,
              sessionId: "",
              title: tr(langRef.current, "독립 작업 공간 생성 실패", "Failed to create isolated workspace"),
              body: String(err),
              kind: "blocked",
            },
          ]);
          setTimeout(() => {
            setToasts((list) => list.filter((t) => t.id !== toastId));
          }, 5000);
          return;
        }
      }

      const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const next: TerminalSession = {
        id,
        projectId: proj.id,
        title: displayTitle,
        cwd,
        command,
        initialInput,
        worktreePath,
        worktreeBranch,
        status: "idle",
        statusMessage: worktreeBranch ? `🌿 ${worktreeBranch}` : null,
      };
      setSessions((prev) => [...prev, next]);
      setActiveProjectId(proj.id);

      const currentPrimary = activeSessionByProject[proj.id];
      const currentSecondary = secondarySessionByProject[proj.id];
      if (splitOpen && currentPrimary && !currentSecondary) {
        setSecondarySessionByProject((prev) => ({ ...prev, [proj.id]: id }));
      } else {
        setActiveSessionByProject((prev) => ({ ...prev, [proj.id]: id }));
      }
    },
    [projects, splitOpen, activeSessionByProject, secondarySessionByProject]
  );

  const launchPreset = useCallback(
    (projectId: string, preset: PresetLaunchSpec) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj) return;

      const now = Date.now();
      const primaryId = `sess-${now}-p-${Math.random().toString(36).slice(2, 5)}`;
      const secondaryId = `sess-${now}-s-${Math.random().toString(36).slice(2, 5)}`;

      const primarySession: TerminalSession = {
        id: primaryId,
        projectId: proj.id,
        title: preset.primary.title,
        cwd: proj.path,
        command: preset.primary.command,
        initialInput: preset.primary.initialInput,
        status: "idle",
        statusMessage: null,
      };
      const secondarySession: TerminalSession = {
        id: secondaryId,
        projectId: proj.id,
        title: preset.secondary.title,
        cwd: proj.path,
        command: preset.secondary.command,
        initialInput: preset.secondary.initialInput,
        status: "idle",
        statusMessage: null,
      };

      setSessions((prev) => [...prev, primarySession, secondarySession]);
      setActiveProjectId(proj.id);
      setActiveSessionByProject((prev) => ({ ...prev, [proj.id]: primaryId }));
      setSecondarySessionByProject((prev) => ({ ...prev, [proj.id]: secondaryId }));
      setSplitOpen(true);
    },
    [projects]
  );

  const closeSession = useCallback((sessionId: string) => {
    void killSession(sessionId);
    setSessions((prev) => {
      const target = prev.find((s) => s.id === sessionId);
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (target) {
        const projSessions = remaining.filter((s) => s.projectId === target.projectId);
        setActiveSessionByProject((map) =>
          map[target.projectId] === sessionId
            ? { ...map, [target.projectId]: projSessions[0]?.id ?? "" }
            : map
        );
        setSecondarySessionByProject((map) =>
          map[target.projectId] === sessionId ? { ...map, [target.projectId]: null } : map
        );
      }
      return remaining;
    });
  }, []);

  const handleShutdownDaemon = useCallback(() => {
    void shutdownDaemon().then(() => {
      setSessions([]);
      setActiveSessionByProject({});
      setSecondarySessionByProject({});
      setSettingsOpen(false);
      const toastId = `toast-daemon-stop-${Date.now()}`;
      setToasts((list) => [
        ...list.slice(-3),
        {
          id: toastId,
          projectId: activeProjectId ?? "",
          sessionId: "",
          title: tr(langRef.current, "백그라운드 데몬 종료됨", "Background daemon stopped"),
          body: tr(langRef.current, "모든 실행 중인 세션과 로컬 데몬을 안전하게 정리했습니다.", "All running sessions and the local daemon were shut down safely."),
          kind: "done",
        },
      ]);
      setTimeout(() => {
        setToasts((list) => list.filter((t) => t.id !== toastId));
      }, 4500);
    });
  }, [activeProjectId]);

  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIFY_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const [toasts, setToasts] = useState<InAppToast[]>([]);

  const visibleIdsRef = useRef<Set<string>>(new Set());
  const projectsRef = useRef<Project[]>(projects);
  const notifyEnabledRef = useRef<boolean>(notificationsEnabled);
  projectsRef.current = projects;
  notifyEnabledRef.current = notificationsEnabled;

  useEffect(() => {
    try {
      localStorage.setItem(NOTIFY_STORAGE_KEY, String(notificationsEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [notificationsEnabled]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleStatusChange = useCallback((sessionId: string, update: StatusUpdate) => {
    setSessions((prev) => {
      const target = prev.find((s) => s.id === sessionId);
      if (
        target &&
        target.status !== update.status &&
        (update.status === "blocked" || update.status === "done") &&
        notifyEnabledRef.current
      ) {
        const isBackgroundSession = !visibleIdsRef.current.has(sessionId);
        const isWindowUnfocused = typeof document !== "undefined" && !document.hasFocus();
        const projName =
          projectsRef.current.find((p) => p.id === target.projectId)?.name ?? "Reynr";

        const title =
          update.status === "blocked"
            ? tr(langRef.current, `${target.title} 확인 필요 (${projName})`, `${target.title} needs attention (${projName})`)
            : tr(langRef.current, `${target.title} 작업 완료 (${projName})`, `${target.title} finished (${projName})`);
        const body =
          update.message ??
          (update.status === "blocked"
            ? tr(langRef.current, "승인 또는 입력을 기다리고 있습니다.", "Waiting for your approval or input.")
            : tr(langRef.current, "작업이 마무리되었습니다.", "The task is done."));

        if (isWindowUnfocused || isBackgroundSession) {
          void sendOsNotification(title, body);
        }

        if (!isWindowUnfocused && isBackgroundSession) {
          const notifyKind: "blocked" | "done" = update.status;
          const toastId = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          setToasts((list) => [
            ...list.slice(-3),
            {
              id: toastId,
              projectId: target.projectId,
              sessionId: target.id,
              title,
              body,
              kind: notifyKind,
            },
          ]);
          setTimeout(() => {
            setToasts((list) => list.filter((t) => t.id !== toastId));
          }, 6000);
        }
      }

      if (target && target.status !== "done" && update.status === "done") {
        const cwdToCheck = target.worktreePath ?? target.cwd;
        void getGitStatus(cwdToCheck)
          .then((summary) => {
            if (!summary.is_repo) return;
            setSessions((curr) =>
              curr.map((s) =>
                s.id === sessionId ? { ...s, changedFilesCount: summary.files.length } : s
              )
            );
          })
          .catch(() => {});
      }

      return prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              status: update.status,
              statusMessage: update.message,
              blockedSince:
                update.status === "blocked" ? (s.blockedSince ?? Date.now()) : undefined,
            }
          : s
      );
    });
  }, []);

  const launchQuickChat = useCallback(
    async (title: string, command?: string) => {
      const homeCwd = await getDefaultCwd().catch(() => ".");
      const id = `sess-qc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const next: TerminalSession = {
        id,
        projectId: QUICK_CHAT_PROJECT_ID,
        title,
        cwd: homeCwd,
        command,
        status: "idle",
        statusMessage: null,
      };
      setSessions((prev) => [...prev, next]);
      setActiveProjectId(QUICK_CHAT_PROJECT_ID);
      const currentPrimary = activeSessionByProject[QUICK_CHAT_PROJECT_ID];
      const currentSecondary = secondarySessionByProject[QUICK_CHAT_PROJECT_ID];
      if (splitOpen && currentPrimary && !currentSecondary) {
        setSecondarySessionByProject((prev) => ({ ...prev, [QUICK_CHAT_PROJECT_ID]: id }));
      } else {
        setActiveSessionByProject((prev) => ({ ...prev, [QUICK_CHAT_PROJECT_ID]: id }));
      }
    },
    [splitOpen, activeSessionByProject, secondarySessionByProject]
  );

  const isQuickChat = activeProjectId === QUICK_CHAT_PROJECT_ID;
  const activeProject = isQuickChat
    ? null
    : projects.find((p) => p.id === activeProjectId) ?? null;
  const activeWorkspaceId = isQuickChat
    ? QUICK_CHAT_PROJECT_ID
    : activeProject?.id ?? null;

  const activeProjectSessions = activeWorkspaceId
    ? sessions.filter((s) => s.projectId === activeWorkspaceId)
    : [];

  const activeSessionId = activeWorkspaceId
    ? activeSessionByProject[activeWorkspaceId] &&
      activeProjectSessions.some((s) => s.id === activeSessionByProject[activeWorkspaceId])
      ? activeSessionByProject[activeWorkspaceId]
      : activeProjectSessions[0]?.id ?? null
    : null;

  const effectiveSecondaryId =
    splitOpen && activeWorkspaceId && activeProjectSessions.length > 1
      ? (() => {
          const savedSec = secondarySessionByProject[activeWorkspaceId];
          if (
            savedSec &&
            savedSec !== activeSessionId &&
            activeProjectSessions.some((s) => s.id === savedSec)
          ) {
            return savedSec;
          }
          return activeProjectSessions.find((s) => s.id !== activeSessionId)?.id ?? null;
        })()
      : null;

  const nextVisible = new Set<string>();
  if (activeSessionId) nextVisible.add(activeSessionId);
  if (effectiveSecondaryId) nextVisible.add(effectiveSecondaryId);
  visibleIdsRef.current = nextVisible;

  const handleUrlDetected = useCallback((sessionId: string, url: string) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, detectedUrl: url } : s))
    );
  }, []);

  const activeProjectDetectedUrls = Array.from(
    new Set(
      activeProjectSessions
        .map((s) => s.detectedUrl)
        .filter((u): u is string => Boolean(u))
    )
  );

  const activeProjectUrl =
    activeProjectDetectedUrls[activeProjectDetectedUrls.length - 1] ?? null;

  const activePreviewUrl =
    (activeProject ? previewUrlByProject[activeProject.id] : null) ?? activeProjectUrl;

  const modalProject = projects.find((p) => p.id === modalProjectId) ?? null;

  const mac = isMacOS();
  const modSymbol = mac ? "⌘" : "Ctrl+";

  // ⌘W (macOS 메뉴) / Ctrl+Shift+W: 앱을 끄지 않고 포커스된 터미널 탭(세션)만 닫는다.
  // 2분할이면 키보드 포커스가 있는 쪽 패인을 닫고, 없으면 주 패인을 닫는다.
  const closeFocusedTabRef = useRef<() => void>(() => {});
  closeFocusedTabRef.current = () => {
    const pane = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
      "[data-session-pane]"
    );
    const focusedId = pane?.dataset.sessionPane;
    const target =
      focusedId && (focusedId === activeSessionId || focusedId === effectiveSecondaryId)
        ? focusedId
        : activeSessionId;
    if (target) closeSession(target);
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void onMenuCloseTab(() => closeFocusedTabRef.current()).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const openNextWaitingRef = useRef<() => void>(() => {});
  openNextWaitingRef.current = () => {
    const next = nextWaitingSession(sessions, activeSessionId);
    if (!next) return;
    setActiveProjectId(next.projectId);
    setActiveSessionByProject((prev) => ({ ...prev, [next.projectId]: next.id }));
  };

  // Global keyboard shortcuts (⌘K / Ctrl+K command palette, split, new task, preview, settings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (!mac && key === "w" && e.shiftKey) {
        // Windows/Linux: Ctrl+W 는 셸의 단어 지우기라 그대로 두고 Ctrl+Shift+W 로 탭을 닫는다.
        e.preventDefault();
        closeFocusedTabRef.current();
      } else if (key === "k" && !e.shiftKey) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (key === "n" && (mac ? !e.shiftKey : e.shiftKey)) {
        if (activeProject) {
          e.preventDefault();
          setModalProjectId(activeProject.id);
        }
      } else if (e.key === "\\" && !e.shiftKey) {
        e.preventDefault();
        setSplitOpen((v) => !v);
      } else if (e.key === "," && !e.shiftKey) {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (key === "u" && e.shiftKey) {
        e.preventDefault();
        openNextWaitingRef.current();
      } else if (key === "p" && e.shiftKey) {
        e.preventDefault();
        setRightTab("preview");
        setRightOpen((v) => (rightTab === "preview" ? !v : true));
      } else if (
        e.key === "=" ||
        e.key === "+" ||
        e.code === "Equal" ||
        e.code === "NumpadAdd"
      ) {
        e.preventDefault();
        setFontSize((n) => Math.min(22, n + 1));
      } else if (
        e.key === "-" ||
        e.key === "_" ||
        e.code === "Minus" ||
        e.code === "NumpadSubtract"
      ) {
        e.preventDefault();
        setFontSize((n) => Math.max(10, n - 1));
      } else if (
        !e.shiftKey &&
        (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0")
      ) {
        e.preventDefault();
        setFontSize(() => 13);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mac, activeProject, rightTab, setFontSize]);

  const paletteItems = useMemo<CommandPaletteItem[]>(() => {
    const isKo = settings.language === "ko";
    const items: CommandPaletteItem[] = [];

    if (activeProject) {
      items.push({
        id: "act-new-session",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "새 작업 시작" : "Start new task",
        detail: activeProject.name,
        shortcut: mac ? "⌘N" : "Ctrl+Shift+N",
        keywords: "new task claude codex terminal session",
        onSelect: () => setModalProjectId(activeProject.id),
      });
    }

    items.push({
      id: "act-add-project",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "프로젝트 폴더 추가" : "Add project folder",
      keywords: "add folder open project",
      onSelect: () => void handleAddProject(),
    });

    items.push({
      id: "act-toggle-split",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? (splitOpen ? "2분할 닫기" : "2분할 열기") : splitOpen ? "Close split view" : "Open 2-pane split",
      shortcut: `${modSymbol}\\`,
      keywords: "split pane two",
      onSelect: () => setSplitOpen((v) => !v),
    });

    items.push({
      id: "act-toggle-preview",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "앱 내 localhost 미리보기 전환" : "Toggle localhost mini preview",
      shortcut: mac ? "⌘⇧P" : "Ctrl+Shift+P",
      keywords: "preview localhost web browser",
      onSelect: () => {
        if (rightOpen && rightTab === "preview") {
          setRightOpen(false);
        } else {
          setRightTab("preview");
          setRightOpen(true);
        }
      },
    });

    items.push({
      id: "act-toggle-git",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "변경·체크포인트 패널 전환" : "Toggle Git safety panel",
      keywords: "git diff checkpoint changes",
      onSelect: () => {
        if (rightOpen && rightTab === "git") {
          setRightOpen(false);
        } else {
          setRightTab("git");
          setRightOpen(true);
        }
      },
    });

    if (activeProject && activeProject.isGitRepo) {
      items.push({
        id: "act-checkpoint",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "현재 상태 Git 체크포인트 저장" : "Save Git checkpoint now",
        detail: activeProject.name,
        keywords: "checkpoint snapshot backup git",
        onSelect: () => {
          void createGitCheckpoint(activeProject.path).then((cp) => {
            setGitRefreshTick((n) => n + 1);
            const toastId = `toast-${Date.now()}`;
            setToasts((list) => [
              ...list.slice(-3),
              {
                id: toastId,
                projectId: activeProject.id,
                sessionId: activeSessionId ?? "",
                title: tr(langRef.current, "Git 체크포인트 저장됨", "Git checkpoint saved"),
                body: `${activeProject.name} · "${cp.label}" (${cp.commit})`,
                kind: "done",
              },
            ]);
            setTimeout(() => {
              setToasts((list) => list.filter((t) => t.id !== toastId));
            }, 4500);
          });
        },
      });
    }

    items.push({
      id: "act-settings",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "설정 열기" : "Open settings",
      shortcut: `${modSymbol},`,
      keywords: "settings theme language cli daemon",
      onSelect: () => setSettingsOpen(true),
    });

    if (sessions.some((s) => s.status === "blocked")) {
      items.push({
        id: "act-next-waiting",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "가장 오래 기다린 작업 열기" : "Open longest-waiting agent",
        shortcut: mac ? "⌘⇧U" : "Ctrl+Shift+U",
        keywords: "next waiting blocked attention approve",
        onSelect: () => openNextWaitingRef.current(),
      });
    }

    if (sessions.length > 0) {
      items.push({
        id: "act-stop-daemon",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "모든 백그라운드 세션·데몬 종료" : "Stop all sessions & daemon",
        keywords: "daemon kill stop background",
        onSelect: handleShutdownDaemon,
      });
    }

    for (const proj of projects) {
      items.push({
        id: `proj-${proj.id}`,
        group: isKo ? "프로젝트 전환" : "Switch Project",
        label: proj.name,
        detail: proj.branch ? `${proj.path} (${proj.branch})` : proj.path,
        keywords: "project switch",
        onSelect: () => setActiveProjectId(proj.id),
      });
    }

    for (const sess of sessions) {
      const projName = projects.find((p) => p.id === sess.projectId)?.name ?? "";
      items.push({
        id: `sess-${sess.id}`,
        group: isKo ? "실행 중인 세션" : "Active Sessions",
        label: `${displaySessionTitle(settings.language, sess.title)} · ${statusLabel(settings.language, sess.status)}`,
        detail: projName ? `${projName} — ${sess.cwd}` : sess.cwd,
        keywords: `session ${sess.command ?? "shell"} ${projName}`,
        onSelect: () => {
          setActiveProjectId(sess.projectId);
          setActiveSessionByProject((prev) => ({ ...prev, [sess.projectId]: sess.id }));
        },
      });
    }

    return items;
  }, [
    settings.language,
    activeProject,
    activeSessionId,
    mac,
    modSymbol,
    splitOpen,
    rightOpen,
    rightTab,
    projects,
    sessions,
    handleAddProject,
    handleShutdownDaemon,
  ]);

  const resolvedTheme = resolveTheme(settings.theme);
  const terminalThemeMode: "dark" | "light" =
    settings.terminalTheme === "match" ? resolvedTheme : "dark";
  const terminalFontCss = resolveTerminalFontCss(settings.fontFamily);

  return (
    <div
      className={`h-full flex flex-col ${
        resolvedTheme === "light" ? "bg-white text-zinc-900" : "bg-zinc-950 text-zinc-100"
      }`}
    >
      {/* Top Bar */}
      <header className="reynr-chrome h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-3 flex items-center justify-between gap-2 text-zinc-100">
        <div className="flex items-center gap-2 min-w-0">
          <img src={logoUrl} alt="" className="reynr-logo w-7 h-7 shrink-0" />
          <span className="text-sm font-semibold tracking-tight shrink-0">Reynr</span>
          {updateInfo && (
            <button
              type="button"
              onClick={() => void openExternalUrl(updateInfo.url)}
              className="px-2 py-0.5 rounded-full border border-blue-500/60 bg-blue-950/40 text-blue-300 text-[11px] hover:border-blue-400 shrink-0 transition"
              title={tr(settings.language, "GitHub Releases에서 새 버전 보기", "See the new version on GitHub Releases")}
            >
              v{updateInfo.version} ↗
            </button>
          )}
          {activeProject && (
            <>
              <span className="text-zinc-700">/</span>
              <span className="text-xs font-medium text-zinc-200 truncate">
                {activeProject.name}
              </span>
              {activeProject.branch && (
                <span className="text-xs font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-800 shrink-0">
                  {activeProject.branch}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeProjectUrl && (
            <div className="flex items-center rounded-md border border-emerald-500/50 bg-emerald-950/30 overflow-hidden text-xs text-emerald-300">
              <button
                type="button"
                onClick={() => {
                  if (activeProject) {
                    setPreviewUrlByProject((prev) => ({
                      ...prev,
                      [activeProject.id]: activeProjectUrl,
                    }));
                  }
                  setRightTab("preview");
                  setRightOpen(true);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 hover:bg-emerald-900/40 transition"
                title={tr(settings.language, `앱 내 미니 프리뷰로 열기: ${activeProjectUrl}`, `Open in the in-app preview: ${activeProjectUrl}`)}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span className="font-mono">
                  {activeProjectUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void openExternalUrl(activeProjectUrl)}
                className="px-1.5 py-1 border-l border-emerald-500/30 hover:bg-emerald-900/40 transition"
                title={tr(settings.language, `외부 브라우저에서 열기: ${activeProjectUrl}`, `Open in browser: ${activeProjectUrl}`)}
              >
                ↗
              </button>
            </div>
          )}
          {activeProject && (
            <button
              type="button"
              onClick={() => setModalProjectId(activeProject.id)}
              className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
            >
              {t(settings.language, "newTask")}
            </button>
          )}

          <div className="flex items-center rounded-md border border-zinc-700 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setFontSize((n) => Math.max(10, n - 1))}
              className="px-2 py-1 text-zinc-300 hover:bg-zinc-800"
              title={
                settings.language === "ko"
                  ? `글꼴 작게 (${modSymbol}-)`
                  : `Zoom out (${modSymbol}-)`
              }
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => setFontSize(() => 13)}
              className="px-1.5 py-1 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 font-mono transition"
              title={
                settings.language === "ko"
                  ? `기본 크기로 복원 (${modSymbol}0)`
                  : `Reset zoom (${modSymbol}0)`
              }
            >
              {fontSize}
            </button>
            <button
              type="button"
              onClick={() => setFontSize((n) => Math.min(22, n + 1))}
              className="px-2 py-1 text-zinc-300 hover:bg-zinc-800"
              title={
                settings.language === "ko"
                  ? `글꼴 크게 (${modSymbol}+)`
                  : `Zoom in (${modSymbol}+)`
              }
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={() => setNotificationsEnabled((v) => !v)}
            className={`px-2 py-1 rounded-md border text-xs transition ${
              notificationsEnabled
                ? "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                : "border-zinc-800 text-zinc-500 hover:text-zinc-300"
            }`}
            title={
              notificationsEnabled
                ? tr(settings.language, "OS 알림 켜짐 (클릭해 끄기)", "OS notifications on (click to turn off)")
                : tr(settings.language, "OS 알림 꺼짐 (클릭해 켜기)", "OS notifications off (click to turn on)")
            }
          >
            {notificationsEnabled ? "🔔" : "🔕"}
          </button>

          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            className={`px-2.5 py-1 rounded-md border text-xs transition ${
              splitOpen
                ? "border-blue-500 text-blue-400 bg-blue-950/40"
                : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
            }`}
          >
            {t(settings.language, "splitView")}
          </button>
          {activeProject && activeProject.isGitRepo && (
            <button
              type="button"
              onClick={() => {
                void createGitCheckpoint(activeProject.path).then((cp) => {
                  setGitRefreshTick((n) => n + 1);
                  const toastId = `toast-${Date.now()}`;
                  setToasts((list) => [
                    ...list.slice(-3),
                    {
                      id: toastId,
                      projectId: activeProject.id,
                      sessionId: activeSessionId ?? "",
                      title: tr(langRef.current, "Git 체크포인트 저장됨", "Git checkpoint saved"),
                      body: `${activeProject.name} · "${cp.label}" (${cp.commit})`,
                      kind: "done",
                    },
                  ]);
                  setTimeout(() => {
                    setToasts((list) => list.filter((t) => t.id !== toastId));
                  }, 4500);
                });
              }}
              className="px-2.5 py-1 rounded-md border border-zinc-700 text-zinc-200 hover:border-blue-500 text-xs transition"
              title={tr(settings.language, "현재 프로젝트 상태 체크포인트 저장", "Save a checkpoint of the current project")}
            >
              {t(settings.language, "checkpoint")}
            </button>
          )}
          {/* 탐색·변경·미리보기 탭은 오른쪽 패널 위에만 둔다. 헤더에는 패널 열고 닫기 하나만. */}
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className={`px-2 py-1 rounded-md border text-xs flex items-center gap-1.5 transition ${
              rightOpen
                ? "border-blue-500 text-blue-300 bg-blue-950/30"
                : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
            }`}
            title={
              rightOpen
                ? tr(settings.language, "오른쪽 패널 닫기 (탐색·변경·미리보기)", "Hide side panel (files, changes, preview)")
                : tr(settings.language, "오른쪽 패널 열기 (탐색·변경·미리보기)", "Show side panel (files, changes, preview)")
            }
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" aria-hidden="true">
              <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.4" />
              <path d="M10 3v10" stroke="currentColor" strokeWidth="1.4" />
              {rightOpen && <rect x="10" y="3" width="3.6" height="9.6" fill="currentColor" opacity="0.35" />}
            </svg>
            <span>{tr(settings.language, "패널", "Panel")}</span>
            {!rightOpen && changedCount > 0 && (
              <span className="px-1.5 rounded-full bg-zinc-800 text-zinc-200 text-[11px] font-semibold">
                Δ {changedCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="px-2 py-1 rounded-md border border-zinc-700 text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 text-xs font-mono transition"
            title={`Command Palette (${modSymbol}K)`}
          >
            {modSymbol}K
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="px-2 py-1 rounded-md border border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:text-white text-xs flex items-center gap-1.5 transition"
            title={settings.language === "ko" ? `설정 (테마·언어·CLI 안내, ${modSymbol},)` : `Settings (${modSymbol},)`}
          >
            <svg viewBox="0 0 24 24" fill="none" className="w-3.5 h-3.5" aria-hidden="true">
              <path
                d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            <span>{tr(settings.language, "설정", "Settings")}</span>
          </button>
        </div>
      </header>

      {/* 3-Panel Body */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Transparent drag shield so iframes/xterm don't capture mouse events while resizing */}
        {resizingSide && <div className="fixed inset-0 z-40 cursor-col-resize" />}

        {/* Left Sidebar: 2-level Projects → Sessions */}
        <ProjectSidebar
          lang={settings.language}
          width={leftWidth}
          projects={projects}
          activeProjectId={activeProjectId}
          sessions={sessions}
          interrupted={interrupted}
          nextWaitingShortcut={mac ? "⌘⇧U" : "Ctrl+Shift+U"}
          onNextWaiting={() => openNextWaitingRef.current()}
          onResumeInterrupted={(ids) => void resumeInterrupted(ids)}
          onDismissInterrupted={dismissInterrupted}
          activeSessionId={activeSessionId}
          secondarySessionId={effectiveSecondaryId}
          clis={clis}
          onAddProject={() => void handleAddProject()}
          onRemoveProject={handleRemoveProject}
          onSelectProject={(projectId) => setActiveProjectId(projectId)}
          onSelectSession={(projectId, sessionId) => {
            setActiveProjectId(projectId);
            setActiveSessionByProject((prev) => ({ ...prev, [projectId]: sessionId }));
          }}
          onCloseSession={closeSession}
          onOpenNewSession={(projectId) => setModalProjectId(projectId)}
          onLaunchQuickChat={(title, command) => void launchQuickChat(title, command)}
          onOpenProjectWindow={(projectId, projectName) => {
            void openProjectWindow(projectId, projectName);
          }}
          onOpenKitroom={() => {
            void openInKitroom(activeProject?.path).then((status) => {
              if (status === "not_installed") {
                void openExternalUrl("https://github.com/dev-aiden/kitroom/releases/latest");
                const toastId = `toast-${Date.now()}`;
                setToasts((list) => [
                  ...list.slice(-3),
                  {
                    id: toastId,
                    projectId: activeProject?.id ?? "",
                    sessionId: "",
                    title: tr(langRef.current, "Kitroom이 설치되어 있지 않습니다", "Kitroom is not installed"),
                    body: tr(langRef.current, "Kitroom 다운로드 페이지를 브라우저에서 열었습니다.", "Opened the Kitroom download page in your browser."),
                    kind: "done",
                  },
                ]);
                setTimeout(() => {
                  setToasts((list) => list.filter((t) => t.id !== toastId));
                }, 5000);
              }
            });
          }}
        />

        {/* Left Resize Handle (double-click to reset) */}
        <div
          role="separator"
          aria-orientation="vertical"
          onMouseDown={() => setResizingSide("left")}
          onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
          title={
            settings.language === "ko"
              ? "드래그하여 좌측 패널 너비 조절 (더블클릭 시 초기화)"
              : "Drag to resize left panel (double-click to reset)"
          }
          className={`w-1 shrink-0 cursor-col-resize transition-colors ${
            resizingSide === "left"
              ? "bg-blue-500"
              : "bg-transparent hover:bg-blue-500/60"
          }`}
        />

        {/* Center Terminal Workspace — ALL sessions across ALL projects remain mounted */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <main className="flex-1 flex min-w-0 min-h-0 relative">
          {!activeWorkspaceId ? (
            <div className="reynr-chrome flex-1 flex items-center justify-center p-6 bg-zinc-950 text-zinc-100">
              <div className="max-w-md w-full space-y-5">
                <div className="text-center space-y-2">
                  <img src={logoUrl} alt="" className="reynr-logo w-20 h-20 mx-auto" />
                  <h1 className="text-base font-semibold text-zinc-100">
                    {settings.language === "ko"
                      ? "Reynr에 오신 것을 환영합니다"
                      : "Welcome to Reynr"}
                  </h1>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {settings.language === "ko"
                      ? "복잡한 터미널 명령어나 IDE 없이, 여러 프로젝트에서 AI 코딩 CLI를 나란히 띄워 작업하세요."
                      : "Run AI coding CLIs across multiple projects side by side without opening an IDE."}
                  </p>
                </div>

                {/* CLI Readiness Check */}
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">
                      {settings.language === "ko" ? "1. AI 코딩 CLI 확인" : "1. Check installed CLIs"}
                    </span>
                    <button
                      type="button"
                      onClick={refreshClis}
                      className="text-blue-400 hover:underline"
                    >
                      {settings.language === "ko" ? "↻ 다시 확인" : "↻ Re-check"}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {clis.map((cli) => (
                      <div
                        key={cli.id}
                        className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              cli.installed ? "bg-emerald-400" : "bg-zinc-500"
                            }`}
                          />
                          <span className="truncate font-medium">{cli.name}</span>
                        </div>
                        {!cli.installed && (
                          <button
                            type="button"
                            onClick={() => setSettingsOpen(true)}
                            className="text-[11px] text-blue-400 hover:underline shrink-0"
                          >
                            {settings.language === "ko" ? "설치" : "Install"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAddProject()}
                    className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
                  >
                    {settings.language === "ko"
                      ? "+ 첫 프로젝트 폴더 선택"
                      : "+ Add your first project folder"}
                  </button>
                  {clis.find((c) => c.installed) && (
                    <button
                      type="button"
                      onClick={() => {
                        const firstCli = clis.find((c) => c.installed)!;
                        void launchQuickChat(firstCli.name, firstCli.command);
                      }}
                      className="px-3.5 py-2 rounded-md border border-zinc-700 hover:border-blue-500 text-xs text-zinc-200 transition"
                    >
                      💬 {t(settings.language, "quickChat")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : activeProjectSessions.length === 0 ? (
            <div className="reynr-chrome flex-1 flex items-center justify-center p-6 text-center bg-zinc-950 text-zinc-100">
              <div className="max-w-sm space-y-3">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {isQuickChat ? `💬 ${t(settings.language, "quickChat")}` : activeProject?.name}
                </h2>
                {activeProject && (
                  <p className="text-xs text-zinc-400 font-mono truncate">{activeProject.path}</p>
                )}
                <p className="text-xs text-zinc-400">
                  {isQuickChat
                    ? t(settings.language, "quickChatDesc")
                    : t(settings.language, "noActiveTasks")}
                </p>
                {isQuickChat ? (
                  <div className="flex items-center justify-center gap-2">
                    {clis
                      .filter((c) => c.installed)
                      .map((cli) => (
                        <button
                          key={cli.id}
                          type="button"
                          onClick={() => void launchQuickChat(cli.name, cli.command)}
                          className="px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
                        >
                          + {cli.name}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => void launchQuickChat(t(settings.language, "plainShell"))}
                      className="px-3.5 py-2 rounded-md border border-zinc-700 hover:border-blue-500 text-xs text-zinc-200 transition"
                    >
                      + {t(settings.language, "plainShell")}
                    </button>
                  </div>
                ) : (
                  activeProject && (
                    <button
                      type="button"
                      onClick={() => setModalProjectId(activeProject.id)}
                      className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
                    >
                      {t(settings.language, "startNewTask")}
                    </button>
                  )
                )}
              </div>
            </div>
          ) : null}

          {/* Mount every session across all projects; toggle visibility via CSS so PTYs never die */}
          {sessions.map((s) => {
            const isPrimary = activeWorkspaceId === s.projectId && s.id === activeSessionId;
            const isSecondary =
              activeWorkspaceId === s.projectId && s.id === effectiveSecondaryId;
            const isVisible = isPrimary || isSecondary;
            const otherSessions = activeWorkspaceId
              ? activeProjectSessions.filter((item) => item.id !== activeSessionId)
              : [];
            return (
              <div
                key={s.id}
                data-session-pane={s.id}
                className={`${
                  isVisible ? "flex" : "hidden"
                } flex-1 flex-col min-w-0 min-h-0 ${
                  isSecondary ? "order-2 border-l border-zinc-800" : "order-1"
                }`}
              >
                <div className="reynr-chrome text-zinc-100 h-9 shrink-0 px-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_BADGE[s.status].dot}`} />
                    <SessionKindIcon
                      command={s.command}
                      title={s.title}
                      hasWorktree={Boolean(s.worktreePath)}
                    />
                    {isSecondary && activeWorkspaceId && otherSessions.length > 1 ? (
                      <select
                        value={s.id}
                        onChange={(e) =>
                          setSecondarySessionByProject((prev) => ({
                            ...prev,
                            [activeWorkspaceId]: e.target.value,
                          }))
                        }
                        className="bg-zinc-800 border border-zinc-700 rounded px-1.5 py-0.5 text-xs font-medium text-zinc-100 focus:outline-none focus:border-blue-500 cursor-pointer max-w-40"
                        title={settings.language === "ko" ? "보조 패인 세션 선택" : "Select secondary pane"}
                      >
                        {otherSessions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {displaySessionTitle(settings.language, opt.title)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-medium truncate">
                        {displaySessionTitle(settings.language, s.title)}
                      </span>
                    )}
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded border shrink-0 ${STATUS_BADGE[s.status].badge}`}
                    >
                      {statusLabel(settings.language, s.status)}
                    </span>
                    <span className="text-zinc-500 font-mono truncate">
                      {s.worktreeBranch ? `🌿 ${s.worktreeBranch}` : s.command ?? "shell"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {s.worktreePath && s.worktreeBranch && activeProject && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const wtPath = s.worktreePath!;
                            const wtBranch = s.worktreeBranch!;
                            void mergeGitWorktree(activeProject.path, wtPath, wtBranch)
                              .then(async (msg) => {
                                closeSession(s.id);
                                await removeGitWorktree(activeProject.path, wtPath, wtBranch);
                                setGitRefreshTick((n) => n + 1);
                                const toastId = `toast-${Date.now()}`;
                                setToasts((list) => [
                                  ...list.slice(-3),
                                  {
                                    id: toastId,
                                    projectId: activeProject.id,
                                    sessionId: "",
                                    title: tr(langRef.current, "독립 작업 병합 완료", "Isolated work merged"),
                                    body: tr(langRef.current, `${msg} (메인 브랜치에 반영되고 작업 공간이 정리되었습니다.)`, `${msg} (merged into the main branch and the workspace was cleaned up.)`),
                                    kind: "done",
                                  },
                                ]);
                                setTimeout(() => {
                                  setToasts((list) => list.filter((t) => t.id !== toastId));
                                }, 5000);
                              })
                              .catch((err) => {
                                const toastId = `toast-${Date.now()}`;
                                setToasts((list) => [
                                  ...list.slice(-3),
                                  {
                                    id: toastId,
                                    projectId: activeProject.id,
                                    sessionId: s.id,
                                    title: tr(langRef.current, "병합 실패", "Merge failed"),
                                    body: String(err),
                                    kind: "blocked",
                                  },
                                ]);
                                setTimeout(() => {
                                  setToasts((list) => list.filter((t) => t.id !== toastId));
                                }, 6000);
                              });
                          }}
                          className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-medium transition"
                          title={tr(settings.language, "병합 전 자동 백업 후 메인 브랜치에 병합하고 작업 공간을 정리합니다", "Back up, merge into the main branch, and clean up the workspace")}
                        >
                          {tr(settings.language, "병합하기", "Merge")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const wtPath = s.worktreePath!;
                            const wtBranch = s.worktreeBranch!;
                            closeSession(s.id);
                            void removeGitWorktree(activeProject.path, wtPath, wtBranch).then(
                              () => setGitRefreshTick((n) => n + 1)
                            );
                          }}
                          className="px-1.5 py-0.5 rounded border border-zinc-700 text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 text-[11px] transition"
                          title={tr(settings.language, "병합하지 않고 이 독립 작업 공간을 삭제합니다", "Delete this isolated workspace without merging")}
                        >
                          {tr(settings.language, "정리", "Discard")}
                        </button>
                      </>
                    )}
                    {isSecondary && activeProject && activeSessionId && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const prevPrimary = activeSessionId;
                            const prevSecondary = s.id;
                            setActiveSessionByProject((prev) => ({
                              ...prev,
                              [activeProject.id]: prevSecondary,
                            }));
                            setSecondarySessionByProject((prev) => ({
                              ...prev,
                              [activeProject.id]: prevPrimary,
                            }));
                          }}
                          className="text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-zinc-800"
                          title={tr(settings.language, "좌우 패인 교체", "Swap panes")}
                        >
                          ⇄
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitOpen(false)}
                          className="text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-zinc-800"
                          title={tr(settings.language, "2분할 닫기 (세션은 백그라운드 유지)", "Close split (session keeps running)")}
                        >
                          {tr(settings.language, "분할 닫기", "Close split")}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => closeSession(s.id)}
                      className="text-zinc-500 hover:text-zinc-200 px-1"
                      title={tr(settings.language, "세션 종료", "Close session")}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <TerminalPane
                  sessionId={s.id}
                  projectId={s.projectId}
                  title={s.title}
                  cwd={s.cwd}
                  command={s.command}
                  args={s.args}
                  initialInput={s.initialInput}
                  worktreePath={s.worktreePath}
                  worktreeBranch={s.worktreeBranch}
                  reattached={s.reattached}
                  fontSize={fontSize}
                  fontFamily={terminalFontCss}
                  themeMode={terminalThemeMode}
                  lang={settings.language}
                  visible={isVisible}
                  layoutKey={`${splitOpen}-${rightOpen}-${rightTab}-${effectiveSecondaryId ?? ""}`}
                  onStatusChange={(u) => handleStatusChange(s.id, u)}
                  onUrlDetected={(url) => handleUrlDetected(s.id, url)}
                />
              </div>
            );
          })}

          {/* Helpful right split placeholder when split is enabled with only 1 session */}
          {splitOpen && activeProject && activeProjectSessions.length === 1 && (
            <div className="reynr-chrome order-2 flex-1 flex flex-col min-w-0 min-h-0 border-l border-zinc-800 bg-zinc-950 text-zinc-100">
              <div className="h-9 shrink-0 px-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-xs">
                <span className="text-zinc-400">{t(settings.language, "secondaryPane")}</span>
                <button
                  type="button"
                  onClick={() => setSplitOpen(false)}
                  className="text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-zinc-800"
                >
                  {t(settings.language, "closeSplit")}
                </button>
              </div>
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div className="max-w-xs space-y-3">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {t(settings.language, "pickSecondaryHint")}
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        launchSession(
                          activeProject.id,
                          t(settings.language, "devServer"),
                          undefined,
                          "npm run dev\r"
                        )
                      }
                      className="w-full py-2 px-3 rounded-md border border-zinc-700 bg-zinc-900 hover:border-blue-500 text-xs font-medium text-zinc-100 transition"
                    >
                      + {t(settings.language, "devServer")} (npm run dev)
                    </button>
                    {clis
                      .filter((c) => c.installed)
                      .map((cli) => (
                        <button
                          key={cli.id}
                          type="button"
                          onClick={() => launchSession(activeProject.id, cli.name, cli.command)}
                          className="w-full py-2 px-3 rounded-md border border-zinc-700 bg-zinc-900 hover:border-blue-500 text-xs font-medium text-zinc-100 transition"
                        >
                          + {cli.name}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() =>
                        launchSession(activeProject.id, t(settings.language, "plainShell"))
                      }
                      className="w-full py-2 px-3 rounded-md border border-zinc-800 bg-zinc-900/50 hover:border-zinc-600 text-xs text-zinc-300 transition"
                    >
                      + {t(settings.language, "plainShell")}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          </main>
          {activeSessionId && activeWorkspaceId && (
            <QuickPromptsBar
              lang={settings.language}
              prompts={quickPrompts}
              onSendPrompt={(prompt) => {
                void submitPrompt(activeSessionId, prompt);
                const toastId = `toast-qp-${Date.now()}`;
                setToasts((list) => [
                  ...list.slice(-3),
                  {
                    id: toastId,
                    projectId: activeWorkspaceId,
                    sessionId: activeSessionId,
                    title: settings.language === "ko" ? "빠른 지시 전송됨" : "Prompt sent",
                    body: prompt,
                    kind: "done",
                  },
                ]);
                setTimeout(() => {
                  setToasts((list) => list.filter((t) => t.id !== toastId));
                }, 3500);
              }}
              onAddPrompt={(label, prompt) => {
                setQuickPrompts((prev) => [
                  ...prev,
                  {
                    id: `qp-custom-${Date.now()}`,
                    label,
                    prompt,
                    custom: true,
                  },
                ]);
              }}
              onRemovePrompt={(id) => {
                setQuickPrompts((prev) => prev.filter((item) => item.id !== id));
              }}
            />
          )}
        </div>

        {/* Right Panel: Git Safety, Project File Explorer & Search, Localhost Mini Preview */}
        {rightOpen && (() => {
          const activeSession = activeProjectSessions.find((s) => s.id === activeSessionId) ?? null;
          const inspectedProject =
            activeProject && activeSession?.worktreePath
              ? {
                  ...activeProject,
                  path: activeSession.worktreePath,
                  branch: activeSession.worktreeBranch ?? activeProject.branch,
                }
              : activeProject;
          const installedClis = clis.filter((c) => c.installed);
          const reviewerCli =
            installedClis.find((c) => c.command !== activeSession?.command) ??
            installedClis[0] ??
            null;

          return (
            <>
              {/* Right Resize Handle (double-click to reset) */}
              <div
                role="separator"
                aria-orientation="vertical"
                onMouseDown={() => setResizingSide("right")}
                onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
                title={
                  settings.language === "ko"
                    ? "드래그하여 우측 패널 너비 조절 (더블클릭 시 초기화)"
                    : "Drag to resize right panel (double-click to reset)"
                }
                className={`w-1 shrink-0 cursor-col-resize transition-colors ${
                  resizingSide === "right"
                    ? "bg-blue-500"
                    : "bg-transparent hover:bg-blue-500/60"
                }`}
              />
              {/* 밝은 테마는 reynr-chrome 의 색 반전 필터로 만든다. 미리보기 탭에서는 웹 페이지(iframe)까지
                  반전되어 흰 페이지가 검게 보이므로, 패널 전체 대신 탭 줄과 주소창에만 필터를 건다. */}
              <aside
                style={{ width: rightWidth }}
                className={`${
                  rightTab === "preview" ? "reynr-preview-host" : "reynr-chrome"
                } text-zinc-100 shrink-0 border-l border-zinc-800 bg-zinc-900/50 flex flex-col min-h-0`}
              >
                {/* Top Mode Switcher: Explorer -> Changes -> Preview */}
                <div
                  className={`${
                    rightTab === "preview" ? "reynr-chrome" : ""
                  } h-9 shrink-0 px-2 border-b border-zinc-800 bg-zinc-950/70 flex items-center justify-between gap-1 text-xs`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setRightTab("explorer")}
                      className={`px-2 py-1 rounded transition truncate ${
                        rightTab === "explorer"
                          ? "bg-zinc-800 text-zinc-100 font-semibold"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t(settings.language, "explorer")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab("git")}
                      className={`px-2 py-1 rounded transition truncate ${
                        rightTab === "git"
                          ? "bg-zinc-800 text-zinc-100 font-semibold"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t(settings.language, "changesAndCheckpoints")}
                      {changedCount > 0 && (
                        <span className="ml-1 px-1.5 rounded-full bg-zinc-700 text-zinc-100 text-[10px] font-semibold">
                          {changedCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab("preview")}
                      className={`px-2 py-1 rounded flex items-center gap-1.5 transition truncate ${
                        rightTab === "preview"
                          ? "bg-zinc-800 text-zinc-100 font-semibold"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {activeProjectUrl && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      )}
                      <span>{t(settings.language, "preview")}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRightOpen(false)}
                    className="px-1.5 py-0.5 rounded text-zinc-500 hover:text-zinc-200 shrink-0"
                    title={settings.language === "ko" ? "오른쪽 패널 닫기" : "Close panel"}
                  >
                    ✕
                  </button>
                </div>

              {rightTab === "preview" ? (
                <LocalPreviewPanel
                  lang={settings.language}
                  detectedUrls={activeProjectDetectedUrls}
                  activeUrl={activePreviewUrl}
                  onSelectUrl={(url) => {
                    if (activeProject) {
                      setPreviewUrlByProject((prev) => ({
                        ...prev,
                        [activeProject.id]: url,
                      }));
                    }
                  }}
                />
              ) : rightTab === "explorer" ? (
                <ProjectExplorerPanel
                  lang={settings.language}
                  project={inspectedProject}
                  hasActiveSession={Boolean(activeSessionId)}
                  onSendToAgent={(prompt) => {
                    if (!activeSessionId || !activeWorkspaceId) return;
                    void submitPrompt(activeSessionId, prompt);
                    const toastId = `toast-exp-${Date.now()}`;
                    setToasts((list) => [
                      ...list.slice(-3),
                      {
                        id: toastId,
                        projectId: activeWorkspaceId,
                        sessionId: activeSessionId,
                        title:
                          settings.language === "ko" ? "에이전트에 전달됨" : "Sent to agent",
                        body: prompt,
                        kind: "done",
                      },
                    ]);
                    setTimeout(() => {
                      setToasts((list) => list.filter((t) => t.id !== toastId));
                    }, 3500);
                  }}
                />
              ) : (
                <GitSafetyPanel
                  lang={settings.language}
                  project={inspectedProject}
                  refreshTrigger={gitRefreshTick}
                  hasActiveSession={Boolean(activeSessionId)}
                  crossReviewTargetLabel={reviewerCli?.name ?? null}
                  onSendFeedback={(prompt) => {
                    if (!activeSessionId || !activeProject) return;
                    void submitPrompt(activeSessionId, prompt);
                    const toastId = `toast-${Date.now()}`;
                    setToasts((list) => [
                      ...list.slice(-3),
                      {
                        id: toastId,
                        projectId: activeProject.id,
                        sessionId: activeSessionId,
                        title: tr(langRef.current, "Diff 피드백 전송됨", "Diff feedback sent"),
                        body: prompt,
                        kind: "done",
                      },
                    ]);
                    setTimeout(() => {
                      setToasts((list) => list.filter((t) => t.id !== toastId));
                    }, 4000);
                  }}
                  onCrossReview={(prompt) => {
                    if (!activeProject || !reviewerCli) return;
                    const existingReviewer = activeProjectSessions.find(
                      (s) => s.command === reviewerCli.command && s.id !== activeSessionId
                    );
                    if (existingReviewer) {
                      setSecondarySessionByProject((prev) => ({
                        ...prev,
                        [activeProject.id]: existingReviewer.id,
                      }));
                      setSplitOpen(true);
                      void submitPrompt(existingReviewer.id, prompt);
                    } else {
                      setSplitOpen(true);
                      launchSession(
                        activeProject.id,
                        `${reviewerCli.name} (${tr(langRef.current, "리뷰", "Review")})`,
                        reviewerCli.command,
                        `${prompt}\r`
                      );
                    }
                  }}
                  onBranchDetected={(projectId, isGitRepo, branch) => {
                    setProjects((prev) =>
                      prev.map((p) =>
                        p.id === projectId && (p.isGitRepo !== isGitRepo || p.branch !== branch)
                          ? { ...p, isGitRepo, branch }
                          : p
                      )
                    );
                  }}
                  onChangedCount={setChangedCount}
                  onNotice={(title, body) => {
                    if (!activeProject) return;
                    const toastId = `toast-${Date.now()}`;
                    setToasts((list) => [
                      ...list.slice(-3),
                      {
                        id: toastId,
                        projectId: activeProject.id,
                        sessionId: activeSessionId ?? "",
                        title,
                        body,
                        kind: "done",
                      },
                    ]);
                    setTimeout(() => {
                      setToasts((list) => list.filter((t) => t.id !== toastId));
                    }, 4500);
                  }}
                />
              )}
            </aside>
            </>
          );
        })()}
      </div>

      {/* Zero-friction New Session Modal */}
      <NewSessionModal
        lang={settings.language}
        open={modalProject !== null}
        project={modalProject}
        clis={clis}
        customPresets={
          modalProject ? customPresets.filter((cp) => cp.projectId === modalProject.id) : []
        }
        onClose={() => setModalProjectId(null)}
        onLaunch={(title, command, initialInput, options) => {
          if (modalProject) {
            void launchSession(modalProject.id, title, command, initialInput, options);
          }
        }}
        onLaunchPreset={(preset) => {
          if (modalProject) {
            launchPreset(modalProject.id, preset);
          }
        }}
        onAddCustomPreset={(preset) => {
          setCustomPresets((prev) => [
            ...prev,
            { ...preset, id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
          ]);
        }}
        onRemoveCustomPreset={(id) => {
          setCustomPresets((prev) => prev.filter((cp) => cp.id !== id));
        }}
      />

      {/* Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        isKo={settings.language === "ko"}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        clis={clis}
        daemonSessionCount={sessions.length}
        onChange={setSettings}
        onRefreshClis={refreshClis}
        onShutdownDaemon={handleShutdownDaemon}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Clickable In-App Toasts for Background Agent Status Changes */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-xs w-full pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              onClick={() => {
                setActiveProjectId(toast.projectId);
                setActiveSessionByProject((prev) => ({
                  ...prev,
                  [toast.projectId]: toast.sessionId,
                }));
                dismissToast(toast.id);
              }}
              className={`reynr-chrome pointer-events-auto cursor-pointer p-3 rounded-lg bg-zinc-900 border shadow-xl flex items-start justify-between gap-2 transition hover:border-blue-500 ${
                toast.kind === "blocked" ? "border-amber-500/70" : "border-emerald-500/70"
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-zinc-100 truncate">{toast.title}</div>
                <div className="text-xs text-zinc-400 truncate">{toast.body}</div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissToast(toast.id);
                }}
                className="text-xs text-zinc-500 hover:text-zinc-200 shrink-0"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
