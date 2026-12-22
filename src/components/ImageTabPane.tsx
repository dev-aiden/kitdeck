import { useEffect, useState } from "react";
import { LineIcon } from "./Icons";
import type { FileTab } from "../lib/fileTabs";
import type { UiLanguage } from "../lib/settings";
import { getProjectFileStamp, readImageBase, readProjectImage } from "../lib/tauri";

const CHECK_INTERVAL_MS = 3000;

function Picture({ url, label }: { url: string; label: string | null }) {
  const [size, setSize] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  return (
    <figure className="flex-1 min-w-0 min-h-0 flex flex-col">
      <figcaption className="px-3.5 py-1 text-[11px] text-zinc-500 border-b border-hairline shrink-0">
        {[label, size].filter(Boolean).join(" · ") || "\u00a0"}
      </figcaption>
      <div className="flex-1 min-h-0 p-4 flex items-center justify-center">
        {broken ? (
          <LineIcon name="warning" className="w-5 h-5 text-zinc-500" />
        ) : (
          <img
            src={url}
            alt={label ?? ""}
            className="reynr-picture max-w-full max-h-full object-contain"
            onLoad={(e) => setSize(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
            onError={() => setBroken(true)}
          />
        )}
      </div>
    </figure>
  );
}

/** A picture, next to the one of the last commit when it changed. */
export function ImageTabPane({
  lang,
  tab,
  visible,
  review,
}: {
  lang: UiLanguage;
  tab: FileTab;
  visible: boolean;
  review: { checked: boolean; onReview: (on: boolean) => void } | null;
}) {
  const isKo = lang === "ko";
  const { root, path } = tab;
  const [now, setNow] = useState<string | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let seen: string | null | undefined;
    const load = async () => {
      if (document.hidden) return;
      try {
        const stamp = await getProjectFileStamp(root, path);
        const base = await readImageBase(root, path).catch(() => null);
        const next = stamp === seen ? undefined : stamp === null ? null : await readProjectImage(root, path);
        if (cancelled) return;
        seen = stamp;
        setBefore(base);
        if (next !== undefined) setNow(next);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
      if (!cancelled) setReady(true);
    };
    void load();
    const timer = setInterval(() => void load(), CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [visible, root, path]);

  const changed = before !== null && before !== now;
  return (
    <div
      className={`absolute inset-0 flex flex-col bg-zinc-950 ${visible ? "" : "invisible pointer-events-none"}`}
      inert={!visible}
    >
      <div className="h-10 shrink-0 pl-3.5 pr-2 border-b border-hairline bg-zinc-900 flex items-center justify-between gap-2 text-xs">
        <span className="font-mono text-[11px] text-zinc-400 truncate" title={path}>
          {path}
        </span>
        {review && (
          <button
            type="button"
            onClick={() => review.onReview(!review.checked)}
            className={review.checked ? "reynr-btn" : "reynr-btn-soft"}
          >
            {review.checked && <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />}
            {review.checked ? (isKo ? "확인함" : "Reviewed") : isKo ? "확인하고 다음" : "Reviewed, next"}
          </button>
        )}
      </div>
      {error ? (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">{error}</div>
      ) : (
        ready && (
          <div className="flex-1 min-h-0 flex divide-x divide-hairline">
            {changed && <Picture key={`b${before.length}`} url={before} label={isKo ? "이전 (마지막 커밋)" : "Before (last commit)"} />}
            {now ? (
              <Picture key={now} url={now} label={changed ? (isKo ? "현재" : "Now") : null} />
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">
                {isKo ? "삭제된 그림입니다." : "This picture was deleted."}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
