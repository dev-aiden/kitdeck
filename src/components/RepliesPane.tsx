import { useCallback, useEffect, useRef, useState } from "react";
import { WorkSummary } from "./Activity";
import { Composer } from "./Composer";
import { LineIcon } from "./Icons";
import { CopyButton, Markdown } from "./Markdown";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import type { AgentStatus } from "../lib/tauri";
import type { ReplyCli } from "../lib/terminalText";
import { useConversation } from "../lib/useConversation";

const REFRESH_MS = 3000;

export interface RepliesPaneProps {
  lang: UiLanguage;
  sessionId: string;
  cli: ReplyCli;
  cwd: string;
  status: AgentStatus;
  statusMessage?: string;
  /** Go to the previous (-1) or next (1) instruction. Each request has its own number. */
  jump: { direction: -1 | 1; seq: number } | null;
  /** Changes when the keyboard should go to the question box; null while something else is in front. */
  focusRequest: number | null;
  onShowTerminal: () => void;
  onRenew: () => void;
}

/**
 * The answers of a session as a readable page. A question asked here is typed into the terminal,
 * where the agent runs and where it asks for permission.
 */
export default function RepliesPane({
  lang,
  sessionId,
  cli,
  cwd,
  status,
  statusMessage,
  jump,
  focusRequest,
  onShowTerminal,
  onRenew,
}: RepliesPaneProps) {
  const replies = useConversation({ sessionId, cli, cwd, status }, true, REFRESH_MS);
  const turns = replies?.turns ?? [];
  const lastRef = useRef<HTMLElement | null>(null);
  const lastPrompt = turns.length > 0 ? `${replies?.id}:${turns[turns.length - 1].at}` : null;
  useEffect(() => {
    if (lastPrompt) lastRef.current?.scrollIntoView({ block: "start" });
  }, [lastPrompt]);

  // Shown until the CLI has written the question to its record.
  const [sent, setSent] = useState<{ text: string; after: string | null } | null>(null);
  const pending = sent && sent.after === lastPrompt ? sent.text : null;
  const pendingRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (pending === null) return;
    pendingRef.current?.scrollIntoView({ block: "start" });
    // Commands like /clear never get an answer.
    if (status === "working" || status === "blocked") return;
    const timer = setTimeout(() => setSent(null), 8000);
    return () => clearTimeout(timer);
  }, [pending, status]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const move = useCallback((direction: -1 | 1) => {
    const page = scrollRef.current;
    if (!page) return;
    const top = page.getBoundingClientRect().top;
    // The one being read is within a few pixels of the top; go past it.
    const starts = [...page.querySelectorAll("article")].filter((a) => {
      const y = a.getBoundingClientRect().top - top;
      return direction < 0 ? y < -4 : y > 4;
    });
    (direction < 0 ? starts[starts.length - 1] : starts[0])?.scrollIntoView({ block: "start" });
  }, []);
  // A request made before the page was opened only opens it.
  const handledRef = useRef(jump?.seq);
  useEffect(() => {
    if (!jump || handledRef.current === jump.seq) return;
    handledRef.current = jump.seq;
    move(jump.direction);
  }, [jump, move]);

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
      {turns.length > 0 || pending !== null ? (
        <div className="relative flex-1 min-h-0 flex flex-col">
        {turns.length > 1 && (
          <div className="absolute right-3 top-3 z-10 flex rounded-lg bg-zinc-900">
            <button
              type="button"
              onClick={() => move(-1)}
              className="reynr-icon-btn"
              aria-label={tr(lang, "이전 지시", "Previous instruction")}
              title={tr(lang, "이전 지시", "Previous instruction")}
            >
              <LineIcon name="arrowUp" />
            </button>
            <button
              type="button"
              onClick={() => move(1)}
              className="reynr-icon-btn"
              aria-label={tr(lang, "다음 지시", "Next instruction")}
              title={tr(lang, "다음 지시", "Next instruction")}
            >
              <LineIcon name="arrowDown" />
            </button>
          </div>
        )}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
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
                  <WorkSummary
                    lang={lang}
                    cli={cli}
                    cwd={cwd}
                    turn={turn}
                    working={last && pending === null && (status === "working" || status === "blocked")}
                  />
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
                </article>
              );
            })}
            {pending !== null && (
              <article ref={pendingRef} className="py-7 min-h-full">
                <p className="pl-3 border-l-2 border-blue-500 text-[13px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-words line-clamp-4">
                  {pending}
                </p>
              </article>
            )}
          </div>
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
                    "아래에서 질문하면 여기에 답변이 정리되어 나옵니다. 답변이 있는데도 비어 있으면 터미널에서 확인해 주세요.",
                    "Ask below and the answer appears here. If there is one and this page stays empty, read it in the terminal."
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
      <Composer
        lang={lang}
        sessionId={sessionId}
        status={status}
        focusRequest={focusRequest}
        onSent={(text) => setSent({ text, after: lastPrompt })}
        onShowTerminal={onShowTerminal}
        onRenew={onRenew}
      />
    </div>
  );
}
