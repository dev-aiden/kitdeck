import { useEffect } from "react";
import { remoteCommand } from "../lib/clis";
import type { TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import { submitPrompt } from "../lib/tauri";
import { replyCli } from "../lib/terminalText";

/** Turns on the CLI's own remote access. Reynr opens no port and sees none of the traffic. */
export function RemoteDialog({
  lang,
  session,
  onClose,
}: {
  lang: UiLanguage;
  session: TerminalSession;
  onClose: () => void;
}) {
  const isKo = lang === "ko";
  const remote = remoteCommand(replyCli(session.command));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!remote) return null;
  const busy = session.status === "working" || session.status === "blocked";
  const claude = remote.via === "Anthropic";
  const lines = isKo
    ? [
        claude
          ? "휴대폰의 Claude 앱이나 다른 컴퓨터의 claude.ai/code에서 이 대화를 이어 갑니다."
          : "GitHub 웹이나 GitHub 모바일 앱에서 이 대화를 이어 갑니다.",
        "여러 기기에서 같은 대화를 보고, 지시하고, 승인할 수 있습니다.",
        `대화 내용은 ${remote.via} 서버를 거칩니다. Reynr는 서버를 두지 않고 포트도 열지 않습니다.`,
        "이 컴퓨터가 켜져 있고 이 작업이 열려 있어야 합니다.",
      ]
    : [
        claude
          ? "Continue this conversation in the Claude app on your phone, or at claude.ai/code on another computer."
          : "Continue this conversation on GitHub's website or in the GitHub mobile app.",
        "Every device sees the same conversation and can send messages and approve.",
        `The conversation passes through ${remote.via}'s servers. Reynr runs no server and opens no port.`,
        "This computer must stay on with this task open.",
      ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isKo ? "다른 기기에서 이어 하기" : "Continue on another device"}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md rounded-2xl border border-hairline bg-zinc-900 text-zinc-100 shadow-2xl p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold">{isKo ? "다른 기기에서 이어 하기" : "Continue on another device"}</h2>
        <ul className="space-y-2 text-xs text-zinc-300 leading-relaxed list-disc pl-4 marker:text-zinc-600">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          {isKo
            ? `터미널에 ${remote.command}를 입력합니다. 연결 주소와 확인 질문은 터미널에 나옵니다.${claude ? " claude.ai 구독 로그인이 필요합니다." : ""}`
            : `This types ${remote.command} into the terminal, where the link and any question appear.${claude ? " It needs a claude.ai subscription login." : ""}`}
        </p>
        <div className="flex items-center justify-end gap-2">
          {busy && (
            <span className="mr-auto text-[11px] text-zinc-500">
              {isKo ? "작업이 끝난 뒤에 켤 수 있습니다." : "Available when the task is free."}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-zinc-300 hover:bg-zinc-800 transition"
          >
            {isKo ? "취소" : "Cancel"}
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={() => {
              void submitPrompt(session.id, remote.command);
              onClose();
            }}
            className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-xs font-medium text-white transition"
          >
            {isKo ? "원격 켜기" : "Turn on"}
          </button>
        </div>
      </div>
    </div>
  );
}
