import { useState } from "react";
import { tr } from "../lib/i18n";
import { taskName } from "../lib/taskNames";
import type { TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import { replyCli } from "../lib/terminalText";
import { useDialog } from "../lib/useDialog";

export const renewLabel = (lang: UiLanguage) =>
  tr(lang, "새 버전으로 바꾸고 이어하기", "Switch to the new version and resume");

export interface RenewDialogProps {
  lang: UiLanguage;
  sessions: TerminalSession[];
  onRenew: () => Promise<void>;
  onClose: () => void;
}

/** Says what closes before the background process of an older version is replaced. */
export function RenewDialog({ lang, sessions, onRenew, onClose }: RenewDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => !busy && onClose();
  const overlay = useDialog(true, close);
  const agents = sessions.filter((s) => replyCli(s.command)).length;
  const others = sessions.length - agents;
  const working = sessions.filter((s) => replyCli(s.command) && (s.status === "working" || s.status === "blocked"));

  const renew = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRenew();
      onClose();
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={renewLabel(lang)}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md p-5 space-y-4"
      >
        <h2>{renewLabel(lang)}</h2>
        <ul className="space-y-2 text-[13px] text-zinc-200 leading-relaxed list-disc pl-4 marker:text-zinc-500">
          {agents > 0 && (
            <li>
              {tr(
                lang,
                `에이전트 ${agents}개를 닫고 같은 폴더에서 이전 대화로 다시 엽니다. 대화를 확실히 찾지 못하면 고를 수 있게 목록을 보여 줍니다.`,
                `Closes ${agents} agent(s) and reopens each conversation in the same folder. If one can't be told for sure, you pick it from a list.`
              )}
            </li>
          )}
          {others > 0 && (
            <li>
              {tr(
                lang,
                `그 밖의 터미널 ${others}개는 같은 폴더에서 새로 열립니다. 돌리던 서버는 다시 실행해 주세요.`,
                `${others} other terminal(s) open fresh in the same folder. Start any server again yourself.`
              )}
            </li>
          )}
          <li>{tr(lang, "터미널에 쓰다 만 글은 사라집니다.", "Unsent text in the terminals is lost.")}</li>
        </ul>
        {working.length > 0 && (
          <p className="text-[13px] text-amber-300 leading-relaxed">
            {tr(lang, "지금 하던 일이 중단됩니다: ", "This interrupts work in progress: ")}
            {working.map((s) => taskName(lang, s)).join(", ")}
          </p>
        )}
        {error && <p role="alert" className="text-xs text-rose-300 leading-relaxed">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="reynr-btn">
            {tr(lang, "취소", "Cancel")}
          </button>
          <button type="button" autoFocus={working.length === 0} disabled={busy} onClick={() => void renew()} className="reynr-btn-primary">
            {busy ? tr(lang, "바꾸는 중", "Switching") : tr(lang, "바꾸고 이어하기", "Switch and resume")}
          </button>
        </div>
      </div>
    </div>
  );
}
