import { AGENT_CLIS, type CliId } from "../lib/clis";
import type { CustomCli } from "../lib/customClis";
import { useEffect, useState, type ReactNode } from "react";
import { LineIcon, SessionKindIcon } from "./Icons";
import type { CustomPreset } from "../lib/presets";
import type { Project } from "../lib/projects";
import { modelArgs, roleSummary, type Role } from "../lib/roles";
import type { UiLanguage } from "../lib/settings";
import type { DetectedCli } from "../lib/tauri";
import { useDialog } from "../lib/useDialog";

export interface PresetLaunchSpec {
  primary: { title: string; command?: string; initialInput?: string };
  secondary: { title: string; command?: string; initialInput?: string };
}

export interface LaunchOptions {
  isolated?: boolean;
  taskName?: string;
  copyEnv?: boolean;
  modelArgs?: string[];
}

export interface NewSessionModalProps {
  lang?: UiLanguage;
  open: boolean;
  project: Project | null;
  clis: DetectedCli[];
  customPresets?: CustomPreset[];
  /** Those that can start now. */
  roles: Role[];
  onEditRoles: () => void;
  onClose: () => void;
  customClis: CustomCli[];
  onInstallCli: (id: CliId) => void;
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
  customClis,
  customPresets = [],
  roles,
  onEditRoles,
  onClose,
  onInstallCli,
  onLaunch,
  onLaunchPreset,
  onAddCustomPreset,
  onRemoveCustomPreset,
}: NewSessionModalProps) {
  const isKo = lang === "ko";
  const [selectedSingle, setSelectedSingle] = useState<string>("claude");
  const [devCommand, setDevCommand] = useState("npm run dev");
  const [isolated, setIsolated] = useState(false);
  const [taskName, setTaskName] = useState("");
  const [copyEnv, setCopyEnv] = useState(true);
  const [addingPreset, setAddingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetPrimaryTool, setPresetPrimaryTool] = useState<CliId | "shell">("claude");
  const [presetSecondaryCmd, setPresetSecondaryCmd] = useState("npm run dev");

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");
  const firstInstalled = AGENT_CLIS.find((a) => clis.some((c) => c.id === a.id && c.installed))?.id;

  useEffect(() => {
    if (!open) return;
    setSelectedSingle(firstInstalled ?? "shell");
  }, [open, firstInstalled]);

  // Choices for one task do not carry over to the next.
  useEffect(() => {
    if (!open) return;
    setIsolated(false);
    setTaskName("");
  }, [open]);

  const checking = clis.length === 0;
  const overlay = useDialog(open && project !== null, onClose);

  if (!open || !project) return null;

  const launchOpts = (): LaunchOptions | undefined =>
    isolated && project.isGitRepo
      ? { isolated: true, taskName: taskName.trim() || undefined, copyEnv }
      : undefined;

  const selectedRole = roles.find((r) => `role:${r.id}` === selectedSingle);

  const handleLaunchSelectedSingle = () => {
    if (selectedRole) {
      const command = clis.find((c) => c.id === selectedRole.cli)?.command;
      onLaunch(selectedRole.name.trim(), command, undefined, {
        ...launchOpts(),
        modelArgs: modelArgs(selectedRole),
      });
      onClose();
      return;
    }
    const agent = AGENT_CLIS.find((a) => a.id === selectedSingle);
    const cli = clis.find((c) => c.id === selectedSingle && c.installed);
    const custom = customClis.find((c) => c.id === selectedSingle);
    if (agent && cli) {
      onLaunch(agent.name, cli.command, undefined, launchOpts());
    } else if (custom) {
      onLaunch(custom.name, custom.command, undefined, launchOpts());
    } else {
      onLaunch(isKo ? "일반 셸" : "Shell", undefined, undefined, launchOpts());
    }
    onClose();
  };

  const row = (id: string, icon: ReactNode, name: string, desc: string, installed: boolean) => {
    const selected = installed && selectedSingle === id;
    return (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={!installed && checking}
        onClick={() => (installed ? setSelectedSingle(id) : onInstallCli(id as CliId))}
        className={`w-full px-2.5 py-2 rounded-lg flex items-center gap-3 text-left transition ${
          selected ? "bg-zinc-800" : "hover:bg-zinc-800/50"
        }`}
      >
        <span className={installed ? undefined : "opacity-50"}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[13px] font-medium ${installed ? "text-zinc-100" : "text-zinc-400"}`}>{name}</span>
          <span className="block text-xs text-zinc-400 truncate">{desc}</span>
        </span>
        {installed ? (
          selected && <LineIcon name="check" className="w-3.5 h-3.5 text-blue-300" />
        ) : (
          !checking && <span className="shrink-0 text-xs text-zinc-200">{isKo ? "설치" : "Install"}</span>
        )}
      </button>
    );
  };

  return (
    <div
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="reynr-dialog w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2>{isKo ? `${project.name}에 새 작업` : `New task in ${project.name}`}</h2>
            <p className="mt-1 text-xs text-zinc-400 font-mono truncate">{project.path}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={isKo ? "닫기" : "Close"} className="reynr-icon-btn">
            <LineIcon name="close" />
          </button>
        </div>

        <div className="px-3 pb-4 space-y-3 max-h-[70vh] overflow-y-auto">
          <div className="px-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{isKo ? "역할로 시작" : "Start by role"}</span>
              <button type="button" onClick={onEditRoles} className="hover:text-zinc-100 transition">
                {isKo ? "역할 설정" : "Edit roles"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {roles.map((r) => {
                const on = selectedRole?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-label={r.name}
                    aria-pressed={on}
                    title={roleSummary(r)}
                    onClick={() => setSelectedSingle(`role:${r.id}`)}
                    className={`h-9 px-2.5 rounded-lg border flex items-center gap-2 text-left transition ${
                      on ? "border-zinc-500 bg-zinc-800" : "border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50"
                    }`}
                  >
                    <SessionKindIcon command={r.cli} className="w-4 h-4" />
                    <span className="truncate text-[13px] font-medium text-zinc-100">{r.name}</span>
                    <span className="ml-auto min-w-8 truncate text-xs text-zinc-400">
                      {[r.model, r.effort].filter(Boolean).join(" · ") || (isKo ? "기본 모델" : "Default")}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="pt-1 text-xs text-zinc-400">{isKo ? "직접 고르기" : "Or pick a tool"}</p>
          </div>

          <div role="radiogroup" aria-label={isKo ? "도구" : "Tool"} className="space-y-0.5">
            {AGENT_CLIS.map((agent) => {
              const installed = clis.some((c) => c.id === agent.id && c.installed);
              return row(
                agent.id,
                <SessionKindIcon command={agent.id} title={agent.name} className="w-4 h-4" />,
                agent.name,
                installed
                  ? agent.desc[lang]
                  : checking
                    ? isKo ? "설치됐는지 확인하는 중" : "Checking whether it is installed"
                    : isKo ? "아직 설치되지 않았습니다" : "Not installed yet",
                installed
              );
            })}
            {customClis.map((c) =>
              row(c.id, <SessionKindIcon command={c.command} title={c.name} className="w-4 h-4" />, c.name, c.command, true)
            )}
            {row(
              "shell",
              <SessionKindIcon title="Shell" className="w-4 h-4" />,
              isKo ? "일반 터미널 (Shell)" : "Terminal (Shell)",
              isKo ? "서버 실행이나 직접 명령어 입력용" : "For servers and your own commands",
              true
            )}
          </div>

          {project.isGitRepo && (
            <div className="px-2.5 space-y-2.5">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <span>
                  <span className="block text-[13px] text-zinc-100">
                    {isKo ? "독립 작업 공간에서 시작" : "Start in an isolated workspace"}
                  </span>
                  <span className="block mt-0.5 text-xs text-zinc-400">
                    {isKo
                      ? "별도 브랜치에서 작업해 다른 에이전트와 파일이 겹치지 않습니다."
                      : "Works on its own branch, so files never clash with other agents."}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={isolated}
                  onChange={(e) => setIsolated(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-blue-500 shrink-0"
                />
              </label>
              {isolated && (
                <>
                  <input
                    type="text"
                    value={taskName}
                    onChange={(e) => setTaskName(e.target.value)}
                    placeholder={
                      isKo
                        ? "작업 이름 (예: login-ui, 비워두면 자동 생성)"
                        : "Task name (e.g. login-ui, optional)"
                    }
                    className="reynr-input w-full"
                  />
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={copyEnv}
                      onChange={(e) => setCopyEnv(e.target.checked)}
                      className="w-3.5 h-3.5 accent-blue-500 shrink-0"
                    />
                    {isKo ? ".env 파일도 복사하기" : "Copy .env files too"}
                  </label>
                </>
              )}
            </div>
          )}

          <div className="px-2.5 pt-4 border-t border-hairline space-y-2">
            <div className="text-xs text-zinc-400">{isKo ? "나란히 열기" : "Open side by side"}</div>
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[13px] text-zinc-200">
                {claude?.installed ? "Claude Code" : isKo ? "셸" : "Shell"} +
              </span>
              <input
                type="text"
                value={devCommand}
                onChange={(e) => setDevCommand(e.target.value)}
                aria-label={isKo ? "서버 명령" : "Server command"}
                placeholder="npm run dev"
                className="reynr-input flex-1 min-w-0 font-mono"
              />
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
                  onClose();
                }}
                className="reynr-btn-soft"
              >
                {isKo ? "열기" : "Open"}
              </button>
            </div>
            {claude?.installed && codex?.installed && (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-[13px] text-zinc-200">Claude Code + Codex CLI</span>
                <button
                  type="button"
                  onClick={() => {
                    onLaunchPreset({
                      primary: { title: "Claude Code", command: claude.command },
                      secondary: { title: "Codex CLI", command: codex.command },
                    });
                    onClose();
                  }}
                  className="reynr-btn-soft"
                >
                  {isKo ? "열기" : "Open"}
                </button>
              </div>
            )}

            {/* Combinations saved for this project */}
            <div className="space-y-2">
              <div className="flex items-center">
                {onAddCustomPreset && (
                  <button
                    type="button"
                    onClick={() => setAddingPreset((v) => !v)}
                    className="text-xs text-zinc-400 hover:text-zinc-100 transition"
                  >
                    {addingPreset
                      ? isKo
                        ? "취소"
                        : "Cancel"
                      : isKo
                        ? "+ 내 조합 저장"
                        : "+ Save your own"}
                  </button>
                )}
              </div>

              {addingPreset && onAddCustomPreset && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmedName = presetName.trim();
                    if (!trimmedName) return;
                    const agent = AGENT_CLIS.find((a) => a.id === presetPrimaryTool);
                    const primary = agent
                      ? { title: agent.name, command: clis.find((c) => c.id === agent.id)?.command ?? agent.id }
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
                  className="space-y-2 text-xs"
                >
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder={isKo ? "프리셋 이름 (예: 백엔드 + 프론트)" : "Preset name (e.g. API + Web)"}
                    className="reynr-input w-full"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 shrink-0">{isKo ? "왼쪽 도구" : "Left"}</span>
                    <select
                      value={presetPrimaryTool}
                      onChange={(e) =>
                        setPresetPrimaryTool(e.target.value as CliId | "shell")
                      }
                      className="reynr-input flex-1"
                    >
                      {AGENT_CLIS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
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
                      className="reynr-input flex-1 min-w-0 font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    className="reynr-btn-soft w-full"
                  >
                    {isKo ? "이 프로젝트에 저장" : "Save for this project"}
                  </button>
                </form>
              )}

              {customPresets.length > 0 && (
                <div className="space-y-1.5">
                  {customPresets.map((cp) => (
                    <div
                      key={cp.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] text-zinc-200 truncate">{cp.name}</div>
                        <div className="text-xs text-zinc-400 truncate">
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
                            onClose();
                          }}
                          className="reynr-btn-soft"
                        >
                          {isKo ? "열기" : "Open"}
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

        <div className="px-5 py-3.5 border-t border-hairline flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="reynr-btn">
            {isKo ? "취소" : "Cancel"}
          </button>
          <button type="button" onClick={handleLaunchSelectedSingle} className="reynr-btn-primary">
            {isKo ? "작업 시작" : "Start Task"}
          </button>
        </div>
      </div>
    </div>
  );
}
