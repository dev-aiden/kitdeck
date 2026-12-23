import logoUrl from "./assets/reynr-logo.png";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandPalette, type CommandPaletteItem } from "./components/CommandPalette";
import { RolesDialog } from "./components/RolesDialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { matchShortcut, shortcutLabel, shortcutText, useShortcuts, withShortcut, type ShortcutId } from "./lib/shortcuts";
import { FileTabStrip } from "./components/FileTabStrip";
import { LineIcon, SessionKindIcon, StatusMark } from "./components/Icons";
import { GitSafetyPanel } from "./components/GitSafetyPanel";
import { HandOffDialog } from "./components/HandOffDialog";
import { FirstRunGuide } from "./components/FirstRunGuide";
import { HistoryPanel } from "./components/HistoryPanel";
import { LocalPreviewPanel } from "./components/LocalPreviewPanel";
import {
  NewSessionModal,
  type LaunchOptions,
  type PresetLaunchSpec,
} from "./components/NewSessionModal";
import { ProjectExplorerPanel } from "./components/ProjectExplorerPanel";
import { ProjectSidebar } from "./components/ProjectSidebar";
import { QuickPromptsBar } from "./components/QuickPromptsBar";
import { RemoteDialog } from "./components/RemoteDialog";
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
import { AGENT_CLIS, installCommand, remoteCommand, type CliId } from "./lib/clis";
import { ActivityStrip } from "./components/Activity";
import { InstallDialog } from "./components/InstallDialog";
import { forgetConversation } from "./lib/useConversation";
import { loadCollabProjects, saveCollabProjects, setCollab } from "./lib/collab";
import { defaultRoles, loadRoles, modelArgs, REVIEW_ROLE, saveRoles, usableRoles, type Role } from "./lib/roles";
import { loadFirstRun, saveFirstRun, type FirstRun } from "./lib/firstRun";
import { displaySessionTitle, statusLabel, t, tr } from "./lib/i18n";
import { loadCustomPresets, saveCustomPresets, type CustomPreset } from "./lib/presets";
import { loadQuickPrompts, saveQuickPrompts, type QuickPrompt } from "./lib/prompts";
import {
  loadQuickFolder,
  QUICK_CHAT_PROJECT_ID,
  saveQuickFolder,
  sessionsFromMetas,
  STATUS_BADGE,
  withResumeArgs,
  type TerminalSession,
} from "./lib/sessions";
import { shownConversations, startedAgain } from "./lib/renew";
import { RenewDialog } from "./components/RenewDialog";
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
  isDirectory,
  pickQuickDirectory,
  getGitStatus,
  isMacOS,
  killSession,
  listInterruptedSessions,
  listSessions,
  mergeGitWorktree,
  onHistorySaved,
  onMenuCloseTab,
  onSessionSpawned,
  openExternalUrl,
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
  findSymbol,
} from "./lib/tauri";
import { applyTheme } from "./lib/themes";
import { isFullScreen, jumpToEntered, replyCli } from "./lib/terminalText";
import { isStatusUnknown, loadCustomClis, saveCustomClis, type CustomCli } from "./lib/customClis";
import { nextInQueue, nextUnreviewed, reviewQueue, sessionRoot } from "./lib/reviewQueue";
import { useChecks } from "./lib/useChecks";
import { useReviewedFiles } from "./lib/useReviewedFiles";
import { useReviewQueue } from "./lib/useReviewQueue";
import { listenForDroppedFiles } from "./lib/drop";
import { hasPreview, isImage } from "./lib/preview";
import { ImageTabPane } from "./components/ImageTabPane";
import { TeamPanel } from "./components/TeamPanel";
import type { FileTab, Place } from "./lib/fileTabs";
import { definitionFor, type NameAt, type SymbolResults } from "./lib/symbols";
import { useFileTabs } from "./lib/useFileTabs";
import { useGitStatus } from "./lib/useGitStatus";
import { checkForReleaseUpdate, type UpdateInfo } from "./lib/update";

// The editor is only downloaded into the window when a file is first opened.
const FileTabPane = lazy(() => import("./components/FileTabPane"));
const RepliesPane = lazy(() => import("./components/RepliesPane"));
const CheckpointFilePane = lazy(() => import("./components/CheckpointFilePane"));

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
const MIN_RIGHT_WIDTH = 260;
/** The centre never gets narrower than this, so there is always room to drag back. */
const MIN_CENTER_WIDTH = 240;

function loadPanelWidth(key: string, fallback: number, min: number): number {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(parsed)) return Math.max(min, parsed);
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

