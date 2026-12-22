import { useEffect, useRef } from "react";
import { FileTypeIcon, LineIcon } from "./Icons";
import type { FileTab } from "../lib/fileTabs";
import { displayCheckpointLabel } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";

export interface FileTabStripProps {
  lang: UiLanguage;
  tabs: FileTab[];
  activeId: string | null;
  /** Name of the task behind the files. */
  terminalTitle: string | null;
  /** Status dot of the running task, so a waiting agent shows while reading files. */
  terminalDot: string | null;
  onShowTerminal: () => void;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
}

const baseName = (path: string) => path.split("/").pop() ?? path;

export function FileTabStrip({
  lang,
  tabs,
  activeId,
  terminalTitle,
  terminalDot,
  onShowTerminal,
  onActivate,
  onClose,
}: FileTabStripProps) {
  const isKo = lang === "ko";
  const activeRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeId]);

  const item = (on: boolean) =>
    `group h-7 shrink-0 rounded-lg flex items-center text-xs transition ${
      on ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
    }`;

  return (
    <div className="h-10 shrink-0 px-1.5 flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
      <button
        type="button"
        aria-pressed={activeId === null}
        onClick={onShowTerminal}
        className={`${item(activeId === null)} px-2.5 gap-1.5`}
      >
        {terminalDot && <span className={`w-1.5 h-1.5 rounded-full ${terminalDot}`} />}
        <span className="max-w-44 truncate">{terminalTitle ?? (isKo ? "터미널" : "Terminal")}</span>
      </button>
      {tabs.map((tab) => {
        const on = tab.id === activeId;
        const name = baseName(tab.path);
        const twin = tabs.some((o) => o.path !== tab.path && baseName(o.path) === name);
        const folder = tab.path.split("/").slice(-2, -1)[0];
        return (
          <div
            key={tab.id}
            ref={on ? activeRef : undefined}
            className={item(on)}
            onAuxClick={(e) => {
              if (e.button === 1) onClose(tab.id);
            }}
          >
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onActivate(tab.id)}
              className="h-full pl-2.5 pr-1 flex items-center gap-1.5"
              title={
                tab.checkpoint
                  ? `${tab.path}\n${isKo ? "체크포인트" : "Checkpoint"}: ${displayCheckpointLabel(lang, tab.checkpoint.label)}`
                  : tab.path
              }
            >
              {tab.checkpoint ? <LineIcon name="flag" className="w-3 h-3" /> : <FileTypeIcon filename={name} />}
              <span className="max-w-44 truncate">{name}</span>
              {twin && folder && <span className="text-[11px] text-zinc-500">{folder}</span>}
              {tab.pinned && <LineIcon name="pin" className="w-3 h-3 text-blue-300" />}
            </button>
            <button
              type="button"
              onClick={() => onClose(tab.id)}
              aria-label={isKo ? `${name} 탭 닫기` : `Close ${name}`}
              title={tab.blocked ? (isKo ? "저장 안 됨" : "Unsaved") : isKo ? "탭 닫기" : "Close tab"}
              className="w-5 h-5 mr-1 rounded flex items-center justify-center text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100"
            >
              {tab.blocked ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 group-hover:hidden" />
                  <LineIcon name="close" className="w-3 h-3 hidden group-hover:block" />
                </>
              ) : (
                <LineIcon name="close" className="w-3 h-3" />
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
