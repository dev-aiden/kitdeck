import { useCallback, useEffect, useState } from "react";
import { LineIcon, SessionKindIcon } from "./Icons";
import { collabGuide, onBoardChanged, teamBoard, type BoardAction, type HandedOver, type TeamBoard } from "../lib/collab";
import { displaySessionTitle } from "../lib/i18n";
import { taskName } from "../lib/taskNames";
import type { UiLanguage } from "../lib/settings";
import type { TerminalSession } from "../lib/sessions";
import { isWindows, oldDaemonMessage, promptSession, withOldDaemon } from "../lib/tauri";
import { replyCli } from "../lib/terminalText";
import { renewLabel } from "./RenewDialog";
import { Markdown } from "./Markdown";

export interface TeamPanelProps {
  lang: UiLanguage;
  projectId: string;
  sessions: TerminalSession[];
  collab: boolean;
  onCollab: (on: boolean) => void;
  onOpenSession: (sessionId: string) => void;
  onRenew: () => void;
}

const STATES: Record<HandedOver["state"], { ko: string; en: string; tone: string }> = {
  queued: { ko: "전달 대기", en: "Waiting", tone: "text-zinc-400" },
  working: { ko: "작업 중", en: "Working", tone: "text-blue-300" },
  done: { ko: "답변 옴", en: "Answered", tone: "text-emerald-300" },
  closed: { ko: "답변 없이 끝남", en: "Ended, no answer", tone: "text-amber-300" },
};

