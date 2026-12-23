import { historyField } from "@codemirror/commands";
import { goToNextChunk, goToPreviousChunk, MergeView } from "@codemirror/merge";
import { openSearchPanel } from "@codemirror/search";
import { Compartment, EditorSelection, Text, Transaction, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackButton } from "./BackButton";
import { LineIcon } from "./Icons";
import { Markdown, type DocumentFiles } from "./Markdown";
import { editorExtensions, loadLanguage } from "../lib/editor";
import {
  clearDraft,
  fromEditorText,
  loadDraft,
  minimalChange,
  saveDraft,
  toEditorText,
  type FileTab,
  type LineEnding,
  type Place,
} from "../lib/fileTabs";
import { hasPreview, isSvg, linkedPath, svgUrl } from "../lib/preview";
import { formatReviewNotesPrompt, type ReviewNote } from "../lib/review";
import type { UiLanguage } from "../lib/settings";
import type { NameAt } from "../lib/symbols";
import {
  FILE_CHANGED_ON_DISK,
  getGitFileBase,
  getProjectFileStamp,
  readProjectFile,
  readProjectImage,
  revertGitFile,
  writeProjectFile,
} from "../lib/tauri";
import { useReviewNotes } from "../lib/useReviewNotes";

const CHECK_INTERVAL_MS = 3000;
const AUTOSAVE_MS = 800;

export interface FileTabPaneProps {
  lang: UiLanguage;
  tab: FileTab;
  visible: boolean;
  confirmClose: boolean;
  hasActiveSession: boolean;
  /** Null when the file has no changes to review. */
  review: { checked: boolean; onReview: (on: boolean) => void } | null;
  onPatch: (id: string, change: Partial<FileTab>) => void;
  onCancelClose: () => void;
  /** Close without asking again. */
  onClose: (id: string) => void;
  /** The file was written or reverted. */
  onFileChanged: () => void;
  onNotice: (title: string, body: string) => void;
  onSendToAgent: (prompt: string) => void;
  /** Follow a link in a document to another file. */
  onOpenFile: (path: string) => void;
  onName: (at: NameAt, from: Place) => void;
  /** Where a jump to this file started, if there was one. */
  backTo: Place | null;
  onBack: () => void;
}

interface DiskFile {
  raw: string;
  text: string;
  eol: LineEnding;
  truncated: boolean;
}

interface Base {
  isRepo: boolean;
  /** null when the last commit does not have the file. */
  text: string | null;
  unsupported: boolean;
}

const NO_BASE: Base = { isRepo: false, text: null, unsupported: false };
const toDoc = (text: string) => Text.of(text.split("\n"));

async function readDisk(root: string, path: string): Promise<DiskFile> {
  const file = await readProjectFile(root, path);
  return { raw: file.content, truncated: file.truncated, ...toEditorText(file.content) };
}

async function readBase(root: string, path: string): Promise<Base> {
  const base = await getGitFileBase(root, path);
  return {
    isRepo: base.is_repo,
    text: base.content === null ? null : toEditorText(base.content).text,
    unsupported: base.unsupported,
  };
}

