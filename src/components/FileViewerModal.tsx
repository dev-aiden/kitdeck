import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileTypeIcon, LineIcon } from "./Icons";
import { t } from "../lib/i18n";
import { findTextMatches, type TextMatch } from "../lib/textSearch";
import type { UiLanguage } from "../lib/settings";
import { writeProjectFile, type FilePreview } from "../lib/tauri";

export interface FileViewerModalProps {
  lang: UiLanguage;
  projectPath: string;
  preview: FilePreview;
  highlightLine: number | null;
  hasActiveSession: boolean;
  onSendToAgent?: (prompt: string) => void;
  onClose: () => void;
  onSaved: (next: FilePreview) => void;
}

/**
 * 파일 보기 창. 보기 모드에서는 줄 번호·검색 강조를, 편집 모드에서는 간단한 텍스트 편집과 저장을 지원한다.
 * (자체 코드 에디터가 목표가 아니므로 자동완성·구문 강조 같은 기능은 넣지 않는다.)
 */
export function FileViewerModal({
  lang,
  projectPath,
  preview,
  highlightLine,
  hasActiveSession,
  onSendToAgent,
  onClose,
  onSaved,
}: FileViewerModalProps) {
  const isKo = lang === "ko";
  const [copiedPath, setCopiedPath] = useState(false);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(preview.content);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const dirty = editing && draft !== preview.content;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const currentMatchRef = useRef<HTMLElement | null>(null);

  // 줄 수 제한으로 잘렸거나, UTF-8 이 아니어서 글자가 깨진(U+FFFD) 파일은 저장하면 원본이 손상되므로 편집을 막는다.
  const editBlockedReason = preview.truncated
    ? isKo
      ? "파일이 커서 일부만 불러왔기 때문에 편집할 수 없습니다."
      : "This file was only partially loaded, so it can't be edited."
    : preview.content.includes("\uFFFD")
      ? isKo
        ? "UTF-8 이 아닌 파일은 편집할 수 없습니다."
        : "Only UTF-8 files can be edited."
      : null;

  const text = editing ? draft : preview.content;
  const matches = useMemo<TextMatch[]>(
    () => (searchOpen ? findTextMatches(text, searchQuery) : []),
    [searchOpen, text, searchQuery]
  );
  const safeIndex = matches.length > 0 ? Math.min(matchIndex, matches.length - 1) : 0;
  const currentMatch = matches[safeIndex] ?? null;

  useEffect(() => {
    setMatchIndex(0);
  }, [searchQuery]);

  useEffect(() => {
    if (highlightLine && highlightRef.current && !searchOpen) {
      highlightRef.current.scrollIntoView({ block: "center" });
    }
  }, [highlightLine, searchOpen]);

  // 현재 검색 결과로 이동: 보기 모드는 강조 위치로 스크롤, 편집 모드는 텍스트를 선택하고 그 줄로 스크롤.
  useEffect(() => {
    if (!currentMatch) return;
    if (editing) {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.setSelectionRange(currentMatch.offset, currentMatch.offset + currentMatch.length);
      const lineHeight = Number.parseFloat(getComputedStyle(ta).lineHeight) || 18;
      ta.scrollTop = Math.max(0, currentMatch.line * lineHeight - ta.clientHeight / 2);
    } else {
      currentMatchRef.current?.scrollIntoView({ block: "center" });
    }
  }, [currentMatch, editing]);

  const openSearch = () => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  };

  const stepMatch = (dir: 1 | -1) => {
    if (matches.length === 0) return;
    setMatchIndex((i) => (Math.min(i, matches.length - 1) + dir + matches.length) % matches.length);
  };

  const requestClose = () => {
    if (dirty) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    setSaving(true);
    setSaveError(null);
    try {
      await writeProjectFile(projectPath, preview.rel_path, draft);
      onSaved({
        ...preview,
        content: draft,
        total_lines: draft.length === 0 ? 0 : draft.split("\n").length,
      });
      return true;
    } catch (err) {
      setSaveError(String(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  // 단축키: ⌘/Ctrl+F 검색, ⌘/Ctrl+S 저장, Esc 검색 닫기 → 창 닫기
  const latest = useRef({ requestClose, save, searchOpen, editing, openSearch });
  latest.current = { requestClose, save, searchOpen, editing, openSearch };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && key === "f") {
        e.preventDefault();
        e.stopPropagation();
        latest.current.openSearch();
      } else if (mod && !e.altKey && key === "s" && latest.current.editing) {
        e.preventDefault();
        e.stopPropagation();
        void latest.current.save();
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (latest.current.searchOpen) {
          setSearchOpen(false);
        } else {
          latest.current.requestClose();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const matchesByLine = useMemo(() => {
    const map = new Map<number, { match: TextMatch; index: number }[]>();
    matches.forEach((m, index) => {
      const list = map.get(m.line) ?? [];
      list.push({ match: m, index });
      map.set(m.line, list);
    });
    return map;
  }, [matches]);

  const renderLine = (line: string, lineIdx: number) => {
    const hits = matchesByLine.get(lineIdx);
    if (!hits || hits.length === 0) return line || " ";
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    for (const { match, index } of hits) {
      if (match.column > cursor) parts.push(line.slice(cursor, match.column));
      const isCurrent = index === safeIndex;
      parts.push(
        <mark
          key={index}
          ref={isCurrent ? (el) => void (currentMatchRef.current = el) : undefined}
          className={`rounded-sm text-inherit ${isCurrent ? "bg-amber-400/70" : "bg-amber-400/25"}`}
        >
          {line.slice(match.column, match.column + match.length)}
        </mark>
      );
      cursor = match.column + match.length;
    }
    if (cursor < line.length) parts.push(line.slice(cursor));
    return parts;
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-6"
      onClick={requestClose}
    >
      <div
        className="reynr-dialog w-full max-w-4xl h-[82vh] rounded-2xl bg-zinc-900 border border-hairline text-zinc-100 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-hairline bg-zinc-900 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <FileTypeIcon filename={preview.rel_path.split("/").pop() ?? preview.rel_path} />
            <span
              className="font-mono text-xs font-semibold text-zinc-100 truncate"
              title={preview.rel_path}
            >
              {preview.rel_path}
              {highlightLine && !editing ? `:${highlightLine}` : ""}
            </span>
            {dirty && <span className="text-amber-400 text-xs shrink-0" title={isKo ? "저장 안 됨" : "Unsaved"}>●</span>}
            <span className="text-[11px] text-zinc-400 shrink-0">
              ({preview.total_lines} {isKo ? "줄" : "lines"})
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
              className={`px-2 py-1 rounded border text-[11px] transition ${
                searchOpen
                  ? "border-blue-500 text-blue-300"
                  : "border-zinc-700 hover:border-zinc-500 text-zinc-300"
              }`}
              title={isKo ? "파일 내 검색 (⌘/Ctrl+F)" : "Find in file (⌘/Ctrl+F)"}
            >
              {isKo ? "검색" : "Find"}
            </button>
            {editing ? (
              <>
                <button
                  type="button"
                  disabled={!dirty || saving}
                  onClick={() => void save()}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-medium text-white transition"
                  title={isKo ? "저장 (⌘/Ctrl+S)" : "Save (⌘/Ctrl+S)"}
                >
                  {saving ? "…" : isKo ? "저장" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(preview.content);
                    setEditing(false);
                    setSaveError(null);
                  }}
                  className="px-2 py-1 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] text-zinc-300 transition"
                  title={isKo ? "편집 끝내기 (저장하지 않은 내용은 버림)" : "Stop editing (discard unsaved changes)"}
                >
                  {dirty ? (isKo ? "편집 취소" : "Discard") : isKo ? "보기" : "View"}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={Boolean(editBlockedReason)}
                onClick={() => {
                  setDraft(preview.content);
                  setEditing(true);
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                className="px-2 py-1 rounded border border-zinc-700 hover:border-zinc-500 disabled:opacity-40 text-[11px] text-zinc-300 transition"
                title={editBlockedReason ?? (isKo ? "이 파일 내용 고치기" : "Edit this file")}
              >
                {isKo ? "편집" : "Edit"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(
                  highlightLine ? `${preview.rel_path}:${highlightLine}` : preview.rel_path
                );
                setCopiedPath(true);
                setTimeout(() => setCopiedPath(false), 1500);
              }}
              className="px-2 py-1 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] text-zinc-300 transition"
            >
              {copiedPath ? (isKo ? "복사됨" : "Copied") : isKo ? "경로 복사" : "Copy path"}
            </button>
            {hasActiveSession && onSendToAgent && !editing && (
              <button
                type="button"
                onClick={() => {
                  onSendToAgent(
                    highlightLine
                      ? isKo
                        ? `${preview.rel_path}:${highlightLine} 부분을 확인해줘.`
                        : `Please check ${preview.rel_path}:${highlightLine}.`
                      : isKo
                        ? `${preview.rel_path} 파일을 확인해줘.`
                        : `Please inspect ${preview.rel_path}.`
                  );
                  onClose();
                }}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-[11px] font-medium text-white transition"
              >
                {t(lang, "sendToAgent")}
              </button>
            )}
            <button
              type="button"
              onClick={requestClose}
              className="px-2 py-1 rounded text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
              title={t(lang, "closePreview")}
            >
              <LineIcon name="close" />
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="px-3 py-1.5 border-b border-hairline bg-zinc-900 flex items-center gap-1.5 shrink-0">
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  stepMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder={isKo ? "파일 내 검색 (Enter 다음, Shift+Enter 이전)" : "Find in file (Enter next, Shift+Enter previous)"}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
            />
            <span className="text-[11px] text-zinc-400 font-mono shrink-0 min-w-14 text-center">
              {searchQuery ? (matches.length > 0 ? `${safeIndex + 1}/${matches.length}` : "0/0") : ""}
            </span>
            <button
              type="button"
              onClick={() => stepMatch(-1)}
              disabled={matches.length === 0}
              className="px-1.5 py-0.5 rounded border border-zinc-700 text-zinc-300 hover:border-zinc-500 disabled:opacity-40 text-[11px]"
              title={isKo ? "이전" : "Previous"}
            >
              <LineIcon name="arrowUp" />
            </button>
            <button
              type="button"
              onClick={() => stepMatch(1)}
              disabled={matches.length === 0}
              className="px-1.5 py-0.5 rounded border border-zinc-700 text-zinc-300 hover:border-zinc-500 disabled:opacity-40 text-[11px]"
              title={isKo ? "다음" : "Next"}
            >
              <LineIcon name="arrowDown" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="px-1.5 py-0.5 rounded text-zinc-400 hover:text-zinc-100 text-[11px]"
              title={isKo ? "검색 닫기 (Esc)" : "Close find (Esc)"}
            >
              <LineIcon name="close" />
            </button>
          </div>
        )}

        {(confirmClose || saveError) && (
          <div className="px-3 py-1.5 border-b border-amber-500/40 bg-amber-950/40 flex items-center gap-2 text-[11px] text-amber-200 shrink-0">
            {saveError ? (
              <span className="flex-1 text-rose-300">{saveError}</span>
            ) : (
              <>
                <span className="flex-1">
                  {isKo ? "저장하지 않은 변경 내용이 있습니다." : "You have unsaved changes."}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void save().then((ok) => {
                      if (ok) onClose();
                    });
                  }}
                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  {isKo ? "저장하고 닫기" : "Save & close"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-2 py-0.5 rounded border border-zinc-600 hover:border-zinc-400 text-zinc-200"
                >
                  {isKo ? "버리고 닫기" : "Discard"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClose(false)}
                  className="px-2 py-0.5 rounded text-zinc-300 hover:text-zinc-50"
                >
                  {isKo ? "계속 편집" : "Keep editing"}
                </button>
              </>
            )}
          </div>
        )}

        {editing ? (
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setConfirmClose(false);
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            className="flex-1 min-h-0 w-full resize-none p-3 bg-zinc-950 font-mono text-xs leading-relaxed text-zinc-100 focus:outline-none whitespace-pre overflow-auto"
            style={{ tabSize: 4 }}
          />
        ) : (
          <div className="flex-1 overflow-auto p-3 bg-zinc-950 font-mono text-xs leading-relaxed">
            {preview.content.split("\n").map((line, i) => {
              const ln = i + 1;
              const isHit = highlightLine === ln;
              return (
                <div
                  key={ln}
                  ref={isHit ? highlightRef : undefined}
                  className={`flex gap-3 whitespace-pre px-1 rounded ${
                    isHit ? "bg-amber-500/20 text-amber-200" : "text-zinc-200"
                  }`}
                >
                  <span className="w-10 text-right text-zinc-500 select-none shrink-0">{ln}</span>
                  <span>{renderLine(line, i)}</span>
                </div>
              );
            })}
            {preview.truncated && (
              <div className="mt-3 pt-2 border-t border-hairline text-[11px] text-zinc-400">
                {t(lang, "truncatedNotice")} ({preview.total_lines} lines)
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
