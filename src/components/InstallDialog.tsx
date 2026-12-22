import { useEffect, useState } from "react";
import { SessionKindIcon } from "./Icons";
import { CopyButton } from "./Markdown";
import { AGENT_CLIS, type CliId } from "../lib/clis";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { npmAvailable, openExternalUrl } from "../lib/tauri";

/** Installs a CLI with its own command, run in a terminal the user can watch. */
export function InstallDialog({
  lang,
  cli,
  command,
  onInstall,
  onClose,
}: {
  lang: UiLanguage;
  cli: CliId;
  command: string;
  onInstall: (name: string, command: string) => void;
  onClose: () => void;
}) {
  const { name, docs } = AGENT_CLIS.find((a) => a.id === cli)!;
  const [npm, setNpm] = useState<boolean | null>(null);
  useEffect(() => {
    void npmAvailable().then(setNpm, () => setNpm(true));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const title = tr(lang, `${name} 설치`, `Install ${name}`);
  return (
    <div className="reynr-overlay fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md p-5 space-y-4"
      >
        <h2 className="flex items-center gap-2.5">
          <SessionKindIcon command={cli} className="w-4 h-4" />
          {title}
        </h2>
        {npm === false ? (
          <p className="text-[13px] text-zinc-200 leading-relaxed">
            {tr(
              lang,
              "먼저 Node.js가 필요합니다. 설치한 뒤 이 창으로 돌아오면 이어서 설치할 수 있습니다.",
              "Node.js is needed first. Install it, then come back here to continue."
            )}
          </p>
        ) : (
          <>
            <p className="text-[13px] text-zinc-200 leading-relaxed">
              {tr(
                lang,
                "터미널을 열어 아래 명령을 실행합니다. 끝나면 바로 쓸 수 있습니다.",
                "This opens a terminal and runs the command below. You can use it as soon as it finishes."
              )}
            </p>
            <div className="pl-3.5 pr-1.5 h-10 rounded-lg bg-zinc-950 flex items-center justify-between gap-2">
              <code className="min-w-0 truncate font-mono text-[13px] text-zinc-100 select-text">{command}</code>
              <CopyButton text={command} lang={lang} />
            </div>
          </>
        )}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="reynr-btn mr-auto -ml-3" onClick={() => void openExternalUrl(docs)}>
            {tr(lang, "공식 안내", "Official guide")}
          </button>
          <button type="button" className="reynr-btn" onClick={onClose}>
            {tr(lang, "취소", "Cancel")}
          </button>
          {npm === false ? (
            <>
              <button type="button" className="reynr-btn" onClick={() => void npmAvailable().then(setNpm)}>
                {tr(lang, "다시 확인", "Check again")}
              </button>
              <button
                type="button"
                className="reynr-btn-primary"
                onClick={() => void openExternalUrl("https://nodejs.org/")}
              >
                {tr(lang, "Node.js 받기", "Get Node.js")}
              </button>
            </>
          ) : (
            <button
              type="button"
              autoFocus
              disabled={npm === null}
              className="reynr-btn-primary"
              onClick={() => onInstall(name, command)}
            >
              {tr(lang, "설치", "Install")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
