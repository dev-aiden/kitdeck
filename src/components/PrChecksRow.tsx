import { LineIcon } from "./Icons";
import type { UiLanguage } from "../lib/settings";
import type { PrChecks } from "../lib/tauri";

/** Results of the checks on the pull request, and handing the failed ones to the agent. */
export function PrChecksRow({
  lang,
  checks,
  busy,
  onOpen,
  onFix,
}: {
  lang: UiLanguage;
  checks: PrChecks;
  busy: boolean;
  onOpen: (url: string) => void;
  onFix: (() => void) | null;
}) {
  const isKo = lang === "ko";
  const { passed, running, failed } = checks;
  if (passed + running + failed.length === 0) return null;
  if (failed.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-zinc-400" aria-live="polite">
        {running > 0 ? (
          <>
            <span className="animate-pulse w-1.5 h-1.5 rounded-full bg-blue-400" />
            {isKo ? `검사 ${running}개 진행 중 · ${passed}개 통과` : `${running} checks running · ${passed} passed`}
          </>
        ) : (
          <>
            <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />
            {isKo ? `검사 ${passed}개 모두 통과` : `All ${passed} checks passed`}
          </>
        )}
      </p>
    );
  }
  return (
    <div className="flex items-end gap-1.5 text-xs">
      <div className="flex-1 min-w-0">
        <ul aria-label={isKo ? "실패한 검사" : "Failed checks"} className="max-h-24 overflow-y-auto">
          {failed.map((check, i) => (
            <li key={i} className="flex items-center gap-1.5 min-w-0 leading-5 text-rose-300">
              <LineIcon name="close" />
              {/^https:\/\//.test(check.url) ? (
                <button type="button" onClick={() => onOpen(check.url)} className="truncate hover:underline" title={check.name}>
                  {check.name}
                </button>
              ) : (
                <span className="truncate" title={check.name}>{check.name}</span>
              )}
            </li>
          ))}
        </ul>
        {running > 0 && (
          <p className="leading-5 text-zinc-500">{isKo ? `${running}개 진행 중` : `${running} still running`}</p>
        )}
      </div>
      {onFix && (
        <button
          type="button"
          disabled={busy}
          onClick={onFix}
          className="reynr-btn-soft"
          title={isKo ? "실패한 검사와 로그를 에이전트에게 보냅니다" : "Send the failed checks and their logs to the agent"}
        >
          {busy ? (isKo ? "로그 가져오는 중…" : "Reading logs…") : isKo ? "고치기 맡기기" : "Ask to fix"}
        </button>
      )}
    </div>
  );
}
