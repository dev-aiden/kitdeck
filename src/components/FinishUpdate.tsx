import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";

/** Shown while the tasks still run in the version from before an update. */
export function FinishUpdate({ lang, onRenew, onLater }: { lang: UiLanguage; onRenew: () => void; onLater: () => void }) {
  return (
    <section aria-label={tr(lang, "업데이트 마치기", "Finish the update")} className="shrink-0 mx-2 mb-1.5 p-3 rounded-xl border border-zinc-800 bg-zinc-900">
      <h2 className="text-[13px] font-medium text-zinc-100">{tr(lang, "업데이트가 아직 끝나지 않았습니다", "The update is not finished")}</h2>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        {tr(
          lang,
          "열려 있는 작업이 이전 버전으로 돌고 있습니다. 다시 열면 대화는 이어집니다.",
          "Your open tasks still run on the old version. Reopen them and the conversations continue."
        )}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button type="button" onClick={onRenew} className="reynr-btn-primary reynr-btn-small">
          {tr(lang, "작업 다시 열기", "Reopen tasks")}
        </button>
        <button type="button" onClick={onLater} className="reynr-btn reynr-btn-small">
          {tr(lang, "나중에", "Later")}
        </button>
      </div>
    </section>
  );
}
