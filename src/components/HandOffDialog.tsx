import { useEffect, useState } from "react";
import { SessionKindIcon, StatusMark } from "./Icons";
import { AGENT_CLIS } from "../lib/clis";
import { collabGuide, collabRequest, withContext, type CollabAction } from "../lib/collab";
import { displaySessionTitle } from "../lib/i18n";
import type { TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import { isMacOS, readReplies, submitPrompt, type DetectedCli } from "../lib/tauri";
import { replyCli, terminalText } from "../lib/terminalText";

export interface HandOffDialogProps {
  lang: UiLanguage;
  from: TerminalSession;
  /** Every task of the project. */
  sessions: TerminalSession[];
  clis: DetectedCli[];
  collab: boolean;
  onCollab: (on: boolean) => void;
  onDone: (title: string, body: string) => void;
  onClose: () => void;
}

async function lastAnswer(s: TerminalSession): Promise<string | null> {
  const cli = replyCli(s.command);
  if (!cli) return null;
  const found = await readReplies(cli, s.cwd, terminalText(s.id), null, false).catch(() => null);
  return found?.turns.filter((t) => t.reply).pop()?.reply ?? null;
}

/** Give work, with what one agent just found out, to another agent of the project. */
export function HandOffDialog({
  lang,
  from,
  sessions,
  clis,
  collab,
  onCollab,
  onDone,
  onClose,
}: HandOffDialogProps) {
  const isKo = lang === "ko";
  const others = sessions.filter((s) => s.id !== from.id && replyCli(s.command));
  const installed = AGENT_CLIS.filter((c) => clis.some((d) => d.id === c.id && d.installed));
  const [target, setTarget] = useState<string>(others[0]?.id ?? `new:${installed[0]?.id ?? ""}`);
  const [text, setText] = useState("");
  const [attach, setAttach] = useState(true);
  const [answer, setAnswer] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void lastAnswer(from).then((a) => !cancelled && setAnswer(a));
    return () => {
      cancelled = true;
    };
  }, [from.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.isComposing && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    const title = displaySessionTitle(lang, from.title);
    const message = withContext(lang, text, title, attach ? (answer ?? null) : null);
    const action: CollabAction = target.startsWith("new:")
      ? { do: "start", cli: target.slice(4), text: message }
      : { do: "send", task: target, text: message };
    try {
      await collabRequest(from.id, action);
      onDone(
        isKo ? "일을 맡겼습니다" : "Handed over",
        isKo ? "끝나면 답변이 이 작업으로 돌아옵니다." : "The answer comes back to this task."
      );
      onClose();
    } catch (err) {
      // A daemon left running by an older version does not know this request.
      setError(
        String(err).includes("unknown variant")
          ? isKo
            ? "이전 버전의 백그라운드가 아직 실행 중입니다. 설정에서 모든 세션·데몬 종료를 누른 뒤 다시 해 주세요."
            : "An older background process is still running. Stop all sessions and the daemon in Settings, then try again."
          : String(err)
      );
      setBusy(false);
    }
  };

  const option = (id: string, icon: React.ReactNode, label: string, extra?: React.ReactNode) => (
    <button
      key={id}
      type="button"
      role="radio"
      aria-checked={target === id}
      onClick={() => setTarget(id)}
      className={`w-full h-9 px-3 rounded-lg flex items-center gap-2 text-xs text-left transition ${
        target === id ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"
      }`}
    >
      {icon}
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {extra}
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isKo ? "다른 작업에 맡기기" : "Hand over to another task"}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-hairline bg-zinc-900 text-zinc-100 shadow-2xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-sm font-semibold">{isKo ? "다른 작업에 맡기기" : "Hand over to another task"}</h2>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            {isKo
              ? "받는 쪽이 쉬고 있을 때 전달하고, 끝나면 답변을 이 작업으로 가져옵니다."
              : "Delivered when the other agent is free. Its answer comes back to this task."}
          </p>
        </div>

        <div role="radiogroup" aria-label={isKo ? "누구에게" : "To"} className="space-y-0.5 max-h-52 overflow-y-auto">
          {others.map((s) =>
            option(
              s.id,
              <SessionKindIcon command={s.command} title={s.title} />,
              displaySessionTitle(lang, s.title),
              <StatusMark status={s.status} lang={lang} />
            )
          )}
          {installed.map((c) =>
            option(
              `new:${c.id}`,
              <SessionKindIcon command={c.id} />,
              isKo ? `새 ${c.name}` : `New ${c.name}`,
              <span className="text-[11px] text-zinc-500">{isKo ? "새로 시작" : "Start"}</span>
            )
          )}
        </div>

        <textarea
          autoFocus
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) void send();
          }}
          placeholder={isKo ? "예: 이 변경을 검토하고 문제만 알려줘" : "e.g. Review this change and list only problems"}
          className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 resize-none focus:outline-none focus:border-blue-500"
        />

        <label className="flex items-start gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={attach && answer !== null}
            disabled={answer === null}
            onChange={(e) => setAttach(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            {isKo ? "이 작업의 마지막 답변도 함께 보내기" : "Include this task's last answer"}
            {answer === null && (
              <span className="block text-[11px] text-zinc-500">
                {isKo ? "아직 읽을 수 있는 답변이 없습니다." : "There is no readable answer yet."}
              </span>
            )}
          </span>
        </label>

        <div className="pt-3 border-t border-hairline space-y-2">
          <label className="flex items-start gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={collab}
              onChange={(e) => onCollab(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              {isKo ? "에이전트끼리도 서로 맡길 수 있게 하기" : "Let agents hand work to each other too"}
              <span className="block text-[11px] text-zinc-500 leading-relaxed">
                {isKo
                  ? "이 프로젝트에만 적용됩니다. 구독 사용량이 더 빨리 줄어들 수 있습니다."
                  : "Only for this project. It can use up your subscription faster."}
              </span>
            </span>
          </label>
          {collab && (
            <button
              type="button"
              disabled={from.status === "working" || from.status === "blocked"}
              onClick={() => {
                void submitPrompt(from.id, collabGuide(lang, !isMacOS() && navigator.userAgent.includes("Windows")));
                onClose();
              }}
              className="ml-5 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-45 text-xs text-zinc-200 transition"
            >
              {isKo ? "이 에이전트에게 사용법 알려 주기" : "Tell this agent how"}
            </button>
          )}
        </div>

        {error && <p className="text-xs text-rose-300 leading-relaxed">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-zinc-300 hover:bg-zinc-800 transition"
          >
            {isKo ? "취소" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={!text.trim() || busy || answer === undefined || target === "new:"}
            onClick={() => void send()}
            className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-xs font-medium text-white transition"
          >
            {isKo ? "맡기기" : "Hand over"}
          </button>
        </div>
      </div>
    </div>
  );
}
