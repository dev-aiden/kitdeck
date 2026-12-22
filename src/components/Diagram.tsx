import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { LineIcon } from "./Icons";
import { CopyButton } from "./Markdown";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { useDialog } from "../lib/useDialog";

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();

/** Mermaid works out shades itself, so it is given the theme's colours and nothing else. */
function themeVariables() {
  const [surface, fill, line, ink, soft] = ["zinc-950", "zinc-800", "zinc-600", "zinc-100", "zinc-400"].map(token);
  return {
    background: surface,
    fontFamily: getComputedStyle(document.body).fontFamily,
    fontSize: "14px",
    primaryColor: fill,
    primaryTextColor: ink,
    primaryBorderColor: line,
    secondaryColor: fill,
    tertiaryColor: surface,
    lineColor: soft,
    textColor: ink,
    mainBkg: fill,
    nodeBorder: line,
    clusterBkg: surface,
    clusterBorder: line,
    titleColor: soft,
    edgeLabelBackground: surface,
    actorBkg: fill,
    actorBorder: line,
    actorTextColor: ink,
    actorLineColor: line,
    signalColor: soft,
    signalTextColor: ink,
    labelBoxBkgColor: fill,
    labelBoxBorderColor: line,
    labelTextColor: ink,
    loopTextColor: ink,
    noteBkgColor: token("blue-950"),
    noteTextColor: ink,
    noteBorderColor: line,
    activationBkgColor: line,
    activationBorderColor: line,
  };
}

let drawing: Promise<unknown> = Promise.resolve();

/** One at a time: Mermaid keeps its settings for the whole page. */
function draw(id: string, code: string): Promise<string> {
  const next = drawing.then(async () => {
    const { default: mermaid } = await import("mermaid");
    mermaid.initialize({
      startOnLoad: false,
      // Labels are cleaned and links do nothing. The app's CSP also blocks scripts and remote files.
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables: themeVariables(),
      flowchart: { curve: "basis", nodeSpacing: 36, rankSpacing: 40, padding: 12 },
      sequence: { mirrorActors: false },
    });
    return (await mermaid.render(id, code)).svg;
  });
  drawing = next.catch(() => {});
  return next;
}

/** Changes when the colours do. */
function useThemeKey(): string {
  const read = () => `${document.documentElement.dataset.theme}|${document.documentElement.style.cssText}`;
  const [key, setKey] = useState(read);
  useEffect(() => {
    const watcher = new MutationObserver(() => setKey(read()));
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    return () => watcher.disconnect();
  }, []);
  return key;
}

/** The width Mermaid drew it at. */
const naturalWidth = (svg: string) => Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+)/.exec(svg)?.[1] ?? 800);

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function BigPicture({ svg, lang, onClose }: { svg: string; lang: UiLanguage; onClose: () => void }) {
  const [zoom, setZoom] = useState(2);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(z + 1, ZOOMS.length - 1));
      else if (e.key === "-") setZoom((z) => Math.max(z - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const overlay = useDialog(true, onClose);
  const size = naturalWidth(svg);
  const button = (label: string, icon: string, step: number) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!ZOOMS[zoom + step]}
      onClick={() => setZoom(zoom + step)}
      className="reynr-icon-btn text-base disabled:opacity-40"
    >
      {icon}
    </button>
  );
  return createPortal(
    <div ref={overlay} className="reynr-overlay fixed inset-0 z-50 p-6 flex" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr(lang, "그림 크게 보기", "Large diagram")}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog flex-1 min-w-0 flex flex-col"
      >
        <header className="shrink-0 px-3 py-2 flex items-center justify-end gap-1">
          {button(tr(lang, "작게 (-)", "Smaller (-)"), "−", -1)}
          <span className="w-12 text-center text-xs text-zinc-400">{Math.round(ZOOMS[zoom] * 100)}%</span>
          {button(tr(lang, "크게 (+)", "Larger (+)"), "+", 1)}
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label={tr(lang, "닫기", "Close")}
            title={tr(lang, "닫기 (Esc)", "Close (Esc)")}
            className="reynr-icon-btn"
          >
            <LineIcon name="close" />
          </button>
        </header>
        <div className="flex-1 min-h-0 overflow-auto p-6 flex">
          <div
            className="reynr-diagram-art m-auto shrink-0"
            style={{ width: size * ZOOMS[zoom] }}
            onClickCapture={(e) => e.preventDefault()}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}

/** A ```mermaid block as a picture. The text stays when it can't be drawn. */
export default function Diagram({ code, lang, fallback }: { code: string; lang: UiLanguage; fallback: React.ReactNode }) {
  const id = `diagram-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const theme = useThemeKey();
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [asText, setAsText] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let stale = false;
    draw(id, code)
      .then((drawn) => {
        if (stale) return;
        setSvg(drawn);
        setFailed(false);
      })
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [id, code, theme]);

  if (failed) return fallback;
  return (
    <figure className="reynr-diagram">
      <figcaption>
        <button type="button" className="reynr-copy" aria-pressed={asText} onClick={() => setAsText(!asText)}>
          {asText ? tr(lang, "그림 보기", "Show diagram") : tr(lang, "원본 보기", "Show source")}
        </button>
        <CopyButton text={code} lang={lang} />
        {svg && !asText && (
          <button
            type="button"
            className="reynr-copy"
            aria-label={tr(lang, "크게 보기", "Enlarge")}
            title={tr(lang, "크게 보기", "Enlarge")}
            onClick={() => setBig(true)}
          >
            <LineIcon name="expand" />
          </button>
        )}
      </figcaption>
      {asText ? (
        <pre>
          <code>{code}</code>
        </pre>
      ) : svg ? (
        <div
          className="reynr-diagram-art"
          // A wide one scrolls sideways before its text gets too small to read.
          style={{ "--least": `${Math.round(naturalWidth(svg) * 0.7)}px` } as React.CSSProperties}
          role="img"
          aria-label={tr(lang, "그림", "Diagram")}
          onClickCapture={(e) => e.preventDefault()}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <p className="py-8 text-center text-xs text-zinc-500">{tr(lang, "그리는 중", "Drawing")}</p>
      )}
      {big && svg && <BigPicture svg={svg} lang={lang} onClose={() => setBig(false)} />}
    </figure>
  );
}
