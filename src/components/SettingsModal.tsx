import { useEffect } from "react";
import { LineIcon } from "./Icons";
import {
  resolveTheme,
  TERMINAL_FONT_PRESETS,
  type AppSettings,
  type ThemeMode,
  type UiLanguage,
} from "../lib/settings";
import { PALETTE_IDS, paletteName, paletteSwatch } from "../lib/themes";
import { openExternalUrl, type DetectedCli } from "../lib/tauri";
import { CURRENT_VERSION } from "../lib/update";

export interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  clis: DetectedCli[];
  daemonSessionCount: number;
  onChange: (next: AppSettings) => void;
  onRefreshClis: () => void;
  onShutdownDaemon: () => void;
  onClose: () => void;
}

const CLI_DOCS: Record<string, string> = {
  claude: "https://docs.anthropic.com/en/docs/claude-code/overview",
  codex: "https://github.com/openai/codex",
};

export function SettingsModal({
  open,
  settings,
  clis,
  daemonSessionCount,
  onChange,
  onRefreshClis,
  onShutdownDaemon,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isKo = settings.language === "ko";

  const setTheme = (theme: ThemeMode) => onChange({ ...settings, theme });
  const setLanguage = (language: UiLanguage) => onChange({ ...settings, language });

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="reynr-dialog w-full max-w-md rounded-2xl bg-zinc-900 border border-hairline text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">{isKo ? "설정" : "Settings"}</h2>
            <p className="text-xs text-zinc-400 font-mono">Reynr v{CURRENT_VERSION}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded"
          >
            <LineIcon name="close" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs max-h-[calc(100vh-6rem)] overflow-y-auto">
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
                    className={`rounded-lg pt-1.5 pb-1 text-[11px] transition ${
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
            <div className="flex rounded-md border border-zinc-700 overflow-hidden">
              {(["dark", "light", "system"] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className={`px-2.5 py-1 transition ${
                    settings.theme === mode
                      ? "bg-blue-600 text-white font-medium"
                      : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {mode === "dark"
                    ? isKo
                      ? "다크"
                      : "Dark"
                    : mode === "light"
                      ? isKo
                        ? "라이트"
                        : "Light"
                      : isKo
                        ? "시스템"
                        : "System"}
                </button>
              ))}
            </div>
          </div>

          {/* Terminal Background */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 배경" : "Terminal background"}
              </div>
              <div className="text-zinc-400">
                {isKo
                  ? "다크 배경이 Claude 로고에 최적화됩니다"
                  : "Dark canvas matches Claude mascot best"}
              </div>
            </div>
            <div className="flex rounded-md border border-zinc-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => onChange({ ...settings, terminalTheme: "dark" })}
                className={`px-2.5 py-1 transition ${
                  settings.terminalTheme === "dark"
                    ? "bg-blue-600 text-white font-medium"
                    : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {isKo ? "항상 다크" : "Always dark"}
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...settings, terminalTheme: "match" })}
                className={`px-2.5 py-1 transition ${
                  settings.terminalTheme === "match"
                    ? "bg-blue-600 text-white font-medium"
                    : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {isKo ? "테마 따라가기" : "Match theme"}
              </button>
            </div>
          </div>

          {/* Language */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">{isKo ? "언어" : "Language"}</div>
              <div className="text-zinc-400">{isKo ? "인터페이스 표시 언어" : "UI display language"}</div>
            </div>
            <div className="flex rounded-md border border-zinc-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setLanguage("ko")}
                className={`px-2.5 py-1 transition ${
                  settings.language === "ko"
                    ? "bg-blue-600 text-white font-medium"
                    : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                한국어
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                className={`px-2.5 py-1 transition ${
                  settings.language === "en"
                    ? "bg-blue-600 text-white font-medium"
                    : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                English
              </button>
            </div>
          </div>

          {/* Terminal Font Family */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "터미널 글꼴" : "Terminal font"}
              </div>
              <div className="text-zinc-400">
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
              <div className="text-zinc-400 font-mono">{settings.fontSize}px</div>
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
                className="w-32 h-1.5 rounded-full bg-zinc-700 accent-blue-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Update check */}
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-200">
                {isKo ? "시작 시 새 버전 확인" : "Check for updates on launch"}
              </div>
              <div className="text-zinc-400">
                {isKo
                  ? "GitHub Releases 최신 버전만 확인합니다."
                  : "Queries GitHub Releases only. No telemetry."}
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.checkUpdates}
              onChange={(e) => onChange({ ...settings, checkUpdates: e.target.checked })}
              className="w-4 h-4 accent-blue-500"
            />
          </label>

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
            <div className="space-y-1.5">
              {clis.map((cli) => (
                <div
                  key={cli.id}
                  className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          cli.installed ? "bg-emerald-400" : "bg-zinc-500"
                        }`}
                      />
                      <span>{cli.name}</span>
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono truncate mt-0.5">
                      {cli.installed ? cli.path : isKo ? "설치되지 않음" : "Not installed"}
                    </div>
                  </div>
                  {!cli.installed && CLI_DOCS[cli.id] && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(CLI_DOCS[cli.id])}
                      className="px-2 py-1 rounded border border-zinc-700 hover:border-zinc-600 hover:bg-zinc-800/60 text-zinc-300 shrink-0"
                    >
                      {isKo ? "설치 안내" : "Install"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Background Daemon Session Management */}
          <div className="pt-3 border-t border-hairline space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-medium text-zinc-200">
                  {isKo ? "백그라운드 세션 데몬" : "Background session daemon"}
                </div>
                <div className="text-zinc-400">
                  {isKo
                    ? `창을 닫아도 실행 중인 ${daemonSessionCount}개 세션이 유지됩니다.`
                    : `${daemonSessionCount} active session(s) stay alive even if you close the window.`}
                </div>
              </div>
              <button
                type="button"
                onClick={onShutdownDaemon}
                className="px-2.5 py-1.5 rounded-md border border-rose-500/50 bg-rose-950/30 text-rose-300 hover:bg-rose-900/50 transition shrink-0"
              >
                {isKo ? "모든 세션·데몬 종료" : "Stop all & daemon"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