/** One open file: a plain editor, or the last commit and the current text side by side. */
export default function FileTabPane({
  lang,
  tab,
  visible,
  confirmClose,
  hasActiveSession,
  review,
  onPatch,
  onCancelClose,
  onClose,
  onFileChanged,
  onNotice,
  onSendToAgent,
  onOpenFile,
  onName,
  backTo,
  onBack,
}: FileTabPaneProps) {
  const { id, root, path } = tab;
  const isKo = lang === "ko";
  const [, updateNotes] = useReviewNotes(root);

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [disk, setDisk] = useState<DiskFile | null>(null);
  const [base, setBase] = useState<Base>(NO_BASE);
  /** What is on disk now, when that differs from both the loaded and the edited text. */
  const [conflict, setConflict] = useState<{ disk: DiskFile | null } | null>(null);
  const [edited, setEdited] = useState(false);
  const [closeFailed, setCloseFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [differs, setDiffers] = useState(false);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const [comment, setComment] = useState<{ line: number; text: string; old: boolean } | null>(null);
  const [commentText, setCommentText] = useState("");

  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const mergeRef = useRef<MergeView | null>(null);
  const docRef = useRef<Text>(Text.empty);
  const diskDocRef = useRef<Text>(Text.empty);
  const diskRef = useRef<DiskFile | null>(null);
  const baseRef = useRef<Base>(NO_BASE);
  const stampRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  const conflictRef = useRef(false);
  const draftTimerRef = useRef<number | undefined>(undefined);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const keptRef = useRef<{ history: unknown; selection: EditorSelection } | null>(null);

  conflictRef.current = conflict !== null;
  const readOnly = !disk || disk.truncated || disk.raw.includes("\uFFFD");
  const canCompare = base.isRepo && !base.unsupported && !disk?.truncated;
  const view = canCompare && (tab.view === "diff" || !disk) ? "diff" : "edit";

  const preview = tab.view === "preview" && Boolean(disk) && !disk?.truncated && hasPreview(path);

  const latest = useRef({ save: async () => false, name: (_: NameAt) => {} });

  const syncState = useCallback(() => {
    const doc = docRef.current;
    const dirty = !doc.eq(diskDocRef.current);
    const { isRepo, text } = baseRef.current;
    setDiffers(isRepo && (text === null || !diskRef.current || !doc.eq(toDoc(text))));
    if (dirty !== dirtyRef.current) {
      dirtyRef.current = dirty;
      if (dirty) setEdited(true);
      onPatch(id, { dirty });
    }
    window.clearTimeout(draftTimerRef.current);
    window.clearTimeout(saveTimerRef.current);
    if (!dirty) {
      clearDraft(id);
      return;
    }
    draftTimerRef.current = window.setTimeout(() => {
      saveDraft({ root, path, base: diskRef.current?.raw ?? "", text: docRef.current.toString() });
    }, 400);
    saveTimerRef.current = window.setTimeout(() => void latest.current.save(), AUTOSAVE_MS);
  }, [id, root, path, onPatch]);

  const applyDisk = useCallback(
    (next: DiskFile | null) => {
      const text = next?.text ?? "";
      diskRef.current = next;
      diskDocRef.current = toDoc(text);
      const editor = viewRef.current;
      if (editor) {
        // Not undoable: undo should only ever step through the user's own edits.
        editor.dispatch({
          changes: minimalChange(editor.state.doc.toString(), text),
          annotations: Transaction.addToHistory.of(false),
        });
      }
      docRef.current = editor?.state.doc ?? diskDocRef.current;
      setDisk(next);
      setConflict(null);
      syncState();
    },
    [syncState]
  );

  const applyBase = useCallback(
    (next: Base) => {
      const prev = baseRef.current;
      if (
        prev.isRepo === next.isRepo &&
        prev.text === next.text &&
        prev.unsupported === next.unsupported
      ) {
        return;
      }
      baseRef.current = next;
      const old = mergeRef.current?.a;
      old?.dispatch({ changes: minimalChange(old.state.doc.toString(), next.text ?? "") });
      setBase(next);
      syncState();
    },
    [syncState]
  );

  // First load, once the tab is actually looked at.
  useEffect(() => {
    if (!visible || ready || loadError) return;
    let cancelled = false;
    void (async () => {
      try {
        const [stamp, nextBase] = await Promise.all([
          getProjectFileStamp(root, path),
          readBase(root, path).catch(() => NO_BASE),
        ]);
        const onDisk = stamp === null ? null : await readDisk(root, path);
        if (cancelled) return;
        if (!onDisk && nextBase.text === null) {
          throw new Error(isKo ? "파일을 찾을 수 없습니다." : "File not found.");
        }
        stampRef.current = stamp;
        baseRef.current = nextBase;
        setBase(nextBase);
        const draft = loadDraft(id);
        const start =
          draft && onDisk && draft.base !== onDisk.raw
            ? { raw: draft.base, truncated: false, ...toEditorText(draft.base) }
            : onDisk;
        applyDisk(start);
        if (draft && onDisk) {
          docRef.current = toDoc(draft.text);
          if (start !== onDisk) setConflict({ disk: onDisk });
        }
        syncState();
        setReady(true);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, ready, loadError, id, root, path, isKo, applyDisk, syncState]);

  // Follow edits made elsewhere (usually by an agent) while the file is on screen.
  useEffect(() => {
    if (!visible || !ready) return;
    let cancelled = false;
    let running = false;
    const check = async () => {
      if (running || busyRef.current || document.hidden) return;
      running = true;
      try {
        const loaded = diskRef.current;
        const stamp = await getProjectFileStamp(root, path);
        if (stamp !== stampRef.current) {
          const next = stamp === null ? null : await readDisk(root, path);
          if (cancelled || busyRef.current || diskRef.current !== loaded) return;
          stampRef.current = stamp;
          if (next?.raw !== loaded?.raw) {
            if (!dirtyRef.current || next?.text === docRef.current.toString()) applyDisk(next);
            else setConflict({ disk: next });
          } else {
            setConflict(null);
          }
        }
        const nextBase = await readBase(root, path);
        if (!cancelled) applyBase(nextBase);
      } catch {
        // Try again on the next tick.
      } finally {
        running = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [visible, ready, root, path, applyDisk, applyBase]);

  const save = async (): Promise<boolean> => {
    while (busyRef.current) await new Promise((r) => setTimeout(r, 30));
    if (!dirtyRef.current) return true;
    const loaded = diskRef.current;
    if (!loaded || readOnly || conflictRef.current) return false;
    busyRef.current = true;
    setError(null);
    const doc = docRef.current;
    const text = doc.toString();
    const raw = fromEditorText(text, loaded.eol);
    try {
      await writeProjectFile(root, path, raw, loaded.raw);
      const next = { ...loaded, raw, text };
      diskRef.current = next;
      diskDocRef.current = doc;
      setDisk(next);
      syncState();
      onFileChanged();
      return !dirtyRef.current;
    } catch (err) {
      if (String(err).includes(FILE_CHANGED_ON_DISK)) {
        await readDisk(root, path)
          .then((now) => {
            conflictRef.current = true;
            setConflict({ disk: now });
          })
          .catch((e) => setError(String(e)));
      } else {
        setError(String(err));
      }
      return false;
    } finally {
      busyRef.current = false;
    }
  };

  const revert = async () => {
    setConfirmRevert(false);
    window.clearTimeout(saveTimerRef.current);
    while (busyRef.current) await new Promise((r) => setTimeout(r, 30));
    busyRef.current = true;
    setError(null);
    try {
      await revertGitFile(root, path);
      const stamp = await getProjectFileStamp(root, path);
      if (stamp === null) {
        onClose(id);
      } else {
        stampRef.current = stamp;
        applyDisk(await readDisk(root, path));
      }
      onNotice(
        isKo ? "마지막 커밋 상태로 되돌림" : "Reverted to the last commit",
        isKo
          ? `${path} · 직전 상태는 체크포인트에 백업했습니다.`
          : `${path} · The previous state was saved as a checkpoint.`
      );
      onFileChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      busyRef.current = false;
    }
  };

  latest.current = { save, name: (at) => onName(at, { path, view, line: at.line }) };

  const flush = () => {
    if (ready && dirtyRef.current) void save();
  };

  // Write right away when the tab is left, and before it closes.
  useEffect(() => {
    if (!visible && ready && dirtyRef.current) void latest.current.save();
  }, [visible, ready]);
  useEffect(() => {
    if (!confirmClose) setCloseFailed(false);
    else if (loadError) setCloseFailed(true);
    else if (ready) {
      void latest.current.save().then((ok) => (ok ? onClose(id) : setCloseFailed(true)));
    }
  }, [confirmClose, ready, loadError, id, onClose]);

  const blocked = tab.dirty && (conflict !== null || error !== null);
  useEffect(() => onPatch(id, { blocked }), [id, blocked, onPatch]);

  // Build the editor. Undo history and cursor carry over between editing and comparing.
  const eol = disk?.eol ?? "lf";
  useEffect(() => {
    const host = hostRef.current;
    if (!ready || !host) return;
    const language = new Compartment();
    const pickLine = (old: boolean) => (v: EditorView, line: number) => {
      setComment({ line, text: v.state.doc.line(line).text, old });
    };
    const options = { lang, eol, onSave: () => void latest.current.save(), onName: (at: NameAt) => latest.current.name(at) };
    const kept = keptRef.current;
    const current: Extension = [
      editorExtensions({ ...options, readOnly, onLineClick: pickLine(false) }),
      language.of([]),
      kept?.history ? historyField.init(() => kept.history) : [],
      EditorView.updateListener.of((u) => {
        if (!u.docChanged) return;
        docRef.current = u.state.doc;
        if (u.transactions.every((t) => t.annotation(Transaction.addToHistory) === false)) return;
        syncState();
        // Reverting one block is a decision, not typing: write it without waiting.
        if (u.transactions.some((t) => t.isUserEvent("revert"))) {
          void latest.current.save();
        }
      }),
    ];
    const main = {
      doc: docRef.current,
      selection: kept && kept.selection.main.to <= docRef.current.length ? kept.selection : undefined,
      extensions: current,
    };

    let editor: EditorView;
    let merge: MergeView | null = null;
    if (view === "diff") {
      merge = new MergeView({
        a: {
          doc: toDoc(baseRef.current.text ?? ""),
          extensions: [
            editorExtensions({ ...options, readOnly: true, onLineClick: pickLine(true) }),
            language.of([]),
            EditorView.lineWrapping,
          ],
        },
        b: { ...main, extensions: [current, EditorView.lineWrapping] },
        parent: host,
        gutter: true,
        collapseUnchanged: { margin: 3, minSize: 6 },
        diffConfig: { scanLimit: 1000, timeout: 400 },
        revertControls: readOnly ? undefined : "a-to-b",
        renderRevertControl: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = "»";
          button.title = isKo ? "이 부분만 이전 내용으로 되돌리기" : "Revert this block";
          button.setAttribute("aria-label", button.title);
          return button;
        },
      });
      editor = merge.b;
    } else {
      editor = new EditorView({ ...main, parent: host });
    }
    viewRef.current = editor;
    mergeRef.current = merge;
    let alive = true;
    loadLanguage(path, language, () => (alive ? [editor, ...(merge ? [merge.a] : [])] : []));
    if (kept && kept.selection.main.head > 0) {
      editor.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main.head, { y: "center" }) });
    }
    return () => {
      alive = false;
      keptRef.current = {
        history: editor.state.field(historyField, false),
        selection: editor.state.selection,
      };
      (merge ?? editor).destroy();
      viewRef.current = null;
      mergeRef.current = null;
    };
  }, [ready, view, readOnly, eol, lang, isKo, path, syncState]);

  const jump = tab.jump;
  useEffect(() => {
    const editor = viewRef.current;
    if (!visible || !ready || !editor) return;
    if (jump) {
      const line = editor.state.doc.line(Math.min(jump.line, editor.state.doc.lines));
      editor.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
    }
  }, [visible, ready, view, jump]);

  // Clicking the tab or the file again also brings the keyboard back.
  useEffect(() => {
    if (!visible || !ready || preview) return;
    viewRef.current?.requestMeasure();
    viewRef.current?.focus();
    const onWindowFocus = () => {
      if (!document.activeElement || document.activeElement === document.body) viewRef.current?.focus();
    };
    window.addEventListener("focus", onWindowFocus);
    return () => window.removeEventListener("focus", onWindowFocus);
  }, [visible, ready, view, preview, tab.usedAt]);

  useEffect(
    () => () => {
      window.clearTimeout(draftTimerRef.current);
      window.clearTimeout(saveTimerRef.current);
    },
    []
  );

  const openFileRef = useRef(onOpenFile);
  openFileRef.current = onOpenFile;
  const files = useMemo<DocumentFiles>(
    () => ({
      loadImage: async (href) => {
        const target = linkedPath(path, href);
        if (!target) throw new Error("Not a file of the project");
        return readProjectImage(root, target);
      },
      open: (href) => {
        const target = linkedPath(path, href);
        return target ? () => openFileRef.current(target) : null;
      },
    }),
    [root, path]
  );

  const closeComment = () => {
    setComment(null);
    setCommentText("");
  };
  const draftNote = (): ReviewNote | null => {
    const body = commentText.trim();
    if (!body || !comment) return null;
    return {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      filePath: path,
      line: comment.line,
      lineText: comment.old ? `- ${comment.text}` : comment.text,
      comment: body,
    };
  };

  const isNew = base.isRepo && base.text === null && !base.unsupported;
  const notice = !disk
    ? isKo
      ? "삭제된 파일입니다. 되돌리면 다시 생깁니다."
      : "This file was deleted. Reverting brings it back."
    : disk.truncated
      ? isKo
        ? "2MB가 넘는 파일이라 앞부분만 보여 줍니다. 편집할 수 없습니다."
        : "Files over 2 MB show only the beginning and can't be edited."
      : readOnly
        ? isKo
          ? "UTF-8이 아닌 파일이라 편집할 수 없습니다."
          : "Only UTF-8 files can be edited."
        : null;

  const barButton = "px-2 py-0.5 rounded text-[11px] shrink-0 transition";
  const plainButton = `${barButton} bg-zinc-800 hover:bg-zinc-700 text-zinc-200`;
  const mainButton = "reynr-btn-primary reynr-btn-small";

  return (
    <div
      className={`absolute inset-0 flex flex-col bg-zinc-950 ${visible ? "" : "invisible pointer-events-none"}`}
      inert={!visible}
    >
      <div className="@container shrink-0 bg-zinc-900 text-xs">
      <div className="min-h-10 py-1 pl-3.5 pr-2 flex flex-wrap items-center gap-x-2">
        <div className="min-w-28 flex-1 flex items-center gap-1">
          <BackButton lang={lang} place={visible ? backTo : null} onBack={onBack} />
          <span className="font-mono text-[11px] text-zinc-400 truncate" title={path}>
            {path}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {edited && !blocked && (
            <span className="text-[11px] text-zinc-500 px-1" aria-live="polite">
              {tab.dirty ? (isKo ? "저장 중…" : "Saving…") : isKo ? "저장됨" : "Saved"}
            </span>
          )}
          {view === "diff" && (
            <>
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
            </>
          )}
          {!preview && (
          <button
            type="button"
            className="reynr-icon-btn"
            onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
            title={isKo ? "파일에서 찾기 (⌘/Ctrl+F)" : "Find in file (⌘/Ctrl+F)"}
          >
            <LineIcon name="search" />
          </button>
          )}
          <button
            type="button"
            className="reynr-icon-btn"
            data-on={tab.pinned}
            aria-pressed={tab.pinned}
            onClick={() => onPatch(id, { pinned: !tab.pinned })}
            title={
              isKo ? "탭 고정 (자동으로 닫히지 않음)" : "Pin tab (never closed automatically)"
            }
          >
            <LineIcon name="pin" />
          </button>
          {!preview && (
          <button
            type="button"
            className="reynr-icon-btn"
            onClick={() => {
              const editor = viewRef.current;
              if (!editor) return;
              const line = editor.state.doc.lineAt(editor.state.selection.main.head);
              setComment({ line: line.number, text: line.text, old: false });
            }}
            title={
              isKo
                ? "커서가 있는 줄에 의견 달기 (줄 번호를 눌러도 됩니다)"
                : "Comment on the current line (or click a line number)"
            }
          >
            <LineIcon name="chat" />
          </button>
          )}
          {view === "diff" && review && (
            <button
              type="button"
              disabled={tab.dirty || blocked}
              onClick={() => review.onReview(!review.checked)}
              className={review.checked ? "reynr-btn" : "reynr-btn-soft"}
              title={
                review.checked
                  ? isKo
                    ? "확인함 표시 지우기"
                    : "Take the reviewed mark off"
                  : isKo
                    ? "확인함으로 표시하고 다음 파일로"
                    : "Mark reviewed and open the next file"
              }
            >
              {review.checked && <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />}
              {review.checked ? (isKo ? "확인함" : "Reviewed") : isKo ? "확인하고 다음" : "Reviewed, next"}
            </button>
          )}
          {differs && (
            <button
              type="button"
              className="reynr-icon-btn"
              onClick={() => setConfirmRevert(true)}
              title={isKo ? "이 파일을 마지막 커밋 상태로 되돌리기" : "Revert this file to the last commit"}
            >
              <LineIcon name="restore" />
              <span className="hidden @lg:inline">{isKo ? "되돌리기" : "Revert"}</span>
            </button>
          )}
          {disk && !disk.truncated && hasPreview(path) && (
            <button
              type="button"
              className="reynr-icon-btn"
              data-on={preview}
              aria-pressed={preview}
              onClick={() => onPatch(id, { view: preview ? "edit" : "preview", jump: null })}
              title={isKo ? "글자 대신 완성된 모습으로 보기" : "Show the finished document instead of its source"}
            >
              <LineIcon name="eye" />
              <span className="hidden @lg:inline">{isKo ? "미리보기" : "Preview"}</span>
            </button>
          )}
          {canCompare && disk && (
            <button
              type="button"
              className="reynr-icon-btn"
              data-on={view === "diff"}
              aria-pressed={view === "diff"}
              onClick={() => onPatch(id, { view: view === "diff" ? "edit" : "diff", jump: null })}
              title={isKo ? "마지막 커밋과 나란히 비교 (비교하면서도 고칠 수 있습니다)" : "Compare with the last commit side by side (still editable)"}
            >
              <LineIcon name="split" />
              <span className="hidden @lg:inline">{isKo ? "비교" : "Compare"}</span>
            </button>
          )}
        </div>
      </div>
      </div>

      {error && (
        <div role="alert" className="px-3.5 py-1.5 bg-rose-950/50 text-xs text-rose-300 shrink-0">
          {error}
        </div>
      )}
      {conflict && (
        <div role="alert" className="px-3.5 py-1.5 bg-amber-950/50 text-xs text-amber-200 flex items-center gap-1.5 shrink-0">
          <span className="flex-1">
            {conflict.disk
              ? isKo
                ? "편집하는 동안 에이전트나 다른 프로그램이 이 파일을 바꿨습니다."
                : "An agent or another program changed this file while you were editing."
              : isKo
                ? "편집하는 동안 이 파일이 삭제되었습니다."
                : "This file was deleted while you were editing."}
          </span>
          <button type="button" className={plainButton} onClick={() => applyDisk(conflict.disk)}>
            {isKo ? "내 수정 버리고 불러오기" : "Discard mine and reload"}
          </button>
          {conflict.disk && (
            <button
              type="button"
              className={plainButton}
              onClick={() => {
                diskRef.current = conflict.disk;
                diskDocRef.current = toDoc(conflict.disk!.text);
                conflictRef.current = false;
                setConflict(null);
                setDisk(conflict.disk);
                syncState();
                void save();
              }}
            >
              {isKo ? "내 내용으로 덮어쓰기" : "Overwrite with mine"}
            </button>
          )}
        </div>
      )}
      {confirmRevert && (
        <div role="alert" className="px-3.5 py-1.5 bg-amber-950/50 text-xs text-amber-200 flex items-center gap-1.5 shrink-0">
          <span className="flex-1">
            {isNew
              ? isKo
                ? "마지막 커밋에 없는 새 파일이라 삭제됩니다. 지금 상태는 체크포인트에 백업합니다."
                : "The last commit doesn't have this file, so it will be deleted. A checkpoint is saved first."
              : isKo
                ? `마지막 커밋 상태로 되돌립니다. ${tab.dirty ? "저장하지 않은 수정은 사라지고, 저장된 상태만" : "지금 상태는"} 체크포인트에 백업합니다.`
                : `Revert to the last commit? ${tab.dirty ? "Unsaved edits are lost; the saved state" : "The current state"} is backed up as a checkpoint.`}
          </span>
          <button type="button" className={plainButton} onClick={() => setConfirmRevert(false)}>
            {isKo ? "취소" : "Cancel"}
          </button>
          <button type="button" className={mainButton} onClick={() => void revert()}>
            {isNew ? (isKo ? "삭제" : "Delete") : isKo ? "되돌리기" : "Revert"}
          </button>
        </div>
      )}
      {confirmClose && closeFailed && (
        <div role="alert" className="px-3.5 py-1.5 bg-amber-950/50 text-xs text-amber-200 flex items-center gap-1.5 shrink-0">
          <span className="flex-1">
            {isKo ? "저장하지 못한 수정이 있습니다." : "Some changes could not be saved."}
          </span>
          <button type="button" className={plainButton} onClick={onCancelClose}>
            {isKo ? "계속 편집" : "Keep editing"}
          </button>
          <button type="button" className={plainButton} onClick={() => onClose(id)}>
            {isKo ? "버리고 닫기" : "Discard"}
          </button>
        </div>
      )}
      {ready && notice && (
        <div className="px-3.5 py-1.5 border-b border-hairline text-xs text-zinc-400 shrink-0">{notice}</div>
      )}

      {view === "diff" && ready && (
        <div className="grid grid-cols-2 border-b border-hairline text-[11px] text-zinc-500 shrink-0">
          <span className="px-3.5 py-1">
            {isNew
              ? isKo
                ? "이전 (없음, 새 파일)"
                : "Before (none, new file)"
              : isKo
                ? "이전 (마지막 커밋)"
                : "Before (last commit)"}
          </span>
          <span className="px-3.5 py-1 border-l border-hairline">
            {isKo ? "현재" : "Now"}
            {!differs && (isKo ? " · 바뀐 내용 없음" : " · No changes")}
          </span>
        </div>
      )}

      {loadError ? (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">{loadError}</div>
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={hostRef} onBlur={flush} inert={preview} className="reynr-editor flex-1 min-h-0" />
          {ready && preview && (
            <div className="absolute inset-0 overflow-auto bg-zinc-950" tabIndex={0}>
              {isSvg(path) ? (
                <div className="min-h-full p-6 flex items-center justify-center">
                  <img src={svgUrl(docRef.current.toString())} alt={path} className="reynr-picture max-w-full" />
                </div>
              ) : (
                <div className="max-w-3xl mx-auto px-6 py-6">
                  <Markdown text={docRef.current.toString()} lang={lang} files={files} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {comment && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const note = draftNote();
            if (!note) return;
            updateNotes((prev) => [...prev, note]);
            closeComment();
          }}
          className="shrink-0 p-2.5 border-t border-hairline bg-zinc-900 flex items-center gap-1.5 text-xs"
        >
          <span className="font-mono text-[11px] text-blue-300 shrink-0" title={comment.text}>
            {comment.old ? (isKo ? "이전 " : "old ") : ""}
            {isKo ? `${comment.line}번째 줄` : `line ${comment.line}`}
          </span>
          <input
            key={`${comment.old}-${comment.line}`}
            type="text"
            autoFocus
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) closeComment();
            }}
            placeholder={isKo ? "고칠 내용 (Enter로 모으기)" : "What should change? (Enter to add)"}
            className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            disabled={!commentText.trim() || !hasActiveSession}
            onClick={() => {
              const note = draftNote();
              if (!note) return;
              onSendToAgent(formatReviewNotesPrompt([note]));
              closeComment();
            }}
            className={`${plainButton} py-1 disabled:opacity-45`}
          >
            {isKo ? "바로 보내기" : "Send now"}
          </button>
          <button type="submit" disabled={!commentText.trim()} className={`${mainButton} py-1 disabled:opacity-45`}>
            {isKo ? "의견 모으기" : "Add comment"}
          </button>
          <button
            type="button"
            onClick={closeComment}
            aria-label={isKo ? "의견 입력 닫기" : "Close comment box"}
            className="reynr-icon-btn"
          >
            <LineIcon name="close" />
          </button>
        </form>
      )}
    </div>
  );
}
