import { goToNextChunk, goToPreviousChunk, MergeView } from "@codemirror/merge";
import { openSearchPanel } from "@codemirror/search";
import { Compartment } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import { BackButton } from "./BackButton";
import { LineIcon } from "./Icons";
import { editorExtensions, loadLanguage } from "../lib/editor";
import { toEditorText, type CheckpointCompare, type FileTab, type Place } from "../lib/fileTabs";
import { displayCheckpointLabel } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import type { NameAt } from "../lib/symbols";
import { getCheckpointFile, getProjectFileStamp, readProjectFile } from "../lib/tauri";

const CHECK_INTERVAL_MS = 3000;

interface Sides {
  before: string | null;
  after: string | null;
}

async function loadSides(root: string, path: string, { refName, since }: CheckpointCompare) {
  const file = await getCheckpointFile(root, refName, path);
  if (file.unsupported) return null;
  if (!since) return { before: file.before, after: file.content };
  if ((await getProjectFileStamp(root, path)) === null) return { before: file.content, after: null };
  const now = await readProjectFile(root, path);
  return now.truncated ? null : { before: file.content, after: now.content };
}

/** A file of a checkpoint, side by side with the commit before it or with the file now. Read-only. */
export default function CheckpointFilePane({
  lang,
  tab,
  checkpoint,
  visible,
  onName,
  backTo,
  onBack,
}: {
  lang: UiLanguage;
  tab: FileTab;
  checkpoint: CheckpointCompare;
  visible: boolean;
  onName: (at: NameAt, from: Place) => void;
  backTo: Place | null;
  onBack: () => void;
}) {
  const { root, path } = tab;
  const isKo = lang === "ko";
  const [sides, setSides] = useState<Sides | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const nameRef = useRef((_: NameAt) => {});
  nameRef.current = (at) => onName(at, { path, view: "diff", line: at.line, checkpoint });

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const load = () =>
      loadSides(root, path, checkpoint)
        .then((next) => {
          if (cancelled) return;
          if (!next) {
            setError(isKo ? "글자 파일이 아니거나 2MB가 넘어 비교할 수 없습니다." : "Binary or over 2 MB, so it can't be compared.");
            return;
          }
          setError(null);
          setSides((prev) =>
            prev?.before === next.before && prev.after === next.after ? prev : next
          );
        })
        // A deleted checkpoint keeps showing what was already loaded.
        .catch((err) => !cancelled && setSides((prev) => (prev ? prev : (setError(String(err)), null))));
    void load();
    if (!checkpoint.since) return () => void (cancelled = true);
    const timer = window.setInterval(() => !document.hidden && void load(), CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [visible, root, path, checkpoint, isKo]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !sides) return;
    const language = new Compartment();
    const side = (raw: string | null) => ({
      doc: toEditorText(raw ?? "").text,
      extensions: [
        editorExtensions({ lang, eol: "lf", readOnly: true, onSave: () => {}, onLineClick: () => {}, onName: (at) => nameRef.current(at) }),
        language.of([]),
        EditorView.lineWrapping,
      ],
    });
    const merge = new MergeView({
      a: side(sides.before),
      b: side(sides.after),
      parent: host,
      gutter: true,
      collapseUnchanged: { margin: 3, minSize: 6 },
      diffConfig: { scanLimit: 1000, timeout: 400 },
    });
    viewRef.current = merge.b;
    let alive = true;
    loadLanguage(path, language, () => (alive ? [merge.a, merge.b] : []));
    return () => {
      alive = false;
      merge.destroy();
      viewRef.current = null;
    };
  }, [sides, lang, path]);

  useEffect(() => {
    if (!visible || !sides) return;
    viewRef.current?.requestMeasure();
    viewRef.current?.focus();
  }, [visible, sides, tab.usedAt]);

  const missing = isKo ? " · 파일 없음" : " · no file";
  const [left, right] = checkpoint.since
    ? isKo
      ? [checkpoint.turn ? "이 작업이 끝났을 때" : "체크포인트", "지금"]
      : [checkpoint.turn ? "When this task ended" : "Checkpoint", "Now"]
    : checkpoint.turn
      ? isKo
        ? ["작업 전", "작업 후"]
        : ["Before the task", "After the task"]
    : isKo
      ? ["그때의 마지막 커밋", "체크포인트"]
      : ["Last commit at that time", "Checkpoint"];

  return (
    <div
      className={`absolute inset-0 flex flex-col bg-zinc-950 ${visible ? "" : "invisible pointer-events-none"}`}
      inert={!visible}
    >
      <div className="h-10 shrink-0 pl-3.5 pr-2 bg-zinc-900 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex items-center gap-1">
          <BackButton lang={lang} place={visible ? backTo : null} onBack={onBack} />
          <span className="min-w-0 truncate" title={`${path}\n${displayCheckpointLabel(lang, checkpoint.label)}`}>
            <span className="font-mono text-[11px] text-zinc-400">{path}</span>
            <span className="ml-2 text-[11px] text-zinc-500">{displayCheckpointLabel(lang, checkpoint.label)}</span>
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="reynr-icon-btn"
            onClick={() => viewRef.current && goToPreviousChunk(viewRef.current)}
            title={isKo ? "이전 변경" : "Previous change"}
          >
            <LineIcon name="arrowUp" />
          </button>
          <button
            type="button"
            className="reynr-icon-btn"
            onClick={() => viewRef.current && goToNextChunk(viewRef.current)}
            title={isKo ? "다음 변경" : "Next change"}
          >
            <LineIcon name="arrowDown" />
          </button>
          <button
            type="button"
            className="reynr-icon-btn"
            onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
            title={isKo ? "파일에서 찾기 (⌘/Ctrl+F)" : "Find in file (⌘/Ctrl+F)"}
          >
            <LineIcon name="search" />
          </button>
        </div>
      </div>
      {error ? (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">{error}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 border-b border-hairline text-[11px] text-zinc-500 shrink-0">
            <span className="px-3.5 py-1">
              {left}
              {sides && sides.before === null && missing}
            </span>
            <span className="px-3.5 py-1 border-l border-hairline">
              {right}
              {sides && sides.after === null && missing}
            </span>
          </div>
          <div ref={hostRef} className="reynr-editor flex-1 min-h-0" />
        </>
      )}
    </div>
  );
}
