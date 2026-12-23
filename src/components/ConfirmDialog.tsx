import { useDialog } from "../lib/useDialog";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";

export interface Confirmation {
  title: string;
  body: string;
  /** What the button does, e.g. "End task". */
  action: string;
  onConfirm: () => void;
}

/** Asks before something that can't be taken back. The safe choice has the keyboard. */
export function ConfirmDialog({ lang, ask, onClose }: { lang: UiLanguage; ask: Confirmation; onClose: () => void }) {
  const overlay = useDialog(true, onClose);
  return (
    <div
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        className="reynr-dialog w-full max-w-sm p-5 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="break-words">{ask.title}</h2>
        <p id="confirm-body" className="text-xs text-zinc-400 leading-relaxed">{ask.body}</p>
        <div className="flex items-center justify-end gap-2">
          <button type="button" autoFocus onClick={onClose} className="reynr-btn">
            {tr(lang, "취소", "Cancel")}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              ask.onConfirm();
            }}
            className="reynr-btn-primary"
          >
            {ask.action}
          </button>
        </div>
      </div>
    </div>
  );
}
