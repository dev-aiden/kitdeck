import { useEffect, useState } from "react";
import type { CustomPreset } from "../lib/presets";
import type { Project } from "../lib/projects";
import type { DetectedCli } from "../lib/tauri";

export interface PresetLaunchSpec {
  primary: { title: string; command?: string; initialInput?: string };
  secondary: { title: string; command?: string; initialInput?: string };
}

export interface LaunchOptions {
  isolated?: boolean;
  taskName?: string;
  copyEnv?: boolean;
}

export interface NewSessionModalProps {
  open: boolean;
  project: Project | null;
  clis: DetectedCli[];
  customPresets?: CustomPreset[];
  onClose: () => void;
  onLaunch: (
    title: string,
    command?: string,
    initialInput?: string,
    options?: LaunchOptions
  ) => void;
  onLaunchPreset: (preset: PresetLaunchSpec) => void;
  onAddCustomPreset?: (preset: Omit<CustomPreset, "id">) => void;
  onRemoveCustomPreset?: (id: string) => void;
}

export function NewSessionModal({
  open,
  project,
  clis,
  customPresets = [],
  onClose,
  onLaunch,
  onLaunchPreset,
  onAddCustomPreset,
  onRemoveCustomPreset,
}: NewSessionModalProps) {
  const [devCommand, setDevCommand] = useState("npm run dev");
  const [isolated, setIsolated] = useState(false);
  const [taskName, setTaskName] = useState("");
  const [copyEnv, setCopyEnv] = useState(true);
  const [addingPreset, setAddingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetPrimaryTool, setPresetPrimaryTool] = useState<"claude" | "codex" | "shell">("claude");
  const [presetSecondaryCmd, setPresetSecondaryCmd] = useState("npm run dev");

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open || !project) return null;

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");

  const launchOpts = (): LaunchOptions | undefined =>
    isolated && project.isGitRepo
      ? { isolated: true, taskName: taskName.trim() || undefined, copyEnv }
      : undefined;

  const finishClose = () => {
    setTaskName("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={finishClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100">새 작업 시작</h2>
            <p className="text-xs text-zinc-400 font-mono truncate mt-0.5">{project.name}</p>
          </div>
          <button
            type="button"
            onClick={finishClose}
            className="text-xs text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded"
          >
            ✕
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Isolated Git Worktree Toggle */}
          {project.isGitRepo && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
              <label className="flex items-start justify-between gap-2 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    🌿 독립 작업 공간으로 시작 (Git Worktree)
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    다른 에이전트와 파일이 충돌하지 않게 별도 브랜치에서 병렬 작업합니다.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isolated}
                  onChange={(e) => setIsolated(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-blue-500 shrink-0"
                />
              </label>
              {isolated && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={taskName}
                    onChange={(e) => setTaskName(e.target.value)}
                    placeholder="작업 이름 (예: login-ui, 비워두면 자동 생성)"
                    className="w-full px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                  />
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={copyEnv}
                      onChange={(e) => setCopyEnv(e.target.checked)}
                      className="w-3.5 h-3.5 accent-blue-500 shrink-0"
                    />
                    <span>프로젝트 루트의 .env 파일 자동 복사 (Dev 서버 바로 실행용)</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Single session launchers */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              단일 작업
            </div>

            <button
              type="button"
              disabled={!claude?.installed}
              onClick={() => {
                onLaunch("Claude Code", claude?.command ?? "claude", undefined, launchOpts());
                finishClose();
              }}
              className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-zinc-100">Claude Code</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  설계·구현·리팩토링 에이전트 시작
                </div>
              </div>
              <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
                {claude?.installed ? "추천" : "미설치"}
              </span>
            </button>

            <button
              type="button"
              disabled={!codex?.installed}
              onClick={() => {
                onLaunch("Codex CLI", codex?.command ?? "codex", undefined, launchOpts());
                finishClose();
              }}
              className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-zinc-100">Codex CLI</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  병렬 테스트·코드 리뷰·보조 에이전트 시작
                </div>
              </div>
              <span className="text-xs text-zinc-400 shrink-0">
                {codex?.installed ? "→" : "미설치"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onLaunch("일반 셸", undefined, undefined, launchOpts());
                finishClose();
              }}
              className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 transition flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-zinc-100">일반 터미널 (Shell)</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Dev 서버 실행이나 직접 명령어 입력용
                </div>
              </div>
              <span className="text-xs text-zinc-400 shrink-0">→</span>
            </button>
          </div>

          {/* One-click 2-pane split presets */}
          <div className="pt-3 border-t border-zinc-800 space-y-2.5">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              원클릭 2분할 프리셋
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    ⚡ 웹 개발 프리셋 (2분할)
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    왼쪽 {claude?.installed ? "Claude Code" : "기본 셸"} + 오른쪽 Dev 서버 동시 실행
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = devCommand.trim();
                    onLaunchPreset({
                      primary: claude?.installed
                        ? { title: "Claude Code", command: claude.command }
                        : { title: "기본 셸" },
                      secondary: {
                        title: "Dev 서버",
                        initialInput: trimmed ? `${trimmed}\r` : undefined,
                      },
                    });
                    finishClose();
                  }}
                  className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white shrink-0 transition"
                >
                  실행
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="shrink-0">서버 명령</span>
                <input
                  type="text"
                  value={devCommand}
                  onChange={(e) => setDevCommand(e.target.value)}
                  placeholder="예: npm run dev (비워두면 셸만 열기)"
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono text-xs focus:outline-none focus:border-blue-500"
                />
              </label>
            </div>

            {claude?.installed && codex?.installed && (
              <button
                type="button"
                onClick={() => {
                  onLaunchPreset({
                    primary: { title: "Claude Code", command: claude.command },
                    secondary: { title: "Codex CLI", command: codex.command },
                  });
                  finishClose();
                }}
                className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 transition flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    ⚡ 병렬 에이전트 프리셋 (2분할)
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    Claude Code와 Codex CLI를 좌우로 나란히 실행
                  </div>
                </div>
                <span className="text-xs text-zinc-400 shrink-0">→</span>
              </button>
            )}

            {/* Per-Project Custom Presets */}
            <div className="pt-2.5 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  내 프로젝트 프리셋
                </span>
                {onAddCustomPreset && (
                  <button
                    type="button"
                    onClick={() => setAddingPreset((v) => !v)}
                    className="text-xs text-blue-400 hover:underline"
                  >
                    {addingPreset ? "취소" : "+ 프리셋 저장"}
                  </button>
                )}
              </div>

              {addingPreset && onAddCustomPreset && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmedName = presetName.trim();
                    if (!trimmedName) return;
                    const primary =
                      presetPrimaryTool === "claude"
                        ? { title: "Claude Code", command: claude?.command ?? "claude" }
                        : presetPrimaryTool === "codex"
                          ? { title: "Codex CLI", command: codex?.command ?? "codex" }
                          : { title: "일반 셸" };
                    const secCmd = presetSecondaryCmd.trim();
                    onAddCustomPreset({
                      projectId: project.id,
                      name: trimmedName,
                      primary,
                      secondary: secCmd
                        ? { title: "보조 명령", initialInput: `${secCmd}\r` }
                        : undefined,
                    });
                    setPresetName("");
                    setAddingPreset(false);
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 space-y-2 text-xs"
                >
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="프리셋 이름 (예: 백엔드 + 프론트)"
                    className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 shrink-0">왼쪽 도구</span>
                    <select
                      value={presetPrimaryTool}
                      onChange={(e) =>
                        setPresetPrimaryTool(e.target.value as "claude" | "codex" | "shell")
                      }
                      className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-blue-500"
                    >
                      <option value="claude">Claude Code</option>
                      <option value="codex">Codex CLI</option>
                      <option value="shell">일반 셸</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 shrink-0">오른쪽 명령</span>
                    <input
                      type="text"
                      value={presetSecondaryCmd}
                      onChange={(e) => setPresetSecondaryCmd(e.target.value)}
                      placeholder="예: npm run dev (비우면 단일 실행)"
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    className="w-full py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium"
                  >
                    이 프로젝트에 프리셋 저장
                  </button>
                </form>
              )}

              {customPresets.length > 0 && (
                <div className="space-y-1.5">
                  {customPresets.map((cp) => (
                    <div
                      key={cp.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-100 truncate">★ {cp.name}</div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {cp.primary.title}
                          {cp.secondary
                            ? ` + ${cp.secondary.initialInput?.trim() || cp.secondary.title}`
                            : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (cp.secondary) {
                              onLaunchPreset({ primary: cp.primary, secondary: cp.secondary });
                            } else {
                              onLaunch(cp.primary.title, cp.primary.command, cp.primary.initialInput);
                            }
                            finishClose();
                          }}
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium transition"
                        >
                          실행
                        </button>
                        {onRemoveCustomPreset && (
                          <button
                            type="button"
                            onClick={() => onRemoveCustomPreset(cp.id)}
                            className="px-1.5 py-1 rounded text-zinc-500 hover:text-rose-400"
                            title="프리셋 삭제"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
