import { useEffect, useState } from "react";
import { SessionKindIcon, StatusMark } from "./Icons";
import { AGENT_CLIS } from "../lib/clis";
import { collabGuide, collabRequest, withContext, type CollabAction } from "../lib/collab";
import { displaySessionTitle } from "../lib/i18n";
import type { TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import { isWindows, readReplies, submitPrompt, type DetectedCli } from "../lib/tauri";
import { replyCli, terminalText } from "../lib/terminalText";
import { useDialog } from "../lib/useDialog";

export interface HandOffDialogProps {
  lang: UiLanguage;
  from: TerminalSession;
  /** Every task of the project. */
  sessions: TerminalSession[];
  clis: DetectedCli[];
  /** The project has a commit to copy, and this task is not in a workspace of its own. */
  canIsolate: boolean;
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
  canIsolate,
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
  const [isolated, setIsolated] = useState(false);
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

  const overlay = useDialog(true, onClose);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    const title = displaySessionTitle(lang, from.title);
    const message = withContext(lang, text, title, attach ? (answer ?? null) : null);
    const action: CollabAction = target.startsWith("new:")
      ? { do: "start", cli: target.slice(4), text: message, isolated }
      : { do: "send", task: target, text: message };
    try {
      await collabRequest(from.id, action);
      onDone(
        isKo ? "일을 맡겼습니다" : "Handed over",
        isKo ? "진행 상황은 오른쪽 협업 탭에 있고, 끝나면 답변이 이 작업으로 돌아옵니다." : "Follow it in the Team tab on the right. The answer comes back to this task."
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
      className={`w-full h-9 px-3 rounded-lg flex items-center gap-2 text-[13px] text-left transition ${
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
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isKo ? "다른 작업에 맡기기" : "Hand over to another task"}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md max-h-full overflow-y-auto p-5 space-y-4"
      >
        <div>
          <h2>{isKo ? "다른 작업에 맡기기" : "Hand over to another task"}</h2>
          <p className="mt-1.5 text-[13px] text-zinc-300 leading-relaxed">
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
              <span className="text-xs text-zinc-400">{isKo ? "새로 시작" : "Start"}</span>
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

        <label className="flex items-start gap-2 text-[13px] text-zinc-200">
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
              <span className="block text-xs text-zinc-400">
                {isKo ? "아직 읽을 수 있는 답변이 없습니다." : "There is no readable answer yet."}
              </span>
            )}
          </span>
        </label>

        {target.startsWith("new:") && canIsolate && (
          <label className="flex items-start gap-2 text-[13px] text-zinc-200">
            <input
              type="checkbox"
              checked={isolated}
              onChange={(e) => setIsolated(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              {isKo ? "독립 작업 공간에서 하기" : "Work in an isolated workspace"}
              <span className="block text-xs text-zinc-400 leading-relaxed">
                {isKo
                  ? "마지막 커밋의 복사본에서 일합니다. 커밋하지 않은 변경은 보이지 않습니다."
                  : "Works on a copy of the last commit, without uncommitted changes."}
              </span>
            </span>
          </label>
        )}

        <div className="pt-3 border-t border-hairline space-y-2">
          <label className="flex items-start gap-2 text-[13px] text-zinc-200">
            <input
              type="checkbox"
              checked={collab}
              onChange={(e) => onCollab(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              {isKo ? "에이전트끼리도 서로 맡길 수 있게 하기" : "Let agents hand work to each other too"}
              <span className="block text-xs text-zinc-400 leading-relaxed">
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
                void submitPrompt(from.id, collabGuide(lang, isWindows()));
                onClose();
              }}
              className="ml-5 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-45 text-xs text-zinc-200 transition"
            >
              {isKo ? "이미 켜져 있던 이 에이전트에게 알려 주기" : "Tell this agent, which was already running"}
            </button>
          )}
        </div>

        {error && <p className="text-xs text-rose-300 leading-relaxed">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="reynr-btn"
          >
            {isKo ? "취소" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={!text.trim() || busy || answer === undefined || target === "new:"}
            onClick={() => void send()}
            className="reynr-btn-primary"
          >
            {isKo ? "맡기기" : "Hand over"}
          </button>
        </div>
      </div>
    </div>
  );
}
