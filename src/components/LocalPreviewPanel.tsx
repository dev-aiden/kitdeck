import { useEffect, useRef, useState } from "react";
import { LineIcon } from "./Icons";
import type { UiLanguage } from "../lib/settings";
import { formatPicks, readPicked, type Picked } from "../lib/preview";
import { openExternalUrl, probeLocalPort } from "../lib/tauri";

export interface LocalPreviewPanelProps {
  lang?: UiLanguage;
  detectedUrls: string[];
  activeUrl: string | null;
  onSelectUrl: (url: string) => void;
  /** Null when no agent is open to ask. */
  onSendToAgent: ((prompt: string) => void) | null;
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
  onSendToAgent,
}: LocalPreviewPanelProps) {
  const isKo = lang === "ko";
  const [inputValue, setInputValue] = useState(activeUrl ?? "");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // 서버가 없으면 iframe 이 빈 화면으로 남아 아무 일도 안 일어난 것처럼 보인다. 불러오는 중·응답 없음을 표시한다.
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "slow" | "down">("loading");
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (activeUrl) {
      setInputValue(activeUrl);
      setErrorMsg(null);
    }
  }, [activeUrl]);

  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  pickingRef.current = picking;
  const [picks, setPicks] = useState<{ picked: Picked; request: string }[]>([]);
  const askPage = useRef(() => {});
  askPage.current = () =>
    // Says nothing the page could not know, so it may go to wherever the page has moved.
    frameRef.current?.contentWindow?.postMessage(
      { reynrPicker: { on: picking, marks: picks.map((p) => p.picked.id) } },
      "*"
    );
  useEffect(() => askPage.current(), [picking, picks]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const said = (e.data as { reynrPicker?: Record<string, unknown> } | null)?.reynrPicker;
      if (typeof said !== "object" || said === null) return;
      if (said.ready) {
        // Another page: what was pointed at before is gone.
        setPicks([]);
        askPage.current();
      } else if (said.cancelled) {
        setPicking(false);
      } else {
        const picked = readPicked(said.picked);
        // Only while the user is choosing, whatever the page says.
        if (!picked || !pickingRef.current) return;
        pickingRef.current = false;
        setPicking(false);
        setPicks((prev) =>
          prev.length < 10 && prev.every((p) => p.picked.id !== picked.id)
            ? [...prev, { picked, request: "" }]
            : prev
        );
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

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

  const sendPicks = () => {
    if (!onSendToAgent || !safeActiveUrl || !picks.some((p) => p.request.trim())) return;
    onSendToAgent(formatPicks(isKo, safeActiveUrl, picks));
    setPicks([]);
  };

  // The open address is already in the box above.
  const others = detectedUrls.filter((url) => sanitizeLocalPreviewUrl(url) !== safeActiveUrl);

  useEffect(() => {
    if (!safeActiveUrl) return;
    let cancelled = false;
    setLoadState("loading");
    if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    slowTimerRef.current = setTimeout(() => {
      setLoadState((s) => (s === "loading" ? "slow" : s));
    }, 6000);
    const parsed = new URL(safeActiveUrl);
    const port = Number(parsed.port) || (parsed.protocol === "https:" ? 443 : 80);
    void probeLocalPort(port).then((open) => {
      if (!cancelled && !open) {
        if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
        setLoadState("down");
      }
    });
    return () => {
      cancelled = true;
      if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    };
  }, [safeActiveUrl, reloadNonce]);

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      {/* Address bar & Controls */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 p-2 border-b border-hairline bg-zinc-900 space-y-1.5"
      >
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="http://localhost:5173"
            className="reynr-input flex-1 min-w-0 font-mono"
          />
          <button
            type="submit"
            className="reynr-icon-btn shrink-0"
            title={isKo ? "이동 및 새로고침" : "Go & Reload"}
          >
            <LineIcon name="refresh" />
          </button>
          <button
            type="button"
            onClick={() => setViewport((v) => (v === "desktop" ? "mobile" : "desktop"))}
            className="reynr-icon-btn shrink-0"
            data-on={viewport === "mobile"}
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
            <LineIcon name={viewport === "mobile" ? "phone" : "monitor"} />
          </button>
          {safeActiveUrl && (
            <button
              type="button"
              onClick={() => void openExternalUrl(safeActiveUrl)}
              className="reynr-icon-btn shrink-0"
              title={isKo ? "외부 브라우저에서 열기" : "Open in external browser"}
            >
              <LineIcon name="external" />
            </button>
          )}
        </div>

        {others.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {others.map((url) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => {
                    onSelectUrl(url);
                    setErrorMsg(null);
                  }}
                  className="reynr-btn-soft font-mono"
                >
                  {url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </button>
            ))}
          </div>
        )}

        {safeActiveUrl && onSendToAgent && loadState === "loaded" && (
          <button
            type="button"
            onClick={() => setPicking((on) => !on)}
            className="reynr-icon-btn w-full !justify-start"
            data-on={picking}
            aria-pressed={picking}
          >
            <LineIcon name="pick" />
            {picking
              ? isKo
                ? "바꾸고 싶은 곳을 누르세요 (Esc로 그만두기)"
                : "Click what you want to change (Esc to stop)"
              : isKo
                ? "화면을 짚어서 수정 요청"
                : "Point at something to change it"}
          </button>
        )}

        {errorMsg && <p className="text-xs text-amber-400">{errorMsg}</p>}
      </form>

      {/* Preview Viewport */}
      {safeActiveUrl ? (
        <div className="bg-zinc-950 flex-1 min-h-0 flex items-stretch justify-center overflow-auto p-1.5">
          <div
            className={`relative bg-white rounded-md overflow-hidden border border-zinc-300 shadow-inner flex flex-col ${
              viewport === "mobile" ? "w-[375px] max-w-full" : "w-full"
            }`}
          >
            <iframe
              ref={frameRef}
              key={`${safeActiveUrl}-${reloadNonce}`}
              src={safeActiveUrl}
              title="Reynr Localhost Preview"
              className="w-full flex-1 border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              onLoad={() => {
                if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
                // 서버가 꺼져 있어도 오류 페이지로 load 가 올 수 있으니 "down" 은 유지한다.
                setLoadState((s) => (s === "down" ? s : "loaded"));
                askPage.current();
              }}
            />
            {loadState !== "loaded" && (
              <div className="absolute inset-0 flex items-center justify-center bg-zinc-900 p-4 text-center text-zinc-400">
                {loadState === "loading" ? (
                  <span className="text-xs">{isKo ? "불러오는 중…" : "Loading…"}</span>
                ) : (
                  <div className="space-y-2 max-w-[240px]">
                    <p className="text-xs leading-relaxed">
                      {isKo
                        ? `${safeActiveUrl} 에서 응답이 없습니다. 개발 서버가 켜져 있는지 확인해 주세요.`
                        : `No response from ${safeActiveUrl}. Make sure the dev server is running.`}
                    </p>
                    <div className="flex justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="reynr-btn-soft"
                      >
                        {isKo ? "다시 시도" : "Retry"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(safeActiveUrl)}
                        className="reynr-btn-soft"
                      >
                        {isKo ? "브라우저로 열기" : "Open in browser"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-6 text-center bg-zinc-950">
          <div className="max-w-[240px] space-y-2.5">
            <div className="text-zinc-300 font-medium">
              {isKo ? "로컬 미리보기 대기 중" : "Waiting for local server"}
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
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
                  className="reynr-btn-soft font-mono"
                >
                  {sample.replace("http://", "")}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {picks.length > 0 && onSendToAgent && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPicks();
          }}
          className="shrink-0 max-h-[45%] overflow-y-auto border-t border-hairline p-2.5 space-y-2"
        >
          {picks.map((p, i) => (
            <div key={p.picked.id} className="flex items-start gap-2">
              <span className="mt-1 w-5 h-5 shrink-0 rounded-full bg-blue-600 text-white text-[11px] font-semibold flex items-center justify-center">
                {i + 1}
              </span>
              <label className="flex-1 min-w-0 space-y-1">
                <span className="block font-mono text-[11px] text-zinc-400 truncate" title={p.picked.selector}>
                  {p.picked.components[0] ? `${p.picked.components[0]} · ` : ""}
                  {p.picked.name}
                </span>
                <input
                  type="text"
                  autoFocus={i === picks.length - 1}
                  value={p.request}
                  onChange={(e) =>
                    setPicks((prev) => prev.map((q) => (q === p ? { ...q, request: e.target.value } : q)))
                  }
                  placeholder={isKo ? "예: 이거 더 크게" : "e.g. Make this bigger"}
                  className="reynr-input w-full"
                />
              </label>
              <button
                type="button"
                onClick={() => setPicks((prev) => prev.filter((q) => q !== p))}
                className="reynr-icon-btn"
                title={isKo ? "빼기" : "Remove"}
              >
                <LineIcon name="close" />
              </button>
            </div>
          ))}
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setPicking(true)} className="reynr-btn-soft">
              {isKo ? "하나 더 짚기" : "Point at another"}
            </button>
            <button type="submit" disabled={!picks.some((p) => p.request.trim())} className="reynr-btn-primary">
              {isKo ? "에이전트에게 보내기" : "Send to agent"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
