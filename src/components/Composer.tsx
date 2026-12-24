import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LineIcon } from "./Icons";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { renewLabel } from "./RenewDialog";
import { backendMessage } from "../lib/backend";
import { oldDaemonMessage, promptSession, type AgentStatus } from "../lib/tauri";

/** Unsent text of each session, kept while the terminal is shown. */
const drafts = new Map<string, string>();

export interface ComposerProps {
  lang: UiLanguage;
  sessionId: string;
  status: AgentStatus;
  /** Changes when the keyboard should come here; null while something else is in front. */
  focusRequest: number | null;
  onSent: (text: string) => void;
  onShowTerminal: () => void;
  onRenew: () => void;
}

/** Types into the agent's own terminal. Questions the CLI asks are answered there, never here. */
export function Composer({ lang, sessionId, status, focusRequest, onSent, onShowTerminal, onRenew }: ComposerProps) {
  const [text, setText] = useState(() => drafts.get(sessionId) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);

  const change = (value: string) => {
    drafts.set(sessionId, value);
    setText(value);
    setError(null);
  };

  useEffect(() => {
    if (focusRequest !== null) boxRef.current?.focus();
  }, [focusRequest]);
  useEffect(() => setError(null), [status]);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text]);

  const busy = status === "working" || status === "blocked";
  const canSend = text.trim() !== "" && !busy && !sending;
  const sendingRef = useRef(false);
  const send = async (afterDraft = false) => {
    // The box has the last syllable before React does.
    const question = boxRef.current?.value ?? text;
    if (!question.trim() || busy || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await promptSession(sessionId, question, lang, { afterDraft });
      onSent(question.trim());
      change("");
    } catch (err) {
      setError(String(err));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  // With a Korean input method WebKit can report Enter as a key of the input method (229), which
  // looks like finishing a syllable. If it then breaks the line, it was meant to send.
  const sendRef = useRef(send);
  sendRef.current = send;
  const shiftRef = useRef(false);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onBeforeInput = (e: InputEvent) => {
      const lineBreak = e.inputType === "insertLineBreak" || e.inputType === "insertParagraph";
      if (!lineBreak || shiftRef.current || e.isComposing) return;
      e.preventDefault();
      void sendRef.current();
    };
    box.addEventListener("beforeinput", onBeforeInput);
    return () => box.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  const hint =
    error ??
    (text.trim() && status === "working"
      ? tr(lang, "답변이 끝나면 보낼 수 있습니다", "You can send this when the answer is finished")
      : text.trim() && status === "blocked"
        ? tr(lang, "에이전트의 확인 질문에 먼저 답해 주세요", "Answer the agent's question first")
        : null);

  return (
    <div className="shrink-0 px-7 pt-2 pb-3">
      <div className="max-w-[760px] mx-auto">
        {hint && (
          <p role="status" className={`mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${error ? "text-amber-300" : "text-zinc-400"}`}>
            <span className="min-w-0">{hint}</span>
            {error === oldDaemonMessage(lang) && (
              <button type="button" onClick={onRenew} className="reynr-btn-soft reynr-btn-small shrink-0">
                {renewLabel(lang)}
              </button>
            )}
            {error === backendMessage(lang, "reynr:prompt-draft") && (
              <button type="button" onClick={() => void send(true)} className="shrink-0 text-zinc-200 hover:underline">
                {tr(lang, "이어서 보내기", "Send both")}
              </button>
            )}
            {(error || status === "blocked") && error !== oldDaemonMessage(lang) && (
              <button type="button" onClick={onShowTerminal} className="shrink-0 text-zinc-200 hover:underline">
                {tr(lang, "터미널로 가기", "Go to the terminal")}
              </button>
            )}
          </p>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-zinc-700 focus-within:border-zinc-500 bg-zinc-950 pl-3.5 pr-1.5 py-1.5 transition">
          <textarea
            ref={boxRef}
            rows={1}
            value={text}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              shiftRef.current = e.shiftKey;
              // This Enter may only complete a syllable; see onBeforeInput for when it does more.
              const composing = e.nativeEvent.isComposing || e.keyCode === 229;
              if (e.key !== "Enter" || e.shiftKey || composing) return;
              e.preventDefault();
              void send();
            }}
            aria-label={tr(lang, "지시 입력", "Your message")}
            placeholder={tr(lang, "시킬 일이나 질문을 쓰세요", "Write a task or a question")}
            title={tr(lang, "Enter로 보내기, Shift+Enter로 줄바꿈", "Enter to send, Shift+Enter for a new line")}
            className="flex-1 min-w-0 max-h-40 py-1 resize-none bg-transparent text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!canSend}
            onClick={() => void send()}
            aria-label={tr(lang, "보내기", "Send")}
            title={tr(lang, "보내기 (Enter)", "Send (Enter)")}
            className="reynr-btn-primary reynr-btn-small !px-0 w-7 shrink-0 justify-center"
          >
            <LineIcon name="arrowUp" />
          </button>
        </div>
      </div>
    </div>
  );
}
