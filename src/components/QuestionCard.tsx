import { useCallback, useEffect, useRef, useState } from "react";
import { LineIcon } from "./Icons";
import { chooseOption, readQuestion, sameQuestion, type CliQuestion } from "../lib/cliQuestion";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { writeSession } from "../lib/tauri";
import { arrowKey, terminalText, type ReplyCli } from "../lib/terminalText";

const LOOK_MS = 300;
/** A press this soon after the question appeared was meant for what was there before. */
const SETTLE_MS = 500;

/** The question the agent is waiting on, to be answered here when it is one that can be read for certain. */
export function QuestionCard({
  lang,
  sessionId,
  cli,
  message,
  onShowTerminal,
}: {
  lang: UiLanguage;
  sessionId: string;
  cli: ReplyCli;
  message: string | null | undefined;
  onShowTerminal: () => void;
}) {
  const read = useCallback(() => readQuestion(terminalText(sessionId), cli), [sessionId, cli]);
  const [question, setQuestion] = useState<CliQuestion | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    const look = () => {
      const now = read();
      setQuestion((before) => {
        if (sameQuestion(before, now)) return before;
        shownAt.current = Date.now();
        return now;
      });
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [read]);
  useEffect(() => setFailed(false), [question]);

  const choose = async (index: number) => {
    if (!question || sending || Date.now() - shownAt.current < SETTLE_MS) return;
    setSending(true);
    setFailed(false);
    const press = (key: "up" | "down" | "enter") => writeSession(sessionId, key === "enter" ? "\r" : arrowKey(sessionId, key));
    const sent = await chooseOption(question, index, { read, press }).catch(() => false);
    if (!sent) setFailed(true);
    // The screen changes a moment after Enter.
    else await new Promise((r) => setTimeout(r, 1000));
    setSending(false);
  };

  if (!question) {
    return (
      <div className="shrink-0 px-7 pt-2">
        <div role="alert" className="max-w-[720px] mx-auto pl-4 pr-2 py-2 rounded-2xl bg-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
          <LineIcon name="warning" className="w-3.5 h-3.5 text-amber-300" />
          <span className="flex-1 min-w-40 line-clamp-3 break-words text-zinc-200">
            {message || tr(lang, "에이전트가 확인을 기다립니다", "The agent is waiting for you")}
          </span>
          <button type="button" onClick={onShowTerminal} className="reynr-btn-primary reynr-btn-small ml-auto shrink-0">
            {tr(lang, "터미널에서 답하기", "Reply in the terminal")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-0 shrink px-7 pt-2 flex flex-col">
      <section
        role="alert"
        aria-label={tr(lang, "에이전트의 확인 질문", "Question from the agent")}
        className="w-full max-w-[720px] mx-auto p-1.5 rounded-2xl bg-zinc-800 overflow-y-auto"
      >
        <header className="pl-2.5 pr-1 pt-1 pb-2 flex items-center gap-2.5 text-[13px]">
          <LineIcon name="warning" className="w-3.5 h-3.5 text-amber-300" />
          <span className="flex-1 min-w-0 break-words font-medium text-zinc-100">{question.ask}</span>
          <button type="button" onClick={onShowTerminal} className="reynr-btn reynr-btn-small shrink-0 text-zinc-400!">
            {tr(lang, "터미널에서 보기", "Open the terminal")}
          </button>
        </header>
        <pre
          tabIndex={0}
          className="mx-1 mb-1.5 px-3 py-2 max-h-40 overflow-auto rounded-[10px] bg-zinc-950 font-mono text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-words"
        >
          {question.subject}
        </pre>
        <ul>
          {question.options.map((option, i) => (
            <li key={i}>
              <button
                type="button"
                disabled={sending}
                onClick={() => void choose(i)}
                className="w-full min-h-9 px-2.5 py-1.5 rounded-[10px] flex items-start gap-2.5 text-left text-[13px] leading-6 text-zinc-200 hover:bg-zinc-700 hover:text-zinc-50 transition"
              >
                <span className="shrink-0 w-6 h-6 rounded-md bg-zinc-900 text-center text-xs leading-6 text-zinc-400 tabular-nums">{i + 1}</span>
                <span className="min-w-0 break-words">{option}</span>
              </button>
            </li>
          ))}
        </ul>
        {failed && (
          <p role="alert" className="px-2.5 pt-1 pb-1.5 text-xs text-rose-300">
            {tr(lang, "답을 전달하지 못했습니다. 터미널에서 답해 주세요.", "Your answer was not delivered. Reply in the terminal.")}
          </p>
        )}
      </section>
    </div>
  );
}
