import { useEffect, useState } from "react";
import type { UiLanguage } from "../lib/settings";
import { openExternalUrl } from "../lib/tauri";

export interface LocalPreviewPanelProps {
  lang?: UiLanguage;
  detectedUrls: string[];
  activeUrl: string | null;
  onSelectUrl: (url: string) => void;
}

const ALLOWED_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function sanitizeLocalPreviewUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!ALLOWED_LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function LocalPreviewPanel({
  lang = "ko",
  detectedUrls,
  activeUrl,
  onSelectUrl,
}: LocalPreviewPanelProps) {
  const isKo = lang === "ko";
  const [inputValue, setInputValue] = useState(activeUrl ?? "");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (activeUrl) {
      setInputValue(activeUrl);
      setErrorMsg(null);
    }
  }, [activeUrl]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safe = sanitizeLocalPreviewUrl(inputValue);
    if (!safe) {
      setErrorMsg(
        isKo
          ? "보안을 위해 localhost 또는 127.0.0.1 주소만 미리보기할 수 있습니다."
          : "For security, only localhost or 127.0.0.1 URLs can be previewed."
      );
      return;
    }
    setErrorMsg(null);
    onSelectUrl(safe);
    setReloadNonce((n) => n + 1);
  };

  const safeActiveUrl = activeUrl ? sanitizeLocalPreviewUrl(activeUrl) : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-zinc-950 text-xs">
      {/* Address bar & Controls */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 p-2 border-b border-zinc-800 bg-zinc-900/70 space-y-1.5"
      >
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="http://localhost:5173"
            className="flex-1 min-w-0 px-2 py-1 rounded border border-zinc-700 bg-zinc-950 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="px-2 py-1 rounded border border-zinc-700 bg-zinc-800 hover:border-blue-500 text-zinc-200 transition shrink-0"
            title={isKo ? "이동 및 새로고침" : "Go & Reload"}
          >
            ↻
          </button>
          <button
            type="button"
            onClick={() => setViewport((v) => (v === "desktop" ? "mobile" : "desktop"))}
            className={`px-2 py-1 rounded border transition shrink-0 ${
              viewport === "mobile"
                ? "border-blue-500 text-blue-300 bg-blue-950/40"
                : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
            }`}
            title={
              viewport === "mobile"
                ? isKo
                  ? "데스크톱 너비로 전환"
                  : "Switch to desktop width"
                : isKo
                  ? "모바일(375px) 너비로 전환"
                  : "Switch to mobile (375px) width"
            }
          >
            {viewport === "mobile" ? "📱" : "🖥"}
          </button>
          {safeActiveUrl && (
            <button
              type="button"
              onClick={() => void openExternalUrl(safeActiveUrl)}
              className="px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-emerald-500 hover:text-emerald-300 transition shrink-0"
              title={isKo ? "외부 브라우저에서 열기" : "Open in external browser"}
            >
              ↗
            </button>
          )}
        </div>

        {detectedUrls.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {detectedUrls.map((url) => {
              const selected = safeActiveUrl === sanitizeLocalPreviewUrl(url);
              return (
                <button
                  key={url}
                  type="button"
                  onClick={() => {
                    onSelectUrl(url);
                    setErrorMsg(null);
                  }}
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border transition ${
                    selected
                      ? "border-emerald-500/70 bg-emerald-950/40 text-emerald-300"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                  }`}
                >
                  {url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </button>
              );
            })}
          </div>
        )}

        {errorMsg && <p className="text-[11px] text-amber-400">{errorMsg}</p>}
      </form>

      {/* Preview Viewport */}
      {safeActiveUrl ? (
        <div className="flex-1 min-h-0 bg-zinc-950 flex items-stretch justify-center overflow-auto p-1.5">
          <div
            className={`bg-white rounded-md overflow-hidden border border-zinc-800 shadow-inner flex flex-col ${
              viewport === "mobile" ? "w-[375px] max-w-full" : "w-full"
            }`}
          >
            <iframe
              key={`${safeActiveUrl}-${reloadNonce}`}
              src={safeActiveUrl}
              title="Kitdeck Localhost Preview"
              className="w-full flex-1 border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
            />
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-6 text-center">
          <div className="max-w-[240px] space-y-2.5">
            <div className="text-zinc-300 font-medium">
              {isKo ? "로컬 미리보기 대기 중" : "Waiting for local server"}
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              {isKo ? (
                <>
                  터미널에서 Dev 서버를 실행하면 <span className="font-mono text-zinc-400">localhost</span>{" "}
                  주소가 자동 감지되어 여기에 표시됩니다.
                </>
              ) : (
                <>
                  Start a dev server in any terminal and its{" "}
                  <span className="font-mono text-zinc-400">localhost</span> URL will appear here
                  automatically.
                </>
              )}
            </p>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {["http://localhost:5173", "http://localhost:3000"].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setInputValue(sample);
                    onSelectUrl(sample);
                  }}
                  className="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 hover:border-blue-500 font-mono text-[10px] text-zinc-400 hover:text-zinc-200 transition"
                >
                  {sample.replace("http://", "")}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
