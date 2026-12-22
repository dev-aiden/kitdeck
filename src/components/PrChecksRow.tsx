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
    <div className="space-y-1.5 text-xs">
      <ul aria-label={isKo ? "실패한 검사" : "Failed checks"}>
        {failed.map((check, i) => (
          <li key={i} className="flex items-center gap-1.5 min-w-0 text-rose-300">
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
        <p className="text-zinc-400">{isKo ? `아직 ${running}개 진행 중` : `${running} still running`}</p>
      )}
      {onFix && (
        <button type="button" disabled={busy} onClick={onFix} className="reynr-btn-primary w-full justify-center">
          {busy
            ? isKo
              ? "로그 가져오는 중…"
              : "Reading logs…"
            : isKo
              ? "실패한 검사 고치기 맡기기"
              : "Ask the agent to fix them"}
        </button>
      )}
    </div>
  );
}
