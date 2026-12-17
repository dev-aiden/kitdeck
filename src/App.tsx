import { useCallback, useEffect, useState } from "react";
import { TerminalPane } from "./components/TerminalPane";
import {
  detectClis,
  getDefaultCwd,
  type AgentStatus,
  type DetectedCli,
  type StatusUpdate,
} from "./lib/tauri";

interface TerminalSession {
  id: string;
  title: string;
  cwd: string;
  command?: string;
  status: AgentStatus;
  statusMessage: string | null;
}

const STATUS_BADGE: Record<AgentStatus, { label: string; dot: string; badge: string }> = {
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

export default function App() {
  const [clis, setClis] = useState<DetectedCli[]>([]);
  const [cwd, setCwd] = useState<string>("");
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [secondaryId, setSecondaryId] = useState<string | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [fontSize, setFontSize] = useState(13);

  useEffect(() => {
    void detectClis()
      .then(setClis)
      .catch(() => setClis([]));
    void getDefaultCwd()
      .then((dir) => {
        setCwd(dir);
        const initialId = `sess-${Date.now()}`;
        setSessions([
          {
            id: initialId,
            title: "기본 셸",
            cwd: dir,
            status: "idle",
            statusMessage: null,
          },
        ]);
        setActiveId(initialId);
      })
      .catch(() => {});
  }, []);

  const launchSession = useCallback(
    (title: string, command?: string) => {
      if (!cwd) return;
      const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const next: TerminalSession = {
        id,
        title,
        cwd,
        command,
        status: "idle",
        statusMessage: null,
      };
      setSessions((prev) => [...prev, next]);
      if (splitOpen && activeId && !secondaryId) {
        setSecondaryId(id);
      } else {
        setActiveId(id);
      }
    },
    [cwd, splitOpen, activeId, secondaryId]
  );

  const closeSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (activeId === id) {
          setActiveId(remaining[0]?.id ?? null);
        }
        if (secondaryId === id) {
          setSecondaryId(null);
        }
        return remaining;
      });
    },
    [activeId, secondaryId]
  );

  const handleStatusChange = useCallback((id: string, update: StatusUpdate) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, status: update.status, statusMessage: update.message } : s
      )
    );
  }, []);

  const effectiveSecondaryId =
    splitOpen && sessions.length > 1
      ? secondaryId && secondaryId !== activeId
        ? secondaryId
        : sessions.find((s) => s.id !== activeId)?.id ?? null
      : null;

  return (
    <div className="h-full flex flex-col bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
            K
          </div>
          <span className="text-sm font-semibold tracking-tight shrink-0">Kitdeck</span>
          <span className="text-xs text-zinc-500 truncate font-mono" title={cwd}>
            {cwd || "…"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-md border border-zinc-700 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setFontSize((n) => Math.max(10, n - 1))}
              className="px-2 py-1 text-zinc-300 hover:bg-zinc-800"
              title="글꼴 작게"
            >
              A-
            </button>
            <span className="px-1.5 text-zinc-500 font-mono">{fontSize}</span>
            <button
              type="button"
              onClick={() => setFontSize((n) => Math.min(22, n + 1))}
              className="px-2 py-1 text-zinc-300 hover:bg-zinc-800"
              title="글꼴 크게"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            className={`px-2.5 py-1 rounded-md border text-xs transition ${
              splitOpen
                ? "border-blue-500 text-blue-400 bg-blue-950/40"
                : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
            }`}
          >
            ◫ 2분할
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="px-2.5 py-1 rounded-md border border-zinc-700 text-zinc-300 hover:border-zinc-500 text-xs transition"
          >
            Δ 변경·체크포인트
          </button>
        </div>
      </header>

      {/* 3-Panel Body */}
      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar */}
        <aside className="w-60 shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col justify-between p-3 min-h-0">
          <div className="space-y-3 overflow-y-auto flex-1 min-h-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                작업 세션
              </span>
              <button
                type="button"
                onClick={() => launchSession("일반 셸")}
                className="text-xs text-blue-400 hover:underline"
              >
                + 셸 추가
              </button>
            </div>

            <div className="space-y-1.5">
              {sessions.map((s) => {
                const meta = STATUS_BADGE[s.status];
                const isActive = s.id === activeId;
                const isSecondary = s.id === effectiveSecondaryId;
                return (
                  <div
                    key={s.id}
                    onClick={() => setActiveId(s.id)}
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
                        <span className={`text-[11px] px-1.5 py-0.5 rounded border ${meta.badge}`}>
                          {meta.label}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            closeSession(s.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 px-1 text-xs text-zinc-500 hover:text-zinc-200 transition"
                          title="세션 종료"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                    {s.statusMessage && (
                      <div className="text-xs text-zinc-400 truncate mt-1 pl-4">
                        {s.statusMessage}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
              <div className="text-xs text-zinc-500">빠른 실행</div>
              <div className="grid grid-cols-1 gap-1.5">
                {clis.map((cli) => (
                  <button
                    key={cli.id}
                    type="button"
                    disabled={!cli.installed}
                    onClick={() => launchSession(cli.name, cli.command)}
                    className="w-full text-left px-2.5 py-1.5 rounded-md border border-zinc-800 bg-zinc-900/60 hover:border-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs flex items-center justify-between transition"
                  >
                    <span>+ {cli.name}</span>
                    <span className="text-zinc-500 font-mono text-[11px]">
                      {cli.installed ? cli.command : "미설치"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-zinc-800 space-y-1.5 shrink-0">
            <div className="text-xs text-zinc-500">감지된 도구</div>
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
        </aside>

        {/* Center Terminal Workspace — keep all sessions mounted so background PTYs stay alive */}
        <main className="flex-1 flex min-w-0 min-h-0 divide-x divide-zinc-800">
          {sessions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center">
              <div className="space-y-3">
                <p className="text-sm text-zinc-300">실행 중인 터미널 세션이 없습니다.</p>
                <button
                  type="button"
                  onClick={() => launchSession("기본 셸")}
                  className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
                >
                  + 새 터미널 시작
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex min-w-0 min-h-0 relative">
              {sessions.map((s) => {
                const isPrimary = s.id === activeId;
                const isSecondary = s.id === effectiveSecondaryId;
                const isVisible = isPrimary || isSecondary;
                return (
                  <div
                    key={s.id}
                    className={`${
                      isVisible ? "flex" : "hidden"
                    } flex-1 flex-col min-w-0 min-h-0 ${
                      isSecondary ? "border-l border-zinc-800" : ""
                    }`}
                  >
                    <div className="h-9 shrink-0 px-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2 h-2 rounded-full ${STATUS_BADGE[s.status].dot}`} />
                        <span className="font-medium truncate">{s.title}</span>
                        <span className="text-zinc-500 font-mono truncate">
                          {s.command ?? "shell"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => closeSession(s.id)}
                        className="text-zinc-500 hover:text-zinc-200 px-1"
                        title="세션 종료"
                      >
                        ✕
                      </button>
                    </div>
                    <TerminalPane
                      sessionId={s.id}
                      cwd={s.cwd}
                      command={s.command}
                      fontSize={fontSize}
                      visible={isVisible}
                      onStatusChange={(u) => handleStatusChange(s.id, u)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </main>

        {/* Right Safety Panel (placeholder for #5) */}
        {rightOpen && (
          <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/50 p-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-300">변경 파일 & Git 체크포인트</div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                #5 이슈에서 실시간 <code className="text-zinc-300">git status</code>, 간단 Diff,
                원클릭 체크포인트 복구가 여기에 연결됩니다.
              </p>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
