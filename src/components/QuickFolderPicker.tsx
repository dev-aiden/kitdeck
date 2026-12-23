import { useEffect, useRef, useState } from "react";
import { ChevronIcon, LineIcon } from "./Icons";
import { folderNameFromPath } from "../lib/projects";
import type { UiLanguage } from "../lib/settings";

/** Says where a quick question starts, and looks like something that can be changed. */
export function QuickFolderPicker({
  lang,
  folder,
  onChoose,
  onReset,
}: {
  lang: UiLanguage;
  /** null is the home folder. */
  folder: string | null;
  onChoose: () => void;
  onReset: () => void;
}) {
  const isKo = lang === "ko";
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const home = isKo ? "홈 폴더" : "Home folder";
  const name = folder ? folderNameFromPath(folder) : home;
  const pick = (action?: () => void) => {
    setOpen(false);
    triggerRef.current?.focus();
    action?.();
  };
  const row = "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs text-zinc-200 hover:bg-zinc-800 transition";
  const check = <LineIcon name="check" className="w-3.5 h-3.5 text-blue-300" />;

  return (
    <div
      ref={rootRef}
      className="relative mb-1"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        pick();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-label={isKo ? `시작할 폴더: ${name}` : `Start in: ${name}`}
        title={folder ?? home}
        onClick={() => setOpen(!open)}
        className="w-full h-8 flex items-center gap-2 px-2.5 rounded-lg border border-hairline text-xs text-zinc-300 hover:bg-raised hover:text-zinc-100 transition"
      >
        <LineIcon name="folder" className="w-3.5 h-3.5 text-zinc-500" />
        <span className="flex-1 min-w-0 truncate text-left">{name}</span>
        <span className="rotate-90 text-zinc-500">
          <ChevronIcon className="w-2.5 h-2.5" />
        </span>
      </button>
      {open && (
        <div className="reynr-popover absolute z-20 top-full inset-x-0 mt-1 p-1">
          <button type="button" className={row} onClick={() => pick(onReset)}>
            <span className="flex-1 min-w-0 truncate">{home}</span>
            {!folder && check}
          </button>
          {folder && (
            <button type="button" className={row} title={folder} onClick={() => pick()}>
              <span className="flex-1 min-w-0">
                <span className="block truncate">{name}</span>
                <span className="block truncate text-[11px] text-zinc-500">{folder}</span>
              </span>
              {check}
            </button>
          )}
          <button type="button" className={row} onClick={() => pick(onChoose)}>
            {isKo ? "다른 폴더 고르기…" : "Choose another folder…"}
          </button>
        </div>
      )}
    </div>
  );
}
