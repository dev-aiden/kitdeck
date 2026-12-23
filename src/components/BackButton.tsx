import { LineIcon } from "./Icons";
import type { Place } from "../lib/fileTabs";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { withShortcut } from "../lib/shortcuts";

/** Back to where a jump to this file started. Nothing when the file was opened another way. */
export function BackButton({
  lang,
  place,
  onBack,
}: {
  lang: UiLanguage;
  place: Place | null;
  onBack: () => void;
}) {
  if (!place) return null;
  const where = `${place.path}:${place.line}`;
  const title = withShortcut(tr(lang, `${where}(으)로 돌아가기`, `Back to ${where}`), "back");
  return (
    <button type="button" className="reynr-icon-btn shrink-0 -ml-1.5" onClick={onBack} title={title} aria-label={title}>
      <LineIcon name="arrowLeft" />
    </button>
  );
}