export default function App() {
  // First, because it looks at whether anything was saved before.
  const [firstRun, setFirstRun] = useState<FirstRun>(() => loadFirstRun());
  const [clis, setClis] = useState<DetectedCli[]>([]);
  const [installDialog, setInstallDialog] = useState<CliId | null>(null);
  /** CLIs being installed, each with the terminal that does it. */
  const [installing, setInstalling] = useState<{ cli: CliId; sessionId: string }[]>([]);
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
  const [rightTab, setRightTab] = useState<"explorer" | "git" | "history" | "preview" | "team">("explorer");
  const [historyFocus, setHistoryFocus] = useState<{ refName: string } | null>(null);
  /** Open dialog about one session. */
  const [sessionDialog, setSessionDialog] = useState<{ kind: "handoff" | "remote"; id: string } | null>(null);
  const [collabIds, setCollabIds] = useState<string[]>(loadCollabProjects);
  const [leftWidth, setLeftWidth] = useState<number>(() =>
    loadPanelWidth(LEFT_WIDTH_KEY, DEFAULT_LEFT_WIDTH, MIN_LEFT_WIDTH)
  );
  const [rightWidth, setRightWidth] = useState<number>(() =>
    loadPanelWidth(RIGHT_WIDTH_KEY, DEFAULT_RIGHT_WIDTH, MIN_RIGHT_WIDTH)
  );
  const [resizingSide, setResizingSide] = useState<"left" | "right" | null>(null);
  const [previewUrlByProject, setPreviewUrlByProject] = useState<Record<string, string>>({});
  const [gitRefreshTick, setGitRefreshTick] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [ownRoles, setOwnRoles] = useState<Role[] | null>(loadRoles);
  useEffect(() => saveRoles(ownRoles), [ownRoles]);
  // 콜백 안에서도 지금 언어를 쓰도록 ref 로 들고 있는다.
  const langRef = useRef(settings.language);
  langRef.current = settings.language;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** Changes when the user sets a shortcut, so the keys shown on buttons follow. */
  const ownShortcuts = useShortcuts();
  /** Put the cursor in the file name search once the panel is there. */
  const [findFile, setFindFile] = useState(false);
  const [foundName, setFoundName] = useState<SymbolResults | null>(null);
  const [quickPrompts, setQuickPrompts] = useState<QuickPrompt[]>(() => loadQuickPrompts());
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadCustomPresets());
  const [customClis, setCustomClis] = useState<CustomCli[]>(loadCustomClis);
  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  /** Last request to move to another instruction in the answers. */
  const [jump, setJump] = useState<{ sessionId: string; direction: -1 | 1; seq: number } | null>(null);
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
    const update = () => setWindowFocused(document.hasFocus());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);

  useEffect(() => saveCustomClis(customClis), [customClis]);

  useEffect(() => {
    if (!resizingSide) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMove = (e: MouseEvent) => {
      const room = window.innerWidth - MIN_CENTER_WIDTH - 24;
      if (resizingSide === "left") {
        const other = rightOpen ? rightWidth : 0;
        setLeftWidth(Math.max(MIN_LEFT_WIDTH, Math.min(room - other, e.clientX)));
      } else {
        setRightWidth(
          Math.max(MIN_RIGHT_WIDTH, Math.min(room - leftWidth, window.innerWidth - e.clientX))
        );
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
  }, [resizingSide, rightOpen, leftWidth, rightWidth]);

  const fontSize = settings.fontSize;
  const setFontSize = useCallback((updater: (prev: number) => number) => {
    setSettings((s) => ({ ...s, fontSize: updater(s.fontSize) }));
  }, []);

  const refreshClis = useCallback(() => {
    void detectClis()
      .then((next) => setClis((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)))
      .catch(() => setClis([]));
  }, []);

  // Also look again when the user comes back, perhaps from installing one in another terminal.
  useEffect(() => {
    refreshClis();
    window.addEventListener("focus", refreshClis);
    return () => window.removeEventListener("focus", refreshClis);
  }, [refreshClis]);

  const isInstalling = installing.length > 0;
  useEffect(() => {
    if (!isInstalling) return;
    const timer = setInterval(refreshClis, 2000);
    return () => clearInterval(timer);
  }, [isInstalling, refreshClis]);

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

  const checks = useChecks((command) =>
    showNotice(tr(langRef.current, "검사 실패", "Check failed"), command)
  );
  const autoCheckRef = useRef<(sessionId: string) => void>(() => {});
  autoCheckRef.current = (sessionId) => {
    const session = sessions.find((s) => s.id === sessionId);
    const config = session && checks.configs[session.projectId];
    if (session && config?.auto) void checks.run(sessionRoot(session), config.command, true);
  };

  // Agents can start other agents, and the daemon records what every agent changed.
  useEffect(() => {
    const stops = [
      onSessionSpawned((meta) => {
        addSessions([meta], (list) => list.map((s) => ({ ...s, reattached: true })));
      }),
      onHistorySaved((sessionId) => {
        setGitRefreshTick((n) => n + 1);
        autoCheckRef.current(sessionId);
      }),
    ];
    return () => stops.forEach((stop) => void stop.then((f) => f()).catch(() => {}));
  }, [addSessions]);

  const setProjectCollab = useCallback((projectId: string, on: boolean) => {
    setCollabIds((prev) => {
      const rest = prev.filter((id) => id !== projectId);
      return on ? [...rest, projectId] : rest;
    });
  }, []);
  useEffect(() => listenForDroppedFiles(), []);

  // The daemon forgets this when it restarts, so it is told again whenever sessions change.
  const sessionCount = sessions.length;
  const roles = useMemo(() => ownRoles ?? defaultRoles(settings.language, clis), [ownRoles, settings.language, clis]);
  const startRoles = useMemo(() => usableRoles(roles, clis), [roles, clis]);

  useEffect(() => {
    saveCollabProjects(collabIds);
    if (sessionCount > 0) void setCollab(collabIds, settings.language === "ko", startRoles).catch(() => {});
  }, [collabIds, sessionCount, settings.language, startRoles]);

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
    applyTheme(settings.palette, resolveTheme(settings.theme));
    document.documentElement.lang = settings.language;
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
    const picked = await pickProjectDirectory(langRef.current);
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
        modelArgs: options?.modelArgs,
        initialInput,
        worktreePath,
        worktreeBranch,
        status: "idle",
        statusMessage: worktreeBranch ?? null,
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
    forgetConversation(sessionId);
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

  const showNoticeRef = useRef<(title: string, body: string) => void>(() => {});
  const [renewing, setRenewing] = useState(false);
  const [renewals, setRenewals] = useState(0);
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
    }).catch((err) =>
      showNoticeRef.current(tr(langRef.current, "백그라운드를 끄지 못했습니다", "Could not stop the background process"), String(err))
    );
  }, [activeProjectId]);

  /** Replace the background process of an older version and open every session again. */
  const renewDaemon = async () => {
    const live = new Set((await listSessions()).map((m) => m.session_id));
    const conversations = await shownConversations(sessionsRef.current.filter((s) => live.has(s.id)));
    await shutdownDaemon();
    // The new process has to know this before the agents start.
    await setCollab(collabIds, settings.language === "ko", startRoles).catch(() => {});
    setSessions((prev) => prev.map((s) => (live.has(s.id) ? startedAgain(s, conversations.get(s.id)) : s)));
    setRenewals((n) => n + 1);
    setSettingsOpen(false);
  };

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

  const isBusy = (status: string) => status === "working" || status === "blocked";
  const finishedUnseen = (s: TerminalSession, update: StatusUpdate) =>
    Boolean(s.command) &&
    update.source === "osc" &&
    isBusy(s.status) &&
    !isBusy(update.status) &&
    !(visibleIdsRef.current.has(s.id) && document.hasFocus());

  const handleStatusChange = useCallback((sessionId: string, update: StatusUpdate) => {
    setSessions((prev) => {
      const target = prev.find((s) => s.id === sessionId);
      // Output alone doesn't tell what an unfamiliar CLI is doing.
      if (target && update.source === "heuristic" && isStatusUnknown(target)) return prev;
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
              statusKnown: s.statusKnown || update.source === "osc",
              unseenSince: finishedUnseen(s, update) ? Date.now() : isBusy(update.status) ? undefined : s.unseenSince,
            }
          : s
      );
    });
  }, []);

  const [quickFolder, setQuickFolder] = useState<string | null>(loadQuickFolder);
  useEffect(() => saveQuickFolder(quickFolder), [quickFolder]);
  const chooseQuickFolder = useCallback(async () => {
    const picked = await pickQuickDirectory(langRef.current);
    if (picked) setQuickFolder(picked);
  }, []);

  /** `folder` is null for the home folder. */
  const launchQuickChat = useCallback(
    async (title: string, command?: string, initialInput?: string, folder: string | null = quickFolder) => {
      if (folder && !(await isDirectory(folder))) {
        showNotice(
          tr(langRef.current, "빠른 질문 폴더를 찾을 수 없습니다", "The Quick Chat folder is missing"),
          tr(langRef.current, "옮겼거나 지운 폴더입니다. 왼쪽에서 다시 골라 주세요.", "It was moved or deleted. Choose it again on the left.")
        );
        return null;
      }
      const cwd = folder ?? (await getDefaultCwd().catch(() => "."));
      const id = `sess-qc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const next: TerminalSession = {
        id,
        projectId: QUICK_CHAT_PROJECT_ID,
        title,
        cwd,
        command,
        initialInput,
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
      return id;
    },
    [splitOpen, activeSessionByProject, secondarySessionByProject, quickFolder]
  );

  // Say so once a CLI is ready, and stop looking when its terminal is closed.
  useEffect(() => {
    if (installing.length === 0) return;
    const ready = installing.filter((i) => clis.some((c) => c.id === i.cli && c.installed));
    const waiting = installing.filter((i) => !ready.includes(i) && sessions.some((s) => s.id === i.sessionId));
    if (waiting.length === installing.length) return;
    setInstalling(waiting);
    for (const { cli } of ready) {
      const name = AGENT_CLIS.find((a) => a.id === cli)!.name;
      showNotice(
        tr(langRef.current, `${name}를 쓸 수 있습니다`, `${name} is ready`),
        tr(langRef.current, "처음 시작하면 로그인을 안내합니다.", "It asks you to sign in when you first start it.")
      );
    }
  }, [installing, clis, sessions]);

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

  // 독립 작업 공간에서 도는 세션이면 그 폴더의 파일과 변경 내용을 본다.
  const activeSession = activeProjectSessions.find((s) => s.id === activeSessionId) ?? null;
  const inspectedProject =
    activeProject && activeSession?.worktreePath
      ? {
          ...activeProject,
          path: activeSession.worktreePath,
          branch: activeSession.worktreeBranch ?? activeProject.branch,
        }
      : activeProject;
  const inspectedPath = inspectedProject?.path ?? null;
  const inspectedPathRef = useRef(inspectedPath);
  inspectedPathRef.current = inspectedPath;
  const fileTabs = useFileTabs(inspectedPath);
  const { showTerminal: hideFiles } = fileTabs;
  // Each request puts the keyboard in the active terminal, even if it was already on screen.
  const [focusTick, setFocusTick] = useState(0);
  const focusTerminal = useCallback(() => setFocusTick((n) => n + 1), []);
  const showTerminal = useCallback(() => {
    hideFiles();
    focusTerminal();
  }, [hideFiles, focusTerminal]);
  /** Sessions showing their answers as a page instead of the terminal. */
  const [answerViews, setAnswerViews] = useState<ReadonlySet<string>>(() => new Set());
  const showAnswers = useCallback((sessionId: string, on: boolean) => {
    setAnswerViews((prev) => {
      const next = new Set(prev);
      if (on) next.add(sessionId);
      else next.delete(sessionId);
      return next;
    });
    if (!on) setFocusTick((n) => n + 1);
  }, []);
  const dialogOpen =
    installDialog !== null || renewing || settingsOpen || shortcutsOpen || rolesOpen || paletteOpen || modalProjectId !== null || sessionDialog !== null;

  const git = useGitStatus(inspectedPath, gitRefreshTick, (path, isGitRepo, branch) => {
    // An isolated workspace has its own branch; the sidebar shows the project's.
    setProjects((prev) =>
      prev.some((p) => p.path === path && (p.isGitRepo !== isGitRepo || p.branch !== branch))
        ? prev.map((p) => (p.path === path ? { ...p, isGitRepo, branch } : p))
        : prev
    );
  });
  const changedCount = git.files.length;

  const updateFirstRun = useCallback((next: FirstRun) => {
    saveFirstRun(next);
    setFirstRun(next);
  }, []);
  const guideProject = activeProject ?? projects[0] ?? null;
  const isAgent = (s: TerminalSession) => s.projectId === guideProject?.id && replyCli(s.command) !== null;
  const guideAgent = activeSession && isAgent(activeSession) ? activeSession : (sessions.filter(isAgent).pop() ?? null);
  const reviewed = useReviewedFiles(git);
  const work = useReviewQueue(sessions, gitRefreshTick, windowFocused ? activeSessionId : null, reviewed);
  const { check: checkReviewed } = work;
  useEffect(() => void checkReviewed(), [checkReviewed, git.files]);
  const queue = reviewQueue(sessions, work.pending);
  const nextQueued = nextInQueue(queue, activeSessionId);
  const { noteFiles } = checks;
  useEffect(() => {
    if (git.path) void noteFiles(git.path, git.files);
  }, [git.path, git.files, gitRefreshTick, noteFiles]);

  // An answer without changes is done with once it has been on screen.
  const onScreen = [activeSessionId, effectiveSecondaryId].filter(Boolean).join("\n");
  const unseenOnScreen =
    windowFocused && sessions.some((s) => s.unseenSince && onScreen.split("\n").includes(s.id));
  useEffect(() => {
    if (!unseenOnScreen) return;
    const ids = onScreen.split("\n");
    setSessions((prev) => prev.map((s) => (ids.includes(s.id) && s.unseenSince ? { ...s, unseenSince: undefined } : s)));
  }, [unseenOnScreen, onScreen]);

  const taskFiles = work.seenFiles;
  const inTask = (path: string) => (taskFiles?.includes(path) ? 0 : 1);
  /** Go to where a name is defined, or list every place in the project search. */
  const followName = async (at: NameAt, from: Place) => {
    if (!inspectedPath) return;
    try {
      const found = await findSymbol(inspectedPath, at.name);
      if (inspectedPathRef.current !== inspectedPath) return;
      const target = definitionFor(at, from.path, found.matches);
      if (target) return fileTabs.jump(target.rel_path, target.line_number, from);
      setFoundName({ ...found, name: at.name, from });
      setRightTab("explorer");
      setRightOpen(true);
    } catch (err) {
      showNotice(tr(langRef.current, "찾지 못했습니다", "Could not search"), String(err));
    }
  };
  /** Mark a file from its comparison, then go on to the next one or to the commit form. */
  const reviewFile = async (path: string, on: boolean) => {
    try {
      await reviewed.setReviewed([path], on);
    } catch (err) {
      showNotice(tr(langRef.current, "표시하지 못했습니다", "Could not mark the file"), String(err));
      return;
    }
    if (!on) return;
    const paths = git.files.map((f) => f.path).sort((a, b) => inTask(a) - inTask(b));
    const next = nextUnreviewed(paths, path, (p) => Boolean(reviewed.marks[p]));
    if (next) {
      fileTabs.open(next, "diff");
    } else {
      setRightTab("git");
      setRightOpen(true);
    }
  };
  const reviewOf = (tab: FileTab) =>
    tab.root === git.path && git.files.some((f) => f.path === tab.path)
      ? {
          checked: Boolean(reviewed.marks[tab.path]),
          onReview: (on: boolean) => void reviewFile(tab.path, on),
        }
      : null;
  const visibleTabs = fileTabs.tabs.filter((t) => t.root === inspectedPath);

  // 다른 작업을 고르면 파일 대신 그 작업의 터미널을 보여 준다.
  useEffect(() => showTerminal(), [activeSessionId, showTerminal]);

  const teamShown = Boolean(activeProject);
  useEffect(() => {
    if (rightTab === "team" && !teamShown) setRightTab("explorer");
  }, [rightTab, teamShown]);
  const sendToActiveAgent = (prompt: string, title: string) => {
    if (!activeSessionId || !activeWorkspaceId) return;
    void submitPrompt(activeSessionId, prompt);
    focusTerminal();
    showNotice(title, prompt);
  };
  showNoticeRef.current = (title, body) => showNotice(title, body);
  const showNotice = (title: string, body: string) => {
    const toastId = `toast-${Date.now()}`;
    setToasts((list) => [
      ...list.slice(-3),
      {
        id: toastId,
        projectId: activeWorkspaceId ?? "",
        sessionId: activeSessionId ?? "",
        title,
        body,
        kind: "done",
      },
    ]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== toastId)), 4000);
  };

  const closeSessionDialog = useCallback(() => {
    setSessionDialog(null);
    focusTerminal();
  }, [focusTerminal]);
  const saveCheckpoint = async () => {
    if (!inspectedPath) return;
    try {
      const cp = await createGitCheckpoint(inspectedPath);
      setGitRefreshTick((n) => n + 1);
      setHistoryFocus({ refName: cp.ref_name });
      setRightTab("history");
      setRightOpen(true);
    } catch (err) {
      showNotice(tr(langRef.current, "체크포인트를 저장하지 못했습니다", "Could not save the checkpoint"), String(err));
    }
  };
  const dialogSession = sessionDialog ? (sessions.find((s) => s.id === sessionDialog.id) ?? null) : null;

  // ⌘W (macOS 메뉴) / Ctrl+Shift+W: 앱을 끄지 않고 보고 있는 파일 탭이나 포커스된 터미널 탭(세션)만 닫는다.
  // 2분할이면 키보드 포커스가 있는 쪽 패인을 닫고, 없으면 주 패인을 닫는다.
  const closeFocusedTabRef = useRef<() => void>(() => {});
  closeFocusedTabRef.current = () => {
    if (document.querySelector(".reynr-overlay")) return;
    if (fileTabs.active) {
      fileTabs.close(fileTabs.active.id);
      return;
    }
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

  const openQueued = (s: TerminalSession) => {
    if (s.status === "blocked") showAnswers(s.id, false); // questions are answered in the terminal
    setActiveProjectId(s.projectId);
    setActiveSessionByProject((prev) => ({ ...prev, [s.projectId]: s.id }));
    showTerminal();
    if (s.status !== "blocked" && work.pending[s.id]) {
      setRightTab("git");
      setRightOpen(true);
    }
  };
  const openNextWaitingRef = useRef<() => void>(() => {});
  openNextWaitingRef.current = () => {
    if (nextQueued) openQueued(nextQueued);
  };

  /** Go to the previous or next instruction. Full-screen CLIs keep theirs only in the answers. */
  const jumpInstructionRef = useRef<(direction: -1 | 1) => void>(() => {});
  jumpInstructionRef.current = (direction) => {
    if (!activeSession || fileTabs.active) return;
    const { id, command } = activeSession;
    if (replyCli(command) && answerViews.has(id)) {
      setJump({ sessionId: id, direction, seq: Date.now() });
    } else if (replyCli(command) && isFullScreen(id)) {
      if (direction < 0) showAnswers(id, true);
    } else {
      jumpToEntered(id, direction);
    }
  };

  const openTask = (session: TerminalSession | undefined) => {
    if (!session) return;
    setActiveSessionByProject((prev) => ({ ...prev, [session.projectId]: session.id }));
    showTerminal();
  };
  const stepTask = (step: -1 | 1) => {
    const n = activeProjectSessions.length;
    const at = activeProjectSessions.findIndex((s) => s.id === activeSessionId);
    if (n > 0) openTask(activeProjectSessions[(at + step + n) % n]);
  };
  const stepProject = (step: -1 | 1) => {
    const n = projects.length;
    if (n === 0) return;
    const at = projects.findIndex((p) => p.id === activeWorkspaceId);
    // From the quick questions, which are above the projects.
    setActiveProjectId(projects[at < 0 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n].id);
    showTerminal();
  };
  const togglePanel = (tab: typeof rightTab) => {
    setRightTab(tab);
    setRightOpen(!(rightOpen && rightTab === tab));
  };
  const actions: Record<ShortcutId, () => void> = {
    palette: () => setPaletteOpen((v) => !v),
    goToFile: () => {
      if (!activeProject) return;
      setRightTab("explorer");
      setRightOpen(true);
      setFindFile(true);
    },
    back: () => fileTabs.back(),
    nextWaiting: () => openNextWaitingRef.current(),
    prevTask: () => stepTask(-1),
    nextTask: () => stepTask(1),
    prevProject: () => stepProject(-1),
    nextProject: () => stepProject(1),
    prevInstruction: () => jumpInstructionRef.current(-1),
    nextInstruction: () => jumpInstructionRef.current(1),
    answers: () => {
      if (!activeSession || !replyCli(activeSession.command)) return;
      hideFiles();
      showAnswers(activeSession.id, Boolean(fileTabs.active) || !answerViews.has(activeSession.id));
    },
    split: () => setSplitOpen((v) => !v),
    panel: () => setRightOpen((v) => !v),
    explorer: () => togglePanel("explorer"),
    changes: () => togglePanel("git"),
    history: () => togglePanel("history"),
    preview: () => togglePanel("preview"),
    newTask: () => activeProject && setModalProjectId(activeProject.id),
    newTerminal: () => {
      const title = t(settings.language, "plainShell");
      if (activeWorkspaceId === QUICK_CHAT_PROJECT_ID) void launchQuickChat(title);
      else if (activeProject) void launchSession(activeProject.id, title);
    },
    checkpoint: () => {
      if (activeProject?.isGitRepo) void saveCheckpoint();
    },
    settings: () => setSettingsOpen((v) => !v),
    shortcuts: () => setShortcutsOpen((v) => !v),
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const onShortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onShortcutRef.current = (e) => {
    const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!mod || e.altKey) return;
    const target = e.target as HTMLElement;
    // The file editor has some of these keys for itself, such as ⌘/ for a comment.
    if (e.defaultPrevented && target.closest(".cm-editor")) return;

    const isKey = (keys: string, ...codes: string[]) => keys.includes(e.key) || codes.includes(e.code);
    const found = matchShortcut(e);
    if (found) {
      // Moving the cursor and selecting in a text field stay as they are.
      const field = target.closest("input, textarea, .cm-editor");
      if (e.key.startsWith("Arrow") && field && !field.classList.contains("xterm-helper-textarea")) return;
      e.preventDefault();
      // Behind a popup nothing else should happen.
      const popup = document.querySelector(".reynr-overlay") !== null;
      if (typeof found !== "string") {
        if (!popup) openTask(activeProjectSessions[found.task - 1]);
      } else if (!popup || found === "palette" || found === "settings" || found === "shortcuts") {
        actions[found]();
      }
    } else if (!mac && e.shiftKey && e.key.toLowerCase() === "w") {
      // Windows/Linux: Ctrl+W 는 셸의 단어 지우기라 그대로 두고 Ctrl+Shift+W 로 탭을 닫는다.
      e.preventDefault();
      closeFocusedTabRef.current();
    } else if (isKey("=+", "Equal", "NumpadAdd")) {
      e.preventDefault();
      setFontSize((n) => Math.min(22, n + 1));
    } else if (isKey("-_", "Minus", "NumpadSubtract")) {
      e.preventDefault();
      setFontSize((n) => Math.max(10, n - 1));
    } else if (!e.shiftKey && isKey("0", "Digit0", "Numpad0")) {
      e.preventDefault();
      setFontSize(() => 13);
    }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      onShortcutRef.current(e);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const paletteItems = useMemo<CommandPaletteItem[]>(() => {
    const isKo = settings.language === "ko";
    const items: CommandPaletteItem[] = [];

    if (activeProject) {
      items.push({
        id: "act-new-session",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "새 작업 시작" : "Start new task",
        detail: activeProject.name,
        shortcut: shortcutText("newTask"),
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
      id: "act-first-run",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "첫 실행 안내 다시 보기" : "Show the getting started guide",
      keywords: "help tutorial welcome first run 도움말 처음",
      onSelect: () => updateFirstRun({ startedAt: Date.now(), ended: false }),
    });

    items.push({
      id: "act-toggle-split",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? (splitOpen ? "2분할 닫기" : "2분할 열기") : splitOpen ? "Close split view" : "Open 2-pane split",
      shortcut: shortcutText("split"),
      keywords: "split pane two",
      onSelect: () => setSplitOpen((v) => !v),
    });

    items.push({
      id: "act-toggle-preview",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "앱 내 localhost 미리보기 전환" : "Toggle localhost mini preview",
      shortcut: shortcutText("preview"),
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
      label: isKo ? "변경 패널 전환" : "Toggle changes panel",
      shortcut: shortcutText("changes"),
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

    if (activeProject) {
      items.push({
        id: "act-history",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "기록 보기 (작업·체크포인트)" : "Show history (tasks and checkpoints)",
        shortcut: shortcutText("history"),
        keywords: "history checkpoint undo restore 기록 체크포인트 되돌리기",
        onSelect: () => {
          setRightTab("history");
          setRightOpen(true);
        },
      });
    }

    if (activeProject && activeProject.isGitRepo) {
      items.push({
        id: "act-checkpoint",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "체크포인트 저장" : "Save Git checkpoint now",
        detail: activeProject.name,
        shortcut: shortcutText("checkpoint"),
        keywords: "checkpoint snapshot backup git",
        onSelect: () => void saveCheckpoint(),
      });
    }

    items.push({
      id: "act-settings",
      group: isKo ? "빠른 실행" : "Quick Actions",
      label: isKo ? "설정 열기" : "Open settings",
      shortcut: shortcutText("settings"),
      keywords: "settings theme language cli daemon",
      onSelect: () => setSettingsOpen(true),
    });

    const more: [ShortcutId, boolean, string][] = [
      ["newTerminal", activeWorkspaceId !== null, "new shell terminal 터미널 셸"],
      ["goToFile", activeProject !== null, "open file name quick 파일 열기"],
      ["answers", Boolean(activeSession && replyCli(activeSession.command)), "answers terminal reply 답변"],
      ["prevTask", activeProjectSessions.length > 1, "previous task tab"],
      ["nextTask", activeProjectSessions.length > 1, "next task tab"],
      ["panel", true, "side panel right 패널"],
      ["explorer", true, "files explorer tree 파일"],
      ["shortcuts", true, "keyboard shortcuts keys hotkey 키보드"],
    ];
    for (const [id, useful, keywords] of more) {
      if (!useful) continue;
      items.push({
        id: `act-key-${id}`,
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: shortcutLabel(id, settings.language),
        shortcut: shortcutText(id),
        keywords,
        onSelect: () => actionsRef.current[id](),
      });
    }

    if (nextQueued) {
      items.push({
        id: "act-next-waiting",
        group: isKo ? "빠른 실행" : "Quick Actions",
        label: isKo ? "다음 확인할 작업 열기" : "Open the next task to review",
        shortcut: shortcutText("nextWaiting"),
        keywords: "next waiting blocked attention approve review 확인",
        onSelect: () => openNextWaitingRef.current(),
      });
    }

    if (activeSessionId) {
      for (const [direction, label, id] of [
        [-1, isKo ? "이전 지시로 이동" : "Go to the previous instruction", "prevInstruction"],
        [1, isKo ? "다음 지시로 이동" : "Go to the next instruction", "nextInstruction"],
      ] as const) {
        items.push({
          id: `act-jump-${direction}`,
          group: isKo ? "빠른 실행" : "Quick Actions",
          label,
          shortcut: shortcutText(id),
          keywords: "jump previous next prompt instruction 지시",
          onSelect: () => jumpInstructionRef.current(direction),
        });
      }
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
          showTerminal();
        },
      });
    }

    return items;
  }, [
    settings.language,
    activeProject,
    activeSessionId,
    ownShortcuts,
    activeSession,
    splitOpen,
    rightOpen,
    rightTab,
    projects,
    sessions,
    nextQueued,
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
        "bg-canvas text-zinc-100"
      }`}
    >
      {/* Top Bar */}
      {/* Keeps the drag going over the preview frame and the terminals. */}
      {resizingSide && <div className="fixed inset-0 z-50 cursor-col-resize" />}
      <header
        data-tauri-drag-region
        className={`h-11 shrink-0 pr-2.5 flex items-center justify-between gap-2 text-zinc-100 ${mac ? "pl-[84px]" : "pl-3"}`}
      >
        <div data-tauri-drag-region className="flex-1 flex items-center gap-2 min-w-0">
          <img src={logoUrl} alt="Reynr" className="w-6 h-6 shrink-0 pointer-events-none" />
          {!activeProject && (
            <span data-tauri-drag-region className="text-[13px] font-semibold shrink-0">Reynr</span>
          )}
          {updateInfo && (
            <button
              type="button"
              onClick={() => void openExternalUrl(updateInfo.url)}
              className="px-2 py-0.5 rounded-full border border-blue-500/60 bg-blue-950/40 text-blue-300 text-[11px] hover:border-blue-400 shrink-0 transition"
              title={tr(settings.language, "GitHub Releases에서 새 버전 보기", "See the new version on GitHub Releases")}
            >
              v{updateInfo.version}
            </button>
          )}
          {activeProject && (
            <>
              <span data-tauri-drag-region className="text-[13px] font-medium text-zinc-100 truncate">
                {activeProject.name}
              </span>
              {activeProject.branch && (
                <span className="flex items-center gap-1 text-xs text-zinc-500 shrink-0">
                  <LineIcon name="branch" className="w-3 h-3" />
                  {activeProject.branch}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {activeProjectUrl && (
            <div className="flex items-center h-7 rounded-lg overflow-hidden text-xs text-zinc-400">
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
                className="h-full flex items-center gap-1.5 px-2.5 hover:bg-raised hover:text-zinc-100 transition"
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
                className="h-full px-1.5 hover:bg-raised hover:text-zinc-100 transition"
                title={tr(settings.language, `외부 브라우저에서 열기: ${activeProjectUrl}`, `Open in browser: ${activeProjectUrl}`)}
              >
                <LineIcon name="external" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="reynr-icon-btn"
            aria-label="Command Palette"
            title={withShortcut(shortcutLabel("palette", settings.language), "palette")}
          >
            <LineIcon name="search" />
            <span className="text-[11px] text-zinc-500">{shortcutText("palette")}</span>
          </button>
          {activeProject && activeProject.isGitRepo && (
            <button
              type="button"
              onClick={() => void saveCheckpoint()}
              className="reynr-icon-btn"
              title={withShortcut(tr(settings.language, "지금 상태를 저장하고 기록에서 보기", "Save the current state and show it in History"), "checkpoint")}
            >
              <LineIcon name="flag" />
              <span>{t(settings.language, "checkpoint")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            className="reynr-icon-btn"
            data-on={splitOpen}
            aria-pressed={splitOpen}
            title={withShortcut(t(settings.language, "splitView"), "split")}
            aria-label={t(settings.language, "splitView")}
          >
            <LineIcon name="split" />
          </button>
          {/* 탐색·변경·미리보기 탭은 오른쪽 패널 위에만 둔다. 헤더에는 패널 열고 닫기 하나만. */}
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="reynr-icon-btn"
            data-on={rightOpen}
            aria-pressed={rightOpen}
            title={withShortcut(
              rightOpen
                ? tr(settings.language, "오른쪽 패널 닫기", "Hide the right panel")
                : tr(settings.language, "오른쪽 패널 열기", "Show the right panel"),
              "panel"
            )}
          >
            <LineIcon name="panel" />
            {!rightOpen && changedCount > 0 && (
              <span className="px-1.5 rounded-full bg-zinc-800 text-zinc-200 text-[11px] font-semibold">
                {changedCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* 3-Panel Body */}
      <div className="flex-1 flex min-h-0 relative px-1.5 pb-1.5">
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
          nextWaitingShortcut={shortcutText("nextWaiting")}
          queue={queue.map((s) => {
            const check = checks.results[sessionRoot(s)];
            return {
              session: s,
              files: work.pending[s.id]?.files ?? 0,
              checkFailed: Boolean(work.pending[s.id]) && check?.state === "failed" && !check.stale,
            };
          })}
          onOpenQueued={openQueued}
          onResumeInterrupted={(ids) => void resumeInterrupted(ids)}
          onDismissInterrupted={dismissInterrupted}
          activeSessionId={activeSessionId}
          secondarySessionId={effectiveSecondaryId}
          clis={clis}
          newTaskShortcut={shortcutText("newTask")}
          notificationsEnabled={notificationsEnabled}
          onToggleNotifications={() => setNotificationsEnabled((v) => !v)}
          onInstallCli={setInstallDialog}
          showUsage={settings.showUsage}
          usageRefresh={sessions.filter((s) => s.status === "working").length}
          onOpenSettings={() => setSettingsOpen(true)}
          onAddProject={() => void handleAddProject()}
          onRemoveProject={handleRemoveProject}
          onSelectProject={(projectId) => setActiveProjectId(projectId)}
          onSelectSession={(projectId, sessionId) => {
            setActiveProjectId(projectId);
            setActiveSessionByProject((prev) => ({ ...prev, [projectId]: sessionId }));
            showTerminal();
          }}
          onCloseSession={closeSession}
          onOpenNewSession={(projectId) => setModalProjectId(projectId)}
          onLaunchQuickChat={(title, command) => void launchQuickChat(title, command)}
          quickFolder={quickFolder}
          onChooseQuickFolder={() => void chooseQuickFolder()}
          onResetQuickFolder={() => setQuickFolder(null)}
          onOpenProjectWindow={(projectId, projectName) => {
            void openProjectWindow(projectId, projectName);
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
          className={`w-1.5 shrink-0 cursor-col-resize rounded-full transition-colors ${
            resizingSide === "left"
              ? "bg-blue-500"
              : "bg-transparent hover:bg-blue-500/50"
          }`}
        />

        {/* Center Terminal Workspace — ALL sessions across ALL projects remain mounted */}
        <div className="reynr-card flex-1 flex flex-col min-w-60 min-h-0">
          {!firstRun.ended && (
            <FirstRunGuide
              lang={settings.language}
              startedAt={firstRun.startedAt}
              hasCli={clis.some((c) => c.installed) || customClis.length > 0}
              project={guideProject}
              needsGit={guideProject !== null && git.path === guideProject.path && !git.isRepo}
              agent={guideAgent}
              welcome={!activeWorkspaceId}
              onInstallCli={() => setInstallDialog((clis.find((c) => !c.installed)?.id ?? "claude") as CliId)}
              onAddFolder={() => void handleAddProject()}
              onGitStarted={() => setGitRefreshTick((n) => n + 1)}
              onNewTask={() => guideProject && setModalProjectId(guideProject.id)}
              onShowAgent={() => {
                if (!guideAgent) return;
                setActiveProjectId(guideAgent.projectId);
                setActiveSessionByProject((prev) => ({ ...prev, [guideAgent.projectId]: guideAgent.id }));
                showAnswers(guideAgent.id, false);
                showTerminal();
              }}
              onShowTask={(task) => {
                if (guideProject) setActiveProjectId(guideProject.id);
                setHistoryFocus({ refName: task.ref_name });
                setRightTab("history");
                setRightOpen(true);
              }}
              onEnd={() => {
                updateFirstRun({ ...firstRun, ended: true });
                focusTerminal();
              }}
            />
          )}
          {visibleTabs.length > 0 && (
            <FileTabStrip
              lang={settings.language}
              tabs={visibleTabs}
              activeId={fileTabs.active?.id ?? null}
              terminalTitle={activeSession ? displaySessionTitle(settings.language, activeSession.title) : null}
              terminalDot={activeSession ? STATUS_BADGE[activeSession.status].dot : null}
              onShowTerminal={showTerminal}
              onActivate={fileTabs.activate}
              onClose={fileTabs.close}
            />
          )}
          <main className="flex-1 flex min-w-0 min-h-0 relative">
          {!activeWorkspaceId ? (
            <div className="reynr-glow flex-1 flex items-center justify-center p-6 text-zinc-100">
              <div className="max-w-md w-full space-y-5">
                <div className="text-center space-y-2">
                  <img src={logoUrl} alt="" className="w-24 h-24 mx-auto" />
                  <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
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

                <ul className="mx-auto max-w-72">
                  {clis.map((cli) => (
                    <li key={cli.id} className="h-10 flex items-center gap-3 text-[13px]">
                      <SessionKindIcon command={cli.id} className="w-4 h-4" />
                      <span className="flex-1 truncate text-zinc-200">{cli.name}</span>
                      {cli.installed ? (
                        <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <button type="button" onClick={() => setInstallDialog(cli.id as CliId)} className="reynr-btn-soft">
                          {tr(settings.language, "설치", "Install")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAddProject()}
                    className="reynr-btn-primary"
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
                      className="reynr-btn-soft"
                    >
                      {t(settings.language, "quickChat")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : activeProjectSessions.length === 0 ? (
            <div className="reynr-glow flex-1 flex items-center justify-center p-6 text-center text-zinc-100">
              <div className="max-w-sm space-y-3">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {isQuickChat ? t(settings.language, "quickChat") : activeProject?.name}
                </h2>
                {(activeProject || quickFolder) && (
                  <p className="text-xs text-zinc-400 font-mono truncate">{activeProject?.path ?? quickFolder}</p>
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
                          className="reynr-btn-soft"
                        >
                          + {cli.name}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => void launchQuickChat(t(settings.language, "plainShell"))}
                      className="reynr-btn-soft"
                    >
                      + {t(settings.language, "plainShell")}
                    </button>
                  </div>
                ) : (
                  activeProject && (
                    <button
                      type="button"
                      onClick={() => setModalProjectId(activeProject.id)}
                      className={firstRun.ended ? "reynr-btn-primary" : "reynr-btn-soft"}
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
            const cli = replyCli(s.command);
            const answers = cli !== null && answerViews.has(s.id);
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
                  isSecondary ? "order-2 border-l border-hairline" : "order-1"
                }`}
              >
                <div
                  className="text-zinc-100 min-h-10 py-1.5 shrink-0 pl-3.5 pr-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, select")) return;
                    e.currentTarget.parentElement
                      ?.querySelector<HTMLElement>(".xterm-helper-textarea")
                      ?.focus();
                  }}
                >
                  <div className="flex items-center gap-2 min-w-28 max-w-full flex-1">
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
                    <StatusMark status={s.status} lang={settings.language} unknown={isStatusUnknown(s)} />
                    {s.worktreeBranch && (
                      <span className="text-zinc-500 font-mono truncate">{s.worktreeBranch}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1 ml-auto">
                    {cli && (
                      <div className="reynr-segment" role="group" aria-label={tr(settings.language, "보기", "View")}>
                        <button type="button" aria-pressed={!answers} onClick={() => showAnswers(s.id, false)}>
                          {tr(settings.language, "터미널", "Terminal")}
                        </button>
                        <button type="button" title={shortcutText("answers") || undefined} aria-pressed={answers} onClick={() => showAnswers(s.id, true)}>
                          {tr(settings.language, "답변", "Answers")}
                        </button>
                      </div>
                    )}
                    {cli && s.projectId !== QUICK_CHAT_PROJECT_ID && (
                      <button
                        type="button"
                        onClick={() => setSessionDialog({ kind: "handoff", id: s.id })}
                        className="reynr-icon-btn"
                        aria-label={tr(settings.language, "다른 작업에 맡기기", "Hand over to another task")}
                        title={tr(settings.language, "다른 작업에 맡기기", "Hand over to another task")}
                      >
                        <LineIcon name="handoff" />
                      </button>
                    )}
                    {remoteCommand(cli) && (
                      <button
                        type="button"
                        onClick={() => setSessionDialog({ kind: "remote", id: s.id })}
                        className="reynr-icon-btn"
                        aria-label={tr(settings.language, "다른 기기에서 이어 하기", "Continue on another device")}
                        title={tr(settings.language, "다른 기기에서 이어 하기", "Continue on another device")}
                      >
                        <LineIcon name="phone" />
                      </button>
                    )}
                    {s.worktreePath && s.worktreeBranch && activeProject && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const wtPath = s.worktreePath!;
                            const wtBranch = s.worktreeBranch!;
                            void mergeGitWorktree(activeProject.path, wtPath, wtBranch)
                              .then(async () => {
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
                                    body: tr(langRef.current, `${wtBranch} 병합 완료 (메인 브랜치에 반영되고 작업 공간이 정리되었습니다.)`, `${wtBranch} was merged into the main branch and the workspace was cleaned up.`),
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
                          className="reynr-btn-soft"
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
                            const toast = (title: string, body: string, kind: "done" | "blocked") => {
                              const id = `toast-${Date.now()}`;
                              setToasts((list) => [
                                ...list.slice(-3),
                                { id, projectId: activeProject.id, sessionId: "", title, body, kind },
                              ]);
                              setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 6000);
                            };
                            void removeGitWorktree(activeProject.path, wtPath, wtBranch).then(
                              (backedUp) => {
                                setGitRefreshTick((n) => n + 1);
                                if (backedUp)
                                  toast(
                                    tr(langRef.current, "작업 공간을 지웠습니다", "Workspace deleted"),
                                    tr(langRef.current, "병합하지 않은 내용은 기록에 백업했습니다.", "Unmerged changes are backed up in History."),
                                    "done"
                                  );
                              },
                              (err) => toast(tr(langRef.current, "작업 공간을 지우지 못했습니다", "Workspace not deleted"), String(err), "blocked")
                            );
                          }}
                          className="reynr-icon-btn"
                          title={tr(settings.language, "병합하지 않고 이 독립 작업 공간을 지웁니다. 바뀐 내용은 기록에 백업합니다", "Delete this isolated workspace without merging. Its changes are backed up in History")}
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
                          className="reynr-icon-btn"
                          title={tr(settings.language, "좌우 패인 교체", "Swap panes")}
                        >
                          <LineIcon name="swap" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => closeSession(s.id)}
                      className="text-zinc-500 hover:text-zinc-200 px-1"
                      title={tr(settings.language, "세션 종료", "Close session")}
                    >
                      <LineIcon name="close" />
                    </button>
                  </div>
                </div>
                <div
                  data-drop-terminal={s.id}
                  data-drop-label={tr(settings.language, "여기에 놓으면 경로를 넣습니다", "Drop to insert the path")}
                  className="relative flex-1 min-h-0 min-w-0 flex flex-col"
                >
                <TerminalPane
                  key={s.run ?? 0}
                  sessionId={s.id}
                  projectId={s.projectId}
                  title={s.title}
                  cwd={s.cwd}
                  command={s.command}
                  args={s.args}
                  modelArgs={s.modelArgs}
                  initialInput={s.initialInput}
                  worktreePath={s.worktreePath}
                  worktreeBranch={s.worktreeBranch}
                  reattached={s.reattached}
                  fontSize={fontSize}
                  fontFamily={terminalFontCss}
                  themeMode={terminalThemeMode}
                  palette={settings.palette}
                  lang={settings.language}
                  visible={isVisible}
                  layoutKey={`${splitOpen}-${rightOpen}-${rightTab}-${effectiveSecondaryId ?? ""}`}
                  focusRequest={
                    s.id === activeSessionId && isVisible && !answers && !fileTabs.active && !dialogOpen
                      ? focusTick
                      : null
                  }
                  onStatusChange={(u) => handleStatusChange(s.id, u)}
                  onUrlDetected={(url) => handleUrlDetected(s.id, url)}
                />
                {/* Covers the terminal, which keeps running at the same size underneath. */}
                {answers && isVisible && (
                  <Suspense fallback={null}>
                    <RepliesPane
                      key={`${s.id}-${s.run ?? 0}`}
                      lang={settings.language}
                      sessionId={s.id}
                      cli={cli}
                      cwd={s.cwd}
                      status={s.status}
                      statusMessage={s.statusMessage ?? undefined}
                      jump={jump?.sessionId === s.id ? jump : null}
                      focusRequest={s.id === activeSessionId && !fileTabs.active && !dialogOpen ? focusTick : null}
                      onShowTerminal={() => showAnswers(s.id, false)}
                      onRenew={() => setRenewing(true)}
                    />
                  </Suspense>
                )}
                </div>
                {cli && settings.showActivity && (
                  <ActivityStrip
                    lang={settings.language}
                    sessionId={s.id}
                    cli={cli}
                    cwd={s.cwd}
                    status={s.status}
                    visible={isVisible}
                    answers={answers}
                    onDone={focusTerminal}
                  />
                )}
              </div>
            );
          })}

          {/* Helpful right split placeholder when split is enabled with only 1 session */}
          {splitOpen && activeProject && activeProjectSessions.length === 1 && (
            <div className="order-2 flex-1 flex flex-col min-w-0 min-h-0 border-l border-hairline text-zinc-100">
              <div className="h-10 shrink-0 pl-3.5 pr-2 flex items-center justify-between text-xs">
                <span className="text-zinc-400">{t(settings.language, "secondaryPane")}</span>
                <button
                  type="button"
                  onClick={() => setSplitOpen(false)}
                  className="text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-zinc-800"
                >
                  {t(settings.language, "closeSplit")}
                </button>
              </div>
              <div className="reynr-glow flex-1 flex items-center justify-center p-6 text-center">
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
                      className="w-full py-2 px-3 rounded-md border border-zinc-700 bg-zinc-900 hover:border-zinc-600 hover:bg-zinc-800/60 text-xs font-medium text-zinc-100 transition"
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
                          className="w-full py-2 px-3 rounded-md border border-zinc-700 bg-zinc-900 hover:border-zinc-600 hover:bg-zinc-800/60 text-xs font-medium text-zinc-100 transition"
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
            {/* Open files cover the terminals, which keep running and keep their size underneath. */}
            {fileTabs.tabs.length > 0 && (
              <div
                className={`absolute inset-0 z-10 ${fileTabs.active ? "" : "invisible pointer-events-none"}`}
                style={
                  {
                    "--editor-font": terminalFontCss,
                    "--editor-size": `${fontSize}px`,
                  } as React.CSSProperties
                }
              >
                <Suspense fallback={null}>
                  {fileTabs.tabs.map((tab) =>
                    tab.checkpoint ? (
                      <CheckpointFilePane
                        key={tab.id}
                        lang={settings.language}
                        tab={tab}
                        checkpoint={tab.checkpoint}
                        visible={tab.id === fileTabs.active?.id}
                        onName={(at, from) => void followName(at, from)}
                        backTo={fileTabs.backTo}
                        onBack={fileTabs.back}
                      />
                    ) : isImage(tab.path) ? (
                      <ImageTabPane
                        key={tab.id}
                        lang={settings.language}
                        tab={tab}
                        visible={tab.id === fileTabs.active?.id}
                        review={reviewOf(tab)}
                      />
                    ) : (
                    <FileTabPane
                      key={tab.id}
                      lang={settings.language}
                      tab={tab}
                      visible={tab.id === fileTabs.active?.id}
                      confirmClose={tab.id === fileTabs.confirmCloseId}
                      hasActiveSession={Boolean(activeSessionId)}
                      review={reviewOf(tab)}
                      onOpenFile={(path) => fileTabs.open(path, hasPreview(path) ? "preview" : "edit")}
                      onName={(at, from) => void followName(at, from)}
                      backTo={fileTabs.backTo}
                      onBack={fileTabs.back}
                      onPatch={fileTabs.patch}
                      onCancelClose={() => fileTabs.setConfirmCloseId(null)}
                      onClose={fileTabs.forceClose}
                      onFileChanged={() => setGitRefreshTick((n) => n + 1)}
                      onNotice={showNotice}
                      onSendToAgent={(prompt) =>
                        sendToActiveAgent(prompt, tr(settings.language, "의견 전송됨", "Comment sent"))
                      }
                    />
                    )
                  )}
                </Suspense>
              </div>
            )}
          </main>
          {activeSessionId && activeWorkspaceId && !fileTabs.active && (
            <QuickPromptsBar
              lang={settings.language}
              prompts={quickPrompts}
              onSendPrompt={(prompt) => {
                void submitPrompt(activeSessionId, prompt);
                focusTerminal();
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
          const installedClis = clis.filter((c) => c.installed);
          // The user's choice for reviews, unless it would be the same agent judging its own work.
          const reviewRole = startRoles.find((r) => r.id === REVIEW_ROLE && (r.model || r.cli !== activeSession?.command));
          const reviewerCli =
            installedClis.find((c) => c.id === reviewRole?.cli) ??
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
                className={`w-1.5 shrink-0 cursor-col-resize rounded-full transition-colors ${
                  resizingSide === "right"
                    ? "bg-blue-500"
                    : "bg-transparent hover:bg-blue-500/60"
                }`}
              />
              <aside
                style={{ width: rightWidth }}
                className="reynr-card text-zinc-100 min-w-[260px] flex flex-col min-h-0"
              >
                {/* Top Mode Switcher: Explorer -> Changes -> Preview */}
                <div
                  className="h-10 shrink-0 px-2 flex items-center justify-between gap-1 text-xs"
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setRightTab("explorer")}
                      title={shortcutText("explorer") || undefined}
                      className={`${teamShown ? "px-1.5" : "px-2.5"} py-1 rounded-lg transition truncate ${
                        rightTab === "explorer"
                          ? "bg-zinc-800 text-zinc-100 font-medium"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t(settings.language, "explorer")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab("git")}
                      title={shortcutText("changes") || undefined}
                      className={`${teamShown ? "px-1.5" : "px-2.5"} py-1 rounded-lg transition truncate ${
                        rightTab === "git"
                          ? "bg-zinc-800 text-zinc-100 font-medium"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t(settings.language, "changes")}
                      {changedCount > 0 && (
                        <span className="ml-1.5 text-[11px] font-normal text-zinc-500">
                          {changedCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab("history")}
                      title={shortcutText("history") || undefined}
                      className={`${teamShown ? "px-1.5" : "px-2.5"} py-1 rounded-lg transition truncate ${
                        rightTab === "history"
                          ? "bg-zinc-800 text-zinc-100 font-medium"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t(settings.language, "history")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab("preview")}
                      title={shortcutText("preview") || undefined}
                      className={`${teamShown ? "px-1.5" : "px-2.5"} py-1 rounded-lg flex items-center gap-1.5 transition truncate ${
                        rightTab === "preview"
                          ? "bg-zinc-800 text-zinc-100 font-medium"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {activeProjectUrl && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      )}
                      <span>{t(settings.language, "preview")}</span>
                    </button>
                    {teamShown && (
                      <button
                        type="button"
                        onClick={() => setRightTab("team")}
                        className={`${teamShown ? "px-1.5" : "px-2.5"} py-1 rounded-lg transition truncate ${
                          rightTab === "team"
                            ? "bg-zinc-800 text-zinc-100 font-medium"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {tr(settings.language, "협업", "Team")}
                      </button>
                    )}
                  </div>
                </div>

              {rightTab === "team" && activeProject && teamShown ? (
                <TeamPanel
                  key={`${activeProject.id}-${renewals}`}
                  onRenew={() => setRenewing(true)}
                  lang={settings.language}
                  projectId={activeProject.id}
                  sessions={activeProjectSessions}
                  collab={collabIds.includes(activeProject.id)}
                  onCollab={(on) => setProjectCollab(activeProject.id, on)}
                  onOpenSession={(id) => {
                    setActiveSessionByProject((prev) => ({ ...prev, [activeProject.id]: id }));
                    showTerminal();
                  }}
                />
              ) : rightTab === "preview" ? (
                <LocalPreviewPanel
                  key={activeProject?.id}
                  lang={settings.language}
                  onSendToAgent={
                    activeSession && replyCli(activeSession.command)
                      ? (prompt) =>
                          sendToActiveAgent(prompt, tr(settings.language, "수정 요청 전송됨", "Request sent"))
                      : null
                  }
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
                  findFile={findFile}
                  onFindFile={() => setFindFile(false)}
                  foundName={foundName}
                  onFoundName={() => setFoundName(null)}
                  onJump={fileTabs.jump}
                  onSendToAgent={(prompt) =>
                    sendToActiveAgent(prompt, tr(settings.language, "에이전트에 전달됨", "Sent to agent"))
                  }
                  activePath={fileTabs.active?.path ?? null}
                  onOpenFile={(path, line) => fileTabs.open(path, !line && hasPreview(path) ? "preview" : "edit", line)}
                />
              ) : rightTab === "history" && inspectedProject && git.isRepo ? (
                <HistoryPanel
                  lang={settings.language}
                  project={inspectedProject}
                  git={git}
                  refreshTrigger={gitRefreshTick}
                  agentBusy={sessions.some(
                    (s) =>
                      (s.status === "working" || s.status === "blocked") &&
                      normalizePathKey(s.cwd) === normalizePathKey(inspectedProject.path)
                  )}
                  focus={historyFocus}
                  active={
                    fileTabs.active?.checkpoint
                      ? { ...fileTabs.active.checkpoint, path: fileTabs.active.path }
                      : null
                  }
                  onOpen={(path, checkpoint) => fileTabs.open(path, "diff", undefined, checkpoint)}
                  onSaved={(cp) => setHistoryFocus({ refName: cp.ref_name })}
                  onNotice={showNotice}
                />
              ) : (
                <GitSafetyPanel
                  lang={settings.language}
                  project={inspectedProject}
                  git={git}
                  reviewed={reviewed}
                  taskFiles={taskFiles}
                  onNextTask={
                    nextQueued && nextQueued.id !== activeSessionId ? () => openQueued(nextQueued) : null
                  }
                  checkConfig={(activeProject && checks.configs[activeProject.id]) ?? null}
                  checkResult={(inspectedPath && checks.results[inspectedPath]) || null}
                  onCheckConfig={(config) => activeProject && checks.setConfig(activeProject.id, config)}
                  onRunCheck={(command) => inspectedPath && void checks.run(inspectedPath, command)}
                  hasActiveSession={Boolean(activeSessionId)}
                  crossReviewTargetLabel={reviewerCli?.name ?? null}
                  onSendFeedback={(prompt) =>
                    sendToActiveAgent(prompt, tr(settings.language, "의견 전송됨", "Comments sent"))
                  }
                  activePath={fileTabs.active?.checkpoint ? null : (fileTabs.active?.path ?? null)}
                  onOpenDiff={(path, line) => fileTabs.open(path, "diff", line)}
                  onCrossReview={(prompt) => {
                    if (!activeProject || !reviewerCli) return;
                    const existingReviewer = activeProjectSessions.find(
                      (s) =>
                        s.command === reviewerCli.command &&
                        s.id !== activeSessionId &&
                        (!reviewRole?.model || s.modelArgs?.includes(reviewRole.model))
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
                        `${prompt}\r`,
                        reviewRole && { modelArgs: modelArgs(reviewRole) }
                      );
                    }
                  }}
                  onNotice={showNotice}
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
        customClis={customClis}
        roles={startRoles}
        onEditRoles={() => setRolesOpen(true)}
        customPresets={
          modalProject ? customPresets.filter((cp) => cp.projectId === modalProject.id) : []
        }
        onInstallCli={(id) => {
          setModalProjectId(null);
          setInstallDialog(id);
        }}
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

      {dialogSession && sessionDialog?.kind === "handoff" && (
        <HandOffDialog
          key={dialogSession.id}
          lang={settings.language}
          from={dialogSession}
          sessions={sessions.filter((s) => s.projectId === dialogSession.projectId)}
          clis={clis}
          roles={startRoles}
          canIsolate={
            !dialogSession.worktreePath &&
            Boolean(projects.find((p) => p.id === dialogSession.projectId)?.isGitRepo)
          }
          onDone={showNotice}
          onRenew={() => setRenewing(true)}
          onClose={closeSessionDialog}
        />
      )}
      {dialogSession && sessionDialog?.kind === "remote" && (
        <RemoteDialog lang={settings.language} session={dialogSession} onClose={closeSessionDialog} />
      )}

      {installDialog && (
        <InstallDialog
          lang={settings.language}
          cli={installDialog}
          command={installCommand(installDialog, navigator.userAgent.includes("Windows"))}
          onInstall={(name, command) => {
            const cli = installDialog;
            setInstallDialog(null);
            showTerminal();
            void launchQuickChat(
              tr(settings.language, `${name} 설치`, `Install ${name}`),
              undefined,
              `${command}\r`,
              null
            ).then((sessionId) => sessionId && setInstalling((prev) => [...prev.filter((i) => i.cli !== cli), { cli, sessionId }]));
          }}
          onClose={() => setInstallDialog(null)}
        />
      )}

      {/* Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        isKo={settings.language === "ko"}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
      />

      {shortcutsOpen && <ShortcutsDialog lang={settings.language} onClose={() => setShortcutsOpen(false)} />}

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        clis={clis}
        daemonSessionCount={sessions.length}
        onChange={setSettings}
        onRefreshClis={refreshClis}
        onInstallCli={(id) => {
          setSettingsOpen(false);
          setInstallDialog(id);
        }}
        customClis={customClis}
        onCustomClis={setCustomClis}
        onRoles={() => {
          setSettingsOpen(false);
          setRolesOpen(true);
        }}
        onShortcuts={() => {
          setSettingsOpen(false);
          setShortcutsOpen(true);
        }}
        onShutdownDaemon={handleShutdownDaemon}
        onRenew={() => setRenewing(true)}
        onClose={() => setSettingsOpen(false)}
      />
      {rolesOpen && (
        <RolesDialog
          lang={settings.language}
          roles={roles}
          own={ownRoles !== null}
          clis={clis}
          onChange={setOwnRoles}
          onClose={() => setRolesOpen(false)}
        />
      )}
      {renewing && (
        <RenewDialog
          lang={settings.language}
          sessions={sessions}
          onRenew={renewDaemon}
          onClose={() => setRenewing(false)}
        />
      )}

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
                showTerminal();
                dismissToast(toast.id);
              }}
              className={`pointer-events-auto cursor-pointer reynr-dialog p-3 rounded-xl bg-zinc-900 border shadow-2xl flex items-start justify-between gap-2 transition hover:border-zinc-600 hover:bg-zinc-800/60 ${
                toast.kind === "blocked" ? "border-amber-500/50" : "border-hairline"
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
                aria-label={tr(settings.language, "알림 닫기", "Dismiss")}
              >
                <LineIcon name="close" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