/** Who asked whom for what, and what every agent of the project should know. */
export function TeamPanel({ lang, projectId, sessions, collab, onCollab, onOpenSession, onRenew }: TeamPanelProps) {
  const isKo = lang === "ko";
  const [board, setBoard] = useState<TeamBoard>({ requests: [], notes: [], guided: [] });
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const act = useCallback(
    async (action?: BoardAction) => {
      try {
        setBoard(await teamBoard(projectId, action));
        setError(null);
        return true;
      } catch (err) {
        setError(withOldDaemon(lang, err));
        return false;
      }
    },
    [projectId, lang]
  );

  useEffect(() => {
    void act();
    const stop = onBoardChanged((id) => id === projectId && void act());
    return () => void stop.then((f) => f()).catch(() => {});
  }, [act, projectId]);

  // A task is told as it starts, a moment after it appears here.
  const agents = sessions.filter((s) => replyCli(s.command));
  const agentIds = agents.map((s) => s.id).join();
  useEffect(() => {
    const timer = setTimeout(() => void act(), 1500);
    return () => clearTimeout(timer);
  }, [act, agentIds]);

  const tell = async (sessionId: string) => {
    try {
      await promptSession(sessionId, collabGuide(lang, isWindows()), lang, { guide: true });
      await act();
    } catch (err) {
      setError(String(err));
    }
  };

  const task = (id: string, title: string) => {
    const open = sessions.find((s) => s.id === id);
    const label = open ? taskName(lang, open) : displaySessionTitle(lang, title);
    return open ? (
      <button type="button" onClick={() => onOpenSession(id)} className="truncate font-medium text-zinc-100 hover:underline">
        {label}
      </button>
    ) : (
      <span className="truncate text-zinc-400">{label}</span>
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-xs">
      <label className="flex items-start justify-between gap-3 px-3.5 py-3 border-b border-hairline cursor-pointer">
        <span>
          <span className="block text-[13px] text-zinc-100">
            {isKo ? "에이전트끼리 서로 맡기기" : "Let agents hand work to each other"}
          </span>
          <span className="block mt-0.5 text-zinc-400 leading-relaxed">
            {isKo
              ? "켠 뒤에 시작한 작업부터 스스로 묻고, 맡기고, 메모를 나눕니다. 구독 사용량이 더 빨리 줄 수 있습니다."
              : "Tasks started from then on ask, hand over and share notes on their own. It can use up your subscription faster."}
          </span>
        </span>
        <input
          type="checkbox"
          checked={collab}
          onChange={(e) => onCollab(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-blue-500 shrink-0"
        />
      </label>

      {collab && (
        <section className="px-3.5 py-3 border-b border-hairline">
          <h3 className="text-zinc-400">{isKo ? "함께 일하는 에이전트" : "Agents working together"}</h3>
          {agents.length === 0 ? (
            <p className="mt-2 text-zinc-500 leading-relaxed">
              {isKo ? "새로 시작한 에이전트가 여기에 나옵니다." : "Agents you start appear here."}
            </p>
          ) : (
            <ul className="mt-1">
              {agents.map((s) => (
                <li key={s.id} className="h-8 flex items-center gap-2">
                  <SessionKindIcon command={s.command} className="w-3.5 h-3.5" />
                  <span className="flex-1 min-w-0 flex">{task(s.id, s.title)}</span>
                  {board.guided.includes(s.id) ? (
                    <span className="shrink-0 text-emerald-300">{isKo ? "참여 중" : "Joined"}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void tell(s.id)}
                      title={
                        isKo
                          ? "켜기 전에 시작한 에이전트입니다. 함께 일하는 방법을 터미널에 입력해 알려 줍니다."
                          : "This agent hasn't been told yet. Types the instructions into its terminal."
                      }
                      className="reynr-btn-soft reynr-btn-small shrink-0"
                    >
                      {isKo ? "참여시키기" : "Let it join"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {agents.some((s) => board.guided.includes(s.id)) && (
            <p className="mt-2 text-zinc-400 leading-relaxed">
              {isKo
                ? "이렇게 시켜 보세요: “Codex에게 이 변경의 리뷰를 맡겨줘”"
                : "Try asking: “Have Codex review this change”"}
            </p>
          )}
        </section>
      )}

      {error && (
        <div role="alert" className="px-3.5 py-2 text-rose-300 leading-relaxed">
          <p>{error}</p>
          {error === oldDaemonMessage(lang) && (
            <button type="button" onClick={onRenew} className="reynr-btn-soft mt-2 block">
              {renewLabel(lang)}
            </button>
          )}
        </div>
      )}

      <section className="px-3.5 py-3 border-b border-hairline">
        <h3 className="text-zinc-400">{isKo ? "맡긴 일" : "Handed over"}</h3>
        {board.requests.length === 0 ? (
          <p className="mt-2 text-zinc-500 leading-relaxed">
            {isKo
              ? "아직 없습니다. 터미널 위의 맡기기 버튼으로 시작할 수 있습니다."
              : "Nothing yet. Start with the hand-over button above a terminal."}
          </p>
        ) : (
          <ul className="mt-1 -mx-1.5">
            {[...board.requests].reverse().map((r) => {
              const isOpen = open === r.id;
              return (
                <li key={r.id} className="px-1.5 py-2 rounded-lg hover:bg-zinc-800/40">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {task(r.from, r.from_title)}
                    <LineIcon name="arrowRight" className="w-3 h-3 shrink-0 text-zinc-500" />
                    {task(r.to, r.to_title)}
                    <span className={`ml-auto shrink-0 ${STATES[r.state].tone}`}>
                      {isKo ? STATES[r.state].ko : STATES[r.state].en}
                    </span>
                    {r.state === "queued" && (
                      <button
                        type="button"
                        className="reynr-icon-btn"
                        onClick={() => void act({ do: "cancel", id: r.id })}
                        title={isKo ? "전달하기 전에 취소" : "Take back before it is delivered"}
                      >
                        <LineIcon name="close" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.id)}
                    className={`mt-1 block w-full text-left text-zinc-300 leading-relaxed ${isOpen ? "whitespace-pre-wrap break-words" : "truncate"}`}
                  >
                    {isOpen ? r.text : r.text.split("\n")[0]}
                  </button>
                  {isOpen && r.answer && (
                    <div className="mt-2 pl-3 border-l-2 border-zinc-700 reynr-prose-small">
                      <Markdown text={r.answer} lang={lang} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="px-3.5 py-3">
        <h3 className="text-zinc-400">{isKo ? "공유 메모" : "Shared notes"}</h3>
        <p className="mt-1 text-zinc-500 leading-relaxed">
          {isKo
            ? "모든 에이전트가 알아야 할 결정을 적어 둡니다. 이 컴퓨터에만 저장됩니다."
            : "Decisions every agent should know. Saved on this computer only."}
        </p>
        <ul className="mt-1.5">
          {board.notes.map((n) => (
            <li key={n.id} className="group flex items-start gap-2 py-1.5">
              <span className="flex-1 min-w-0 text-[13px] text-zinc-200 leading-relaxed break-words whitespace-pre-wrap">
                {n.text}
                {n.author && <span className="text-xs text-zinc-500"> · {displaySessionTitle(lang, n.author)}</span>}
              </span>
              <button
                type="button"
                className="reynr-icon-btn"
                onClick={() => void act({ do: "remove_note", id: n.id })}
                title={isKo ? "메모 지우기" : "Delete note"}
              >
                <LineIcon name="close" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            void act({ do: "add_note", text }).then((ok) => ok && setText(""));
          }}
        >
          <input
            type="text"
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            placeholder={isKo ? "예: API는 v2만 쓴다" : "e.g. Use API v2 only"}
            aria-label={isKo ? "새 메모" : "New note"}
            className="reynr-input flex-1 min-w-0"
          />
          <button type="submit" disabled={!text.trim()} className="reynr-btn-soft">
            {isKo ? "추가" : "Add"}
          </button>
        </form>
      </section>
    </div>
  );
}
