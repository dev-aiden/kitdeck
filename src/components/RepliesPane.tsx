import { useCallback, useEffect, useRef, useState } from "react";
import { LineIcon, StatusMark } from "./Icons";
import { CopyButton, Markdown } from "./Markdown";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { readReplies, type AgentStatus, type Replies } from "../lib/tauri";
import { terminalText, type ReplyCli } from "../lib/terminalText";

const REFRESH_MS = 3000;

export interface RepliesPaneProps {
  lang: UiLanguage;
  sessionId: string;
  cli: ReplyCli;
  cwd: string;
  status: AgentStatus;
  statusMessage?: string;
  onShowTerminal: () => void;
}

/** The answers of a session as a readable page. Read-only: everything is typed in the terminal. */
export default function RepliesPane({
  lang,
  sessionId,
  cli,
  cwd,
  status,
  statusMessage,
  onShowTerminal,
}: RepliesPaneProps) {
  const [replies, setReplies] = useState<Replies | null | undefined>(undefined);
  const known = useRef<string | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(
    async (quick: boolean) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const next = await readReplies(cli, cwd, terminalText(sessionId), known.current, quick);
        known.current = next?.id ?? known.current;
        setReplies((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      } catch {
        setReplies((prev) => prev ?? null);
      } finally {
        busy.current = false;
      }
    },
    [cli, cwd, sessionId]
  );

  // The CLI writes its record a moment after the status changes, so look again shortly after.
  useEffect(() => {
    void refresh(false);
    const again = setTimeout(() => void refresh(false), 1000);
    const timer = setInterval(() => void refresh(known.current !== null), REFRESH_MS);
    return () => {
      clearTimeout(again);
      clearInterval(timer);
    };
  }, [refresh, status]);

  const turns = replies?.turns ?? [];
  const lastRef = useRef<HTMLElement | null>(null);
  const lastPrompt = turns.length > 0 ? `${replies?.id}:${turns[turns.length - 1].at}` : null;
  useEffect(() => {
    if (lastPrompt) lastRef.current?.scrollIntoView({ block: "start" });
  }, [lastPrompt]);

  return (
    <div
      className="absolute inset-0 z-[5] flex flex-col bg-zinc-900 text-zinc-100"
      tabIndex={-1}
      aria-label={tr(lang, "답변", "Answers")}
    >
      {status === "blocked" && (
        <button
          type="button"
          onClick={onShowTerminal}
          className="shrink-0 mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-950/70 hover:bg-amber-950 text-left text-xs text-amber-300 flex items-center gap-2 transition"
        >
          <LineIcon name="warning" />
          <span className="flex-1 truncate">
            {statusMessage || tr(lang, "에이전트가 확인을 기다립니다", "The agent is waiting for you")}
          </span>
          <span className="shrink-0 font-medium">{tr(lang, "터미널에서 답하기", "Reply in the terminal")}</span>
          <LineIcon name="arrowRight" />
        </button>
      )}
      {turns.length > 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="max-w-[760px] mx-auto px-7">
            {turns.map((turn, i) => {
              const last = i === turns.length - 1;
              return (
                <article
                  key={`${turn.at}-${i}`}
                  ref={last ? lastRef : undefined}
                  className={`py-7 ${last ? "min-h-full" : "border-b border-hairline"}`}
                >
                  <p className="mb-5 pl-3 border-l-2 border-blue-500 text-[13px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-words line-clamp-4" title={turn.prompt}>
                    {turn.prompt}
                  </p>
                  {turn.reply ? (
                    <>
                      <Markdown text={turn.reply} lang={lang} />
                      <div className="mt-4 -ml-2">
                        <CopyButton text={turn.reply} lang={lang} label={tr(lang, "답변 복사", "Copy answer")} />
                      </div>
                    </>
                  ) : (
                    !last && (
                      <p className="text-xs text-zinc-500">{tr(lang, "답변 없이 끝났습니다", "Ended without an answer")}</p>
                    )
                  )}
                  {last && status === "working" && (
                    <div className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
                      <StatusMark status="working" lang={lang} />
                      {tr(lang, "작업 중", "Working")}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-8 text-center">
          <div className="max-w-xs space-y-3">
            <p className="text-[13px] text-zinc-300">
              {replies === undefined
                ? tr(lang, "답변을 불러오는 중", "Loading answers")
                : tr(lang, "아직 보여 줄 답변이 없습니다", "No answers to show yet")}
            </p>
            {replies !== undefined && (
              <>
                <p className="text-xs leading-relaxed text-zinc-500">
                  {tr(
                    lang,
                    "터미널에서 질문하면 여기에 답변이 정리되어 나옵니다. 답변이 있는데도 비어 있으면 터미널에서 확인해 주세요.",
                    "Ask in the terminal and the answer appears here. If there is one and this page stays empty, read it in the terminal."
                  )}
                </p>
                <button
                  type="button"
                  onClick={onShowTerminal}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 transition"
                >
                  {tr(lang, "터미널로 가기", "Go to the terminal")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
