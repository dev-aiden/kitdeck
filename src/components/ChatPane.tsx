import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { WorkSummary } from "./Activity";
import { Composer } from "./Composer";
import { LineIcon, StatusMark } from "./Icons";
import { CopyButton, Markdown } from "./Markdown";
import { TurnChanges } from "./TurnChanges";
import type { CheckpointCompare } from "../lib/fileTabs";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import type { AgentStatus } from "../lib/tauri";
import type { ReplyCli } from "../lib/terminalText";
import { useConversation } from "../lib/useConversation";

const REFRESH_MS = 3000;

export interface ChatPaneProps {
  lang: UiLanguage;
  sessionId: string;
  cli: ReplyCli;
  cwd: string;
  status: AgentStatus;
  statusMessage?: string;
  /** An agent is changing this folder. */
  agentBusy: boolean;
  /** Go to the previous (-1) or next (1) instruction. Each request has its own number. */
  jump: { direction: -1 | 1; seq: number } | null;
  /** Changes when the keyboard should go to the question box; null while something else is in front. */
  focusRequest: number | null;
  /** Text size against the normal one. */
  scale: number;
  onShowTerminal: () => void;
  onRenew: () => void;
  onOpenChange: (path: string, checkpoint: CheckpointCompare) => void;
  /** Files were put back. */
  onChanged: () => void;
}

/**
 * The conversation of a session as a chat, with what each answer changed. What is written here is
 * typed into the terminal, where the agent runs and where it asks for permission.
 */
export default function ChatPane({
  lang,
  sessionId,
  cli,
  cwd,
  status,
  statusMessage,
  agentBusy,
  jump,
  focusRequest,
  scale,
  onShowTerminal,
  onRenew,
  onOpenChange,
  onChanged,
}: ChatPaneProps) {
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
      style={{ "--chat-scale": scale } as CSSProperties}
      tabIndex={-1}
      aria-label={tr(lang, "채팅", "Chat")}
    >
      {turns.length > 0 || pending !== null ? (
        <div className="relative flex-1 min-h-0 flex flex-col">
        {turns.length > 1 && (
          <div className="reynr-chat-jump absolute z-10 top-1 right-3 flex">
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
        <div ref={scrollRef} className="reynr-chat flex-1 min-h-0 overflow-y-auto">
          <div className="max-w-[720px] mx-auto px-7">
            {turns.map((turn, i) => {
              const last = i === turns.length - 1;
              return (
                <article
                  key={`${turn.at}-${i}`}
                  ref={last ? lastRef : undefined}
                  className={`group/turn pt-9 ${last ? "min-h-full pb-12" : "pb-3"}`}
                >
                  <Asked text={turn.prompt} />
                  <WorkSummary
                    lang={lang}
                    turn={turn}
                    working={last && pending === null && (status === "working" || status === "blocked")}
                  />
                  {turn.reply ? (
                    <>
                      <Markdown text={turn.reply} lang={lang} />
                      <div className={`mt-1.5 -ml-2 transition-opacity ${last ? "" : "opacity-0 group-hover/turn:opacity-100 focus-within:opacity-100"}`}>
                        <CopyButton text={turn.reply} lang={lang} label={tr(lang, "답변 복사", "Copy answer")} />
                      </div>
                    </>
                  ) : (
                    !last && (
                      <p className="text-xs text-zinc-500">{tr(lang, "답변 없이 끝났습니다", "Ended without an answer")}</p>
                    )
                  )}
                  <TurnChanges
                    lang={lang}
                    sessionId={sessionId}
                    cli={cli}
                    cwd={cwd}
                    turn={turn}
                    nextAt={turns[i + 1]?.at ?? null}
                    finished={!last || (status !== "working" && status !== "blocked")}
                    agentBusy={agentBusy}
                    onOpen={onOpenChange}
                    onChanged={onChanged}
                  />
                </article>
              );
            })}
            {pending !== null && (
              <article ref={pendingRef} className="pt-9 pb-12 min-h-full">
                <Asked text={pending} />
                <StatusMark status="working" lang={lang} />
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
                ? tr(lang, "대화를 불러오는 중", "Loading the conversation")
                : tr(lang, "아직 나눈 대화가 없습니다", "No conversation yet")}
            </p>
            {replies !== undefined && (
              <>
                <p className="text-xs leading-relaxed text-zinc-500">
                  {tr(
                    lang,
                    "아래에 시킬 일을 쓰면 여기에서 대화가 이어집니다. 처음 쓰는 CLI라면 터미널에서 로그인을 먼저 마쳐 주세요.",
                    "Write what to do below and the conversation continues here. If this CLI is new to you, sign in through the terminal first."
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
      {status === "blocked" && (
        <div className="shrink-0 px-7 pt-2">
          <div role="alert" className="max-w-[720px] mx-auto pl-4 pr-2 py-2 rounded-2xl bg-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
            <LineIcon name="warning" className="w-3.5 h-3.5 text-amber-300" />
            <span className="flex-1 min-w-40 line-clamp-3 break-words text-zinc-200">
              {statusMessage || tr(lang, "에이전트가 확인을 기다립니다", "The agent is waiting for you")}
            </span>
            <button type="button" onClick={onShowTerminal} className="reynr-btn-primary reynr-btn-small ml-auto shrink-0">
              {tr(lang, "터미널에서 답하기", "Reply in the terminal")}
            </button>
          </div>
        </div>
      )}
      <Composer
        lang={lang}
        sessionId={sessionId}
        status={status}
        focusRequest={focusRequest}
        scale={scale}
        onSent={(text) => setSent({ text, after: lastPrompt })}
        onShowTerminal={onShowTerminal}
        onRenew={onRenew}
      />
    </div>
  );
}

/** What the user asked, on their side of the chat. */
function Asked({ text }: { text: string }) {
  return (
    <p
      title={text}
      className="mb-4 ml-auto w-fit max-w-[78%] px-4 py-2.5 rounded-2xl bg-zinc-800 reynr-chat-text leading-relaxed text-zinc-100 whitespace-pre-wrap break-words line-clamp-[10]"
    >
      {text}
    </p>
  );
}
