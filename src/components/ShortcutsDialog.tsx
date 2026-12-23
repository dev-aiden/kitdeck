import { useEffect, useState } from "react";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import {
  chordFor,
  chordOf,
  FIXED_SHORTCUTS,
  isReserved,
  resetShortcuts,
  setShortcut,
  SHORTCUT_IDS,
  shortcutLabel,
  SHORTCUTS,
  showChord,
  usedBy,
  useShortcuts,
  type ShortcutId,
} from "../lib/shortcuts";
import { isMacOS } from "../lib/tauri";
import { useDialog } from "../lib/useDialog";
import { LineIcon } from "./Icons";

const KEY = "h-7 min-w-16 px-2 rounded-md text-xs font-mono whitespace-nowrap";

/** Every shortcut, with a button to press a new key for it. */
export function ShortcutsDialog({ lang, onClose }: { lang: UiLanguage; onClose: () => void }) {
  const overlay = useDialog(true, onClose);
  const own = useShortcuts();
  const mac = isMacOS();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const inUse = (chord: string, id: ShortcutId) => {
    const name = shortcutLabel(id, lang);
    return tr(lang, `이미 ‘${name}’에 쓰는 키입니다: ${showChord(chord)}`, `${showChord(chord)} is used for “${name}”.`);
  };

  useEffect(() => {
    if (!recording) return;
    // Before anything else sees it, so the key being chosen doesn't also run something.
    const onKey = (e: KeyboardEvent) => {
      if (["Meta", "Control", "Shift", "Alt"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return setRecording(null);
      if (e.key === "Backspace" || e.key === "Delete") {
        setShortcut(recording, "");
        return setRecording(null);
      }
      const chord = chordOf(e);
      if (!chord) {
        return setProblem(
          mac
            ? tr(lang, "⌘ 또는 ⌘⇧와 함께 눌러 주세요.", "Press it together with ⌘ or ⌘⇧.")
            : tr(lang, "Ctrl 또는 Ctrl+Shift와 함께 눌러 주세요.", "Press it together with Ctrl or Ctrl+Shift.")
        );
      }
      const key = showChord(chord);
      if (isReserved(chord)) {
        return setProblem(tr(lang, `시스템이나 터미널이 쓰는 키입니다: ${key}`, `${key} belongs to the system or the terminal.`));
      }
      const other = usedBy(chord, recording);
      if (other) return setProblem(inUse(chord, other));
      setShortcut(recording, chord);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, lang, mac]);

  const groups = [
    ["go", tr(lang, "이동", "Go to")],
    ["view", tr(lang, "보기", "View")],
    ["do", tr(lang, "실행", "Do")],
  ] as const;

  return (
    <div
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr(lang, "단축키", "Keyboard shortcuts")}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md"
      >
        <div className="px-5 pt-4 pb-2 flex items-start justify-between gap-3">
          <div>
            <h2>{tr(lang, "단축키", "Keyboard shortcuts")}</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {tr(lang, "바꾸려면 오른쪽 키를 누르세요.", "Click a key to change it.")}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={tr(lang, "닫기", "Close")} className="reynr-icon-btn">
            <LineIcon name="close" />
          </button>
        </div>
        <div className="px-5 pb-4 space-y-4 text-[13px] max-h-[calc(100vh-12rem)] overflow-y-auto">
          {groups.map(([group, title]) => (
            <section key={group}>
              <h3 className="mb-1 text-xs text-zinc-400">{title}</h3>
              {SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === group).map((id) => {
                const chord = chordFor(id, own);
                const label = shortcutLabel(id, lang);
                const on = recording === id;
                return (
                  <div key={id}>
                    <div className="min-h-9 flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-zinc-200">{label}</span>
                      {own[id] !== undefined && !on && (
                        <button
                          type="button"
                          onClick={() => {
                            const key = chordFor(id, {});
                            const other = usedBy(key, id);
                            if (!other) return setShortcut(id, null);
                            // Its old key belongs to something else now.
                            setProblem(inUse(key, other));
                            setRecording(id);
                          }}
                          aria-label={tr(lang, `${label} 기본값으로`, `Reset ${label}`)}
                          className="text-xs text-zinc-400 hover:text-zinc-100"
                        >
                          {tr(lang, "기본값", "Reset")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setProblem(null);
                          setRecording(on ? null : id);
                        }}
                        aria-label={`${label}: ${chord ? showChord(chord) : tr(lang, "없음", "none")}`}
                        className={`${KEY} border transition ${
                          on
                            ? "border-blue-500 text-zinc-100"
                            : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500"
                        }`}
                      >
                        {on ? tr(lang, "새 키 입력", "Press keys") : chord ? showChord(chord) : tr(lang, "없음", "None")}
                      </button>
                    </div>
                    {on && (
                      <p role="status" className={`pb-2 text-xs text-right ${problem ? "text-amber-300" : "text-zinc-400"}`}>
                        {problem ?? tr(lang, "Esc 취소 · Backspace 키 없애기", "Esc to cancel · Backspace for no key")}
                      </p>
                    )}
                  </div>
                );
              })}
              {FIXED_SHORTCUTS.filter((f) => f.group === group).map((f) => (
                <div key={f.mac} className="min-h-9 flex items-center gap-2">
                  <span className="flex-1 min-w-0 text-zinc-200">{f.label[lang]}</span>
                  <span className={`${KEY} inline-flex items-center justify-center text-zinc-400`}>
                    {showChord(mac ? f.mac : f.other)}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
        <div className="px-5 py-3 border-t border-hairline flex items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">
            {!mac &&
              tr(
                lang,
                "Shift 없이 Ctrl만 쓰면 터미널 프로그램은 그 키를 받지 못합니다.",
                "Programs in the terminal don't get a key you set with Ctrl alone."
              )}
          </p>
          <button
            type="button"
            disabled={Object.keys(own).length === 0}
            onClick={() => {
              setRecording(null);
              resetShortcuts();
            }}
            className="reynr-btn shrink-0"
          >
            {tr(lang, "모두 기본값으로", "Reset all")}
          </button>
        </div>
      </div>
    </div>
  );
}
