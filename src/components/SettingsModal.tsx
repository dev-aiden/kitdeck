import { useEffect, useRef, useState } from "react";
import type { CliId } from "../lib/clis";
import type { CustomCli } from "../lib/customClis";
import { LineIcon, SessionKindIcon } from "./Icons";
import { RolesEditor } from "./RolesEditor";
import type { Role } from "../lib/roles";
import {
  resolveTheme,
  TERMINAL_FONT_PRESETS,
  type AppSettings,
  type ThemeMode,
  type UiLanguage,
} from "../lib/settings";
import { PALETTE_IDS, paletteName, paletteSwatch } from "../lib/themes";
import { daemonOutdated, type DetectedCli } from "../lib/tauri";
import { CURRENT_VERSION } from "../lib/update";
import { renewLabel } from "./RenewDialog";
import { useDialog } from "../lib/useDialog";

export interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  clis: DetectedCli[];
  daemonSessionCount: number;
  onChange: (next: AppSettings) => void;
  onRefreshClis: () => void;
  onInstallCli: (id: CliId) => void;
  customClis: CustomCli[];
  onCustomClis: (clis: CustomCli[]) => void;
  roles: Role[];
  /** Null goes back to the defaults. */
  onRoles: (roles: Role[] | null) => void;
  /** Open at the roles. */
  atRoles: boolean;
  onShortcuts: () => void;
  onShutdownDaemon: () => void;
  onRenew: () => void;
  onClose: () => void;
}


