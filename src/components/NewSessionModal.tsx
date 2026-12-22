import { useEffect, useState } from "react";
import { LineIcon, SessionKindIcon } from "./Icons";
import type { CustomPreset } from "../lib/presets";
import type { Project } from "../lib/projects";
import type { UiLanguage } from "../lib/settings";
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
  lang?: UiLanguage;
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
  lang = "ko",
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
  const isKo = lang === "ko";
  const [selectedSingle, setSelectedSingle] = useState<"claude" | "codex" | "shell">("claude");
  const [devCommand, setDevCommand] = useState("npm run dev");
  const [isolated, setIsolated] = useState(false);
  const [taskName, setTaskName] = useState("");
  const [copyEnv, setCopyEnv] = useState(true);
  const [addingPreset, setAddingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetPrimaryTool, setPresetPrimaryTool] = useState<"claude" | "codex" | "shell">("claude");
  const [presetSecondaryCmd, setPresetSecondaryCmd] = useState("npm run dev");

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");

  useEffect(() => {
    if (!open) return;
    setSelectedSingle(
      claude?.installed ? "claude" : codex?.installed ? "codex" : "shell"
    );
  }, [open, claude?.installed, codex?.installed]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open || !project) return null;

  const launchOpts = (): LaunchOptions | undefined =>
    isolated && project.isGitRepo
      ? { isolated: true, taskName: taskName.trim() || undefined, copyEnv }
      : undefined;

  const finishClose = () => {
    setTaskName("");
    onClose();
  };

  const handleLaunchSelectedSingle = () => {
    if (selectedSingle === "claude" && claude?.installed) {
      onLaunch("Claude Code", claude.command, undefined, launchOpts());
    } else if (selectedSingle === "codex" && codex?.installed) {
      onLaunch("Codex CLI", codex.command, undefined, launchOpts());
    } else {
      onLaunch(isKo ? "일반 셸" : "Shell", undefined, undefined, launchOpts());
    }
    finishClose();
  };

  const selectedLabel =
    selectedSingle === "claude"
      ? "Claude Code"
      : selectedSingle === "codex"
        ? "Codex CLI"
        : isKo
          ? "일반 터미널 (Shell)"
          : "Terminal (Shell)";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={finishClose}
    >
      <div
        className="reynr-dialog w-full max-w-md rounded-2xl bg-zinc-900 border border-hairline text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100">
              {isKo ? "새 작업 시작" : "Start New Task"}
            </h2>
            <p className="text-xs text-zinc-400 font-mono truncate mt-0.5">{project.name}</p>
          </div>
          <button
            type="button"
            onClick={finishClose}
            className="text-xs text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded"
          >
            <LineIcon name="close" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Isolated Git Worktree Toggle */}
          {project.isGitRepo && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 space-y-2">
              <label className="flex items-start justify-between gap-2 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    {isKo
                      ? "독립 작업 공간으로 시작 (Git Worktree)"
                      : "Start in isolated workspace (Git Worktree)"}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo
                      ? "다른 에이전트와 파일이 충돌하지 않게 별도 브랜치에서 병렬 작업합니다."
                      : "Work on a separate branch in parallel without file conflicts."}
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
                    placeholder={
                      isKo
                        ? "작업 이름 (예: login-ui, 비워두면 자동 생성)"
                        : "Task name (e.g. login-ui, optional)"
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                  />
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={copyEnv}
                      onChange={(e) => setCopyEnv(e.target.checked)}
                      className="w-3.5 h-3.5 accent-blue-500 shrink-0"
                    />
                    <span>
                      {isKo
                        ? "프로젝트 루트의 .env 파일 자동 복사 (Dev 서버 바로 실행용)"
                        : "Auto-copy root .env files (ready for dev server)"}
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Single session selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                {isKo ? "단일 작업" : "Single Session"}
              </div>
              <span className="text-[11px] text-zinc-500">
                {isKo ? "도구 선택 후 하단에서 시작" : "Select a tool, then click Start"}
              </span>
            </div>

            <button
              type="button"
              disabled={!claude?.installed}
              onClick={() => setSelectedSingle("claude")}
              className={`w-full text-left p-3 rounded-lg border disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2 ${
                selectedSingle === "claude"
                  ? "border-blue-500 bg-blue-950/35 ring-1 ring-blue-500/60"
                  : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-600"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5">
                  <SessionKindIcon command="claude" title="Claude Code" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100">Claude Code</div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo ? "설계·구현·리팩토링 에이전트 시작" : "Launch design, coding & refactoring agent"}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs px-2 py-0.5 rounded shrink-0 ${
                  selectedSingle === "claude"
                    ? "bg-blue-600 text-white font-medium"
                    : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {!claude?.installed
                  ? isKo
                    ? "미설치"
                    : "Not installed"
                  : selectedSingle === "claude"
                    ? isKo
                      ? "선택됨"
                      : "Selected"
                    : isKo
                      ? "추천"
                      : "Recommended"}
              </span>
            </button>

            <button
              type="button"
              disabled={!codex?.installed}
              onClick={() => setSelectedSingle("codex")}
              className={`w-full text-left p-3 rounded-lg border disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2 ${
                selectedSingle === "codex"
                  ? "border-blue-500 bg-blue-950/35 ring-1 ring-blue-500/60"
                  : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-600"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5">
                  <SessionKindIcon command="codex" title="Codex CLI" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100">Codex CLI</div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo ? "병렬 테스트·코드 리뷰·보조 에이전트 시작" : "Parallel testing, code review & companion agent"}
                  </div>
                </div>
              </div>
              {selectedSingle === "codex" ? (
                <span className="text-xs px-2 py-0.5 rounded bg-blue-600 text-white font-medium shrink-0">
                  {isKo ? "선택됨" : "Selected"}
                </span>
              ) : !codex?.installed ? (
                <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                  {isKo ? "미설치" : "Not installed"}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setSelectedSingle("shell")}
              className={`w-full text-left p-3 rounded-lg border transition flex items-center justify-between gap-2 ${
                selectedSingle === "shell"
                  ? "border-blue-500 bg-blue-950/35 ring-1 ring-blue-500/60"
                  : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-600"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5">
                  <SessionKindIcon title="Shell" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100">
                    {isKo ? "일반 터미널 (Shell)" : "Terminal (Shell)"}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo ? "Dev 서버 실행이나 직접 명령어 입력용" : "Run dev servers or custom shell commands"}
                  </div>
                </div>
              </div>
              {selectedSingle === "shell" && (
                <span className="text-xs px-2 py-0.5 rounded bg-blue-600 text-white font-medium shrink-0">
                  {isKo ? "선택됨" : "Selected"}
                </span>
              )}
            </button>
          </div>

          {/* One-click 2-pane split presets */}
          <div className="pt-3 border-t border-hairline space-y-2.5">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              {isKo ? "원클릭 2분할 프리셋" : "One-Click Split Presets"}
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    {isKo ? "웹 개발 프리셋 (2분할)" : "Web Dev Preset (2-Pane)"}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo
                      ? `왼쪽 ${claude?.installed ? "Claude Code" : "기본 셸"} + 오른쪽 Dev 서버 동시 실행`
                      : `Left ${claude?.installed ? "Claude Code" : "Shell"} + Right Dev Server`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = devCommand.trim();
                    onLaunchPreset({
                      primary: claude?.installed
                        ? { title: "Claude Code", command: claude.command }
                        : { title: isKo ? "기본 셸" : "Shell" },
                      secondary: {
                        title: isKo ? "Dev 서버" : "Dev Server",
                        initialInput: trimmed ? `${trimmed}\r` : undefined,
                      },
                    });
                    finishClose();
                  }}
                  className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white shrink-0 transition"
                >
                  {isKo ? "실행" : "Launch"}
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="shrink-0">{isKo ? "서버 명령" : "Dev cmd"}</span>
                <input
                  type="text"
                  value={devCommand}
                  onChange={(e) => setDevCommand(e.target.value)}
                  placeholder={isKo ? "예: npm run dev (비워두면 셸만 열기)" : "e.g. npm run dev (optional)"}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono text-xs focus:outline-none focus:border-blue-500"
                />
              </label>
            </div>

            {claude?.installed && codex?.installed && (
              <div className="w-full p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">
                    {isKo ? "병렬 에이전트 프리셋 (2분할)" : "Dual Agents Preset (2-Pane)"}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {isKo
                      ? "Claude Code와 Codex CLI를 좌우로 나란히 실행"
                      : "Run Claude Code and Codex CLI side by side"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onLaunchPreset({
                      primary: { title: "Claude Code", command: claude.command },
                      secondary: { title: "Codex CLI", command: codex.command },
                    });
                    finishClose();
                  }}
                  className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white shrink-0 transition"
                >
                  {isKo ? "실행" : "Launch"}
                </button>
              </div>
            )}

            {/* Per-Project Custom Presets */}
            <div className="pt-2.5 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  {isKo ? "내 프로젝트 프리셋" : "My Project Presets"}
                </span>
                {onAddCustomPreset && (
                  <button
                    type="button"
                    onClick={() => setAddingPreset((v) => !v)}
                    className="text-xs text-blue-400 hover:underline"
                  >
                    {addingPreset
                      ? isKo
                        ? "취소"
                        : "Cancel"
                      : isKo
                        ? "+ 프리셋 저장"
                        : "+ Save Preset"}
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
                          : { title: isKo ? "일반 셸" : "Shell" };
                    const secCmd = presetSecondaryCmd.trim();
                    onAddCustomPreset({
                      projectId: project.id,
                      name: trimmedName,
                      primary,
                      secondary: secCmd
                        ? { title: isKo ? "보조 명령" : "Command", initialInput: `${secCmd}\r` }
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
                    placeholder={isKo ? "프리셋 이름 (예: 백엔드 + 프론트)" : "Preset name (e.g. API + Web)"}
                    className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 shrink-0">{isKo ? "왼쪽 도구" : "Left"}</span>
                    <select
                      value={presetPrimaryTool}
                      onChange={(e) =>
                        setPresetPrimaryTool(e.target.value as "claude" | "codex" | "shell")
                      }
                      className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-blue-500"
                    >
                      <option value="claude">Claude Code</option>
                      <option value="codex">Codex CLI</option>
                      <option value="shell">{isKo ? "일반 셸" : "Shell"}</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 shrink-0">{isKo ? "오른쪽 명령" : "Right cmd"}</span>
                    <input
                      type="text"
                      value={presetSecondaryCmd}
                      onChange={(e) => setPresetSecondaryCmd(e.target.value)}
                      placeholder={
                        isKo ? "예: npm run dev (비우면 단일 실행)" : "e.g. npm run dev (empty = single)"
                      }
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    className="w-full py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium"
                  >
                    {isKo ? "이 프로젝트에 프리셋 저장" : "Save Preset for Project"}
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
                        <div className="font-semibold text-zinc-100 truncate">{cp.name}</div>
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
                          {isKo ? "실행" : "Run"}
                        </button>
                        {onRemoveCustomPreset && (
                          <button
                            type="button"
                            onClick={() => onRemoveCustomPreset(cp.id)}
                            className="px-1.5 py-1 rounded text-zinc-500 hover:text-rose-400"
                            title={isKo ? "프리셋 삭제" : "Delete preset"}
                          >
                            <LineIcon name="close" />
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

        {/* Sticky Footer: Confirm & Launch selected single session */}
        <div className="px-4 py-3 border-t border-hairline bg-zinc-950/80 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-1.5 text-xs text-zinc-300 truncate">
            <SessionKindIcon
              command={selectedSingle === "shell" ? undefined : selectedSingle}
              title={selectedLabel}
            />
            <span className="font-medium truncate">{selectedLabel}</span>
            {isolated && project.isGitRepo && (
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-violet-950/60 border border-violet-500/40 text-violet-300 shrink-0">
                {isKo ? "독립 공간" : "Worktree"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={finishClose}
              className="px-3 py-1.5 rounded-md border border-zinc-700 text-xs text-zinc-300 hover:bg-zinc-800 transition"
            >
              {isKo ? "취소" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={handleLaunchSelectedSingle}
              className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition"
            >
              {isKo ? "작업 시작" : "Start Task"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