export function SettingsModal({
  open,
  settings,
  clis,
  daemonSessionCount,
  onChange,
  onRefreshClis,
  onInstallCli,
  customClis,
  onCustomClis,
  roles,
  onRoles,
  atRoles,
  onShortcuts,
  onShutdownDaemon,
  onRenew,
  onClose,
}: SettingsModalProps) {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    if (open) void daemonOutdated().then(setOutdated).catch(() => {});
  }, [open]);
  const overlay = useDialog(open, onClose);
  const rolesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (open && atRoles) rolesRef.current?.scrollIntoView({ block: "start" });
  }, [open, atRoles]);

  if (!open) return null;

  const isKo = settings.language === "ko";

  const setTheme = (theme: ThemeMode) => onChange({ ...settings, theme });
  const setLanguage = (language: UiLanguage) => onChange({ ...settings, language });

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
        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <div>
            <h2>{isKo ? "설정" : "Settings"}</h2>
            <p className="text-xs text-zinc-400 font-mono">Reynr v{CURRENT_VERSION}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isKo ? "닫기" : "Close"}
            className="reynr-icon-btn"
          >
            <LineIcon name="close" />
          </button>
        </div>

        <div className="p-5 pt-2 space-y-5 text-[13px] max-h-[calc(100vh-9rem)] overflow-y-auto">
          {/* Colour theme */}
          <div>
            <div className="mb-2 font-medium text-zinc-200">{isKo ? "테마" : "Theme"}</div>
            <div className="grid grid-cols-7 gap-1.5">
              {PALETTE_IDS.map((id) => {
                const { surface, accent } = paletteSwatch(id, resolveTheme(settings.theme));
                const name = paletteName(id, settings.language);
                const on = settings.palette === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onChange({ ...settings, palette: id })}
                    className={`rounded-lg pt-1.5 pb-1 text-xs transition ${
                      on ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    <span
                      className="mx-auto mb-1 w-8 h-8 rounded-full border border-zinc-700 flex items-center justify-center"
                      style={{ background: surface }}
                    >
                      <span className="w-3.5 h-3.5 rounded-full" style={{ background: accent }} />
                    </span>
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Brightness */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">{isKo ? "밝기" : "Brightness"}</div>
            </div>
            <div className="reynr-segment shrink-0" role="group">
              <button type="button" aria-pressed={settings.theme === "dark"} onClick={() => setTheme("dark")}>
                {isKo ? "다크" : "Dark"}
              </button>
              <button type="button" aria-pressed={settings.theme === "light"} onClick={() => setTheme("light")}>
                {isKo ? "라이트" : "Light"}
              </button>
              <button type="button" aria-pressed={settings.theme === "system"} onClick={() => setTheme("system")}>
                {isKo ? "시스템" : "System"}
              </button>
            </div>
          </div>

          {/* Terminal Background */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 배경" : "Terminal background"}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo
                  ? "다크 배경이 Claude 로고에 최적화됩니다"
                  : "Dark canvas matches Claude mascot best"}
              </div>
            </div>
            <div className="reynr-segment shrink-0" role="group">
              <button type="button" aria-pressed={settings.terminalTheme === "dark"} onClick={() => onChange({ ...settings, terminalTheme: "dark" })}>
                {isKo ? "항상 다크" : "Always dark"}
              </button>
              <button type="button" aria-pressed={settings.terminalTheme === "match"} onClick={() => onChange({ ...settings, terminalTheme: "match" })}>
                {isKo ? "테마 따라가기" : "Match theme"}
              </button>
            </div>
          </div>

          {/* Language */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">{isKo ? "언어" : "Language"}</div>
            </div>
            <div className="reynr-segment shrink-0" role="group">
              <button type="button" aria-pressed={settings.language === "ko"} onClick={() => setLanguage("ko")}>
                한국어
              </button>
              <button type="button" aria-pressed={settings.language === "en"} onClick={() => setLanguage("en")}>
                English
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="font-medium text-zinc-200">{isKo ? "단축키" : "Keyboard shortcuts"}</div>
            <button type="button" onClick={onShortcuts} className="reynr-btn-soft shrink-0">
              {isKo ? "보기와 바꾸기" : "View and change"}
            </button>
          </div>

          {/* Terminal Font Family */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 글꼴" : "Terminal font"}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo ? "시스템에 설치된 모노스페이스 글꼴" : "Installed monospace font"}
              </div>
            </div>
            <div className="relative shrink-0">
              <select
                value={settings.fontFamily}
                onChange={(e) =>
                  onChange({ ...settings, fontFamily: e.target.value as AppSettings["fontFamily"] })
                }
                className="appearance-none w-52 pl-2.5 pr-7 py-1.5 rounded-md border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 hover:border-zinc-500 focus:outline-none focus:border-blue-500 cursor-pointer transition"
              >
                {TERMINAL_FONT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {isKo ? preset.labelKo : preset.labelEn}
                  </option>
                ))}
              </select>
              <svg
                viewBox="0 0 16 16"
                fill="none"
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400"
                aria-hidden="true"
              >
                <path
                  d="M4.5 6.25 8 9.75l3.5-3.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>

          {/* Terminal Font Size */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 글꼴 크기" : "Terminal font size"}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400 font-mono">{settings.fontSize}px</div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={10}
                max={22}
                value={settings.fontSize}
                onChange={(e) =>
                  onChange({ ...settings, fontSize: Number.parseInt(e.target.value, 10) })
                }
                aria-label={isKo ? "글꼴 크기" : "Font size"}
                className="reynr-range w-32"
              />
            </div>
          </div>

          {/* Activity line */}
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 아래에 진행 상황 보기" : "Show progress under the terminal"}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo
                  ? "CLI가 이 컴퓨터에 남긴 대화 기록을 읽어 보여 줍니다."
                  : "Read from the conversation the CLI saves on this computer."}
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showActivity}
              onChange={(e) => onChange({ ...settings, showActivity: e.target.checked })}
              className="w-4 h-4 accent-blue-500 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-200">{isKo ? "구독 사용량 표시" : "Subscription usage"}</div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo
                  ? "Claude Code와 Codex가 알려 준 값만 왼쪽 아래에 보여 줍니다. 새로 시작한 작업부터 적용됩니다."
                  : "Shows what Claude Code and Codex report, at the bottom left. Applies to new tasks."}
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showUsage}
              onChange={(e) => onChange({ ...settings, showUsage: e.target.checked })}
              className="w-4 h-4 accent-blue-500 shrink-0"
            />
          </label>

          {/* Update check */}
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "시작 시 새 버전 확인" : "Check for updates on launch"}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo
                  ? "GitHub Releases 최신 버전만 확인합니다."
                  : "Queries GitHub Releases only. No telemetry."}
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.checkUpdates}
              onChange={(e) => onChange({ ...settings, checkUpdates: e.target.checked })}
              className="w-4 h-4 accent-blue-500 shrink-0"
            />
          </label>

          <div ref={rolesRef} className="pt-3 border-t border-hairline space-y-2">
            <div>
              <div className="font-medium text-zinc-200">{isKo ? "역할별 모델" : "Models by role"}</div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {isKo
                  ? "새 작업, 맡기기, 교차 리뷰에서 역할로 시작할 때 씁니다. 이미 실행 중인 작업은 바뀌지 않습니다."
                  : "Used when you start or hand over work by role, and for second opinions. Running tasks stay as they are."}
              </div>
            </div>
            <div className="-mx-2.5">
              <RolesEditor lang={settings.language} roles={roles} clis={clis} onChange={onRoles} />
            </div>
          </div>

          {/* Detected CLIs & Install Guide */}
          <div className="pt-3 border-t border-hairline space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-200">
                {isKo ? "AI 코딩 CLI 설치 상태" : "AI coding CLIs"}
              </span>
              <button
                type="button"
                onClick={onRefreshClis}
                className="text-blue-400 hover:underline"
              >
                {isKo ? "다시 확인" : "Re-check"}
              </button>
            </div>
            <div>
              {clis.map((cli) => (
                <div key={cli.id} className="min-h-11 flex items-center gap-3">
                  <SessionKindIcon command={cli.id} className="w-4 h-4" />
                  <div className="min-w-0 flex-1">
                    <div className="text-zinc-100">{cli.name}</div>
                    {cli.installed && <div className="text-xs text-zinc-400 font-mono truncate">{cli.path}</div>}
                  </div>
                  {cli.installed ? (
                    <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <button type="button" onClick={() => onInstallCli(cli.id as CliId)} className="reynr-btn-soft">
                      {isKo ? "설치" : "Install"}
                    </button>
                  )}
                </div>
              ))}
              <CustomClis isKo={isKo} clis={customClis} onChange={onCustomClis} />
            </div>
          </div>

          {/* Background Daemon Session Management */}
          <div className="pt-3 border-t border-hairline space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-medium text-zinc-200">
                  {isKo ? "백그라운드 세션 데몬" : "Background session daemon"}
                </div>
                <div className="mt-0.5 text-xs text-zinc-400">
                  {isKo
                    ? `창을 닫아도 실행 중인 ${daemonSessionCount}개 세션이 유지됩니다.`
                    : `${daemonSessionCount} active session(s) stay alive even if you close the window.`}
                </div>
              </div>
              <button
                type="button"
                onClick={onShutdownDaemon}
                className="px-3 h-8 rounded-lg text-rose-300 hover:bg-rose-950 transition shrink-0"
              >
                {isKo ? "모든 세션·데몬 종료" : "Stop all & daemon"}
              </button>
            </div>
            {outdated && (
              <div className="space-y-2">
                <p className="text-xs text-amber-300 leading-relaxed">
                  {isKo
                    ? "업데이트 전 버전이 아직 실행 중입니다. 바꿔야 새 기능이 모두 동작합니다."
                    : "The version from before the update is still running. Switch it for everything new to work."}
                </p>
                <button type="button" onClick={onRenew} className="reynr-btn-soft">
                  {renewLabel(settings.language)}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** CLIs Reynr doesn't know. It only starts the command the user gives. */
function CustomClis({ isKo, clis, onChange }: { isKo: boolean; clis: CustomCli[]; onChange: (clis: CustomCli[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  return (
    <>
      {clis.map((c) => (
        <div key={c.id} className="min-h-11 flex items-center gap-3">
          <SessionKindIcon command={c.command} title={c.name} className="w-4 h-4" />
          <div className="min-w-0 flex-1">
            <div className="text-zinc-100">{c.name}</div>
            <div className="text-xs text-zinc-400 font-mono truncate">{c.command}</div>
          </div>
          <button
            type="button"
            onClick={() => onChange(clis.filter((o) => o.id !== c.id))}
            className="reynr-icon-btn"
            aria-label={isKo ? `${c.name} 목록에서 빼기` : `Remove ${c.name}`}
            title={isKo ? "목록에서 빼기" : "Remove from the list"}
          >
            <LineIcon name="close" />
          </button>
        </div>
      ))}
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !command.trim()) return;
            onChange([...clis, { id: `cli-${Date.now()}`, name: name.trim(), command: command.trim() }]);
            setAdding(false);
            setName("");
            setCommand("");
          }}
          className="pt-2 space-y-2"
        >
          <div className="flex gap-2">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isKo ? "이름" : "Name"}
              aria-label={isKo ? "CLI 이름" : "CLI name"}
              className="reynr-input w-1/3"
            />
            <input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={isKo ? "실행할 명령" : "Command to run"}
              aria-label={isKo ? "실행할 명령" : "Command to run"}
              className="reynr-input flex-1 min-w-0 font-mono"
            />
          </div>
          <p className="text-xs text-zinc-400">
            {isKo
              ? "상태를 알려 주지 않는 CLI는 “상태 모름”으로 나오고, 자동 기록과 알림이 없습니다."
              : "A CLI that doesn't report its status shows “No status” and has no automatic history or notifications."}
          </p>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setAdding(false)} className="reynr-btn">
              {isKo ? "취소" : "Cancel"}
            </button>
            <button type="submit" disabled={!name.trim() || !command.trim()} className="reynr-btn-primary">
              {isKo ? "추가" : "Add"}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="h-9 text-xs text-zinc-400 hover:text-zinc-100 transition">
          {isKo ? "+ 다른 CLI 추가" : "+ Add another CLI"}
        </button>
      )}
    </>
  );
}
