import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileTypeIcon, FolderIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { Project } from "../lib/projects";
import type { UiLanguage } from "../lib/settings";
import {
  listProjectFiles,
  readProjectFile,
  searchProjectText,
  type FileEntry,
  type FilePreview,
  type SearchMatch,
} from "../lib/tauri";

export interface ProjectExplorerPanelProps {
  lang: UiLanguage;
  project: Project | null;
  hasActiveSession?: boolean;
  onSendToAgent?: (prompt: string) => void;
}

export function ProjectExplorerPanel({
  lang,
  project,
  hasActiveSession = false,
  onSendToAgent,
}: ProjectExplorerPanelProps) {
  const [mode, setMode] = useState<"tree" | "search">("tree");
  const [childrenByDir, setChildrenByDir] = useState<Record<string, FileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreview(null);
        setHighlightLine(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  useEffect(() => {
    if (preview && highlightLine && highlightRef.current) {
      highlightRef.current.scrollIntoView({ block: "center" });
    }
  }, [preview, highlightLine]);

  const projectPath = project?.path ?? null;

  const loadDir = useCallback(
    async (relDir: string) => {
      if (!projectPath) return;
      setLoadingDirs((prev) => new Set(prev).add(relDir));
      try {
        const list = await listProjectFiles(projectPath, relDir || undefined);
        setChildrenByDir((prev) => ({ ...prev, [relDir]: list }));
      } catch (err) {
        setErrorMsg(String(err));
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(relDir);
          return next;
        });
      }
    },
    [projectPath]
  );

  // Reset tree & search when switching projects
  useEffect(() => {
    setChildrenByDir({});
    setExpandedDirs(new Set());
    setPreview(null);
    setHighlightLine(null);
    setMatches([]);
    setHasSearched(false);
    setErrorMsg(null);
    if (projectPath) {
      void loadDir("");
    }
  }, [projectPath, loadDir]);

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) {
        next.delete(relPath);
      } else {
        next.add(relPath);
        if (!childrenByDir[relPath]) {
          void loadDir(relPath);
        }
      }
      return next;
    });
  };

  const openFile = async (relPath: string, line?: number) => {
    if (!projectPath) return;
    setErrorMsg(null);
    try {
      const data = await readProjectFile(projectPath, relPath);
      setPreview(data);
      setHighlightLine(line ?? null);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!projectPath || !trimmed) return;
    setSearching(true);
    setErrorMsg(null);
    setHasSearched(true);
    try {
      const res = await searchProjectText(projectPath, trimmed);
      setMatches(res);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setSearching(false);
    }
  };

  if (!project) {
    return (
      <div className="flex-1 p-4 flex items-center justify-center text-center">
        <p className="text-xs text-zinc-500 leading-relaxed">
          {t(lang, "selectProjectForExplorer")}
        </p>
      </div>
    );
  }

  const isKo = lang === "ko";

  const renderTree = (dirKey: string, depth: number) => {
    const items = childrenByDir[dirKey];
    if (!items) {
      if (loadingDirs.has(dirKey)) {
        return (
          <div style={{ paddingLeft: `${depth * 12 + 8}px` }} className="py-1 text-[11px] text-zinc-500">
            …
          </div>
        );
      }
      return null;
    }
    if (items.length === 0 && depth === 0) {
      return <div className="p-3 text-xs text-zinc-500">{t(lang, "emptyFolder")}</div>;
    }
    return items.map((item) => {
      const isOpen = expandedDirs.has(item.rel_path);
      const isSelected = preview?.rel_path === item.rel_path;
      return (
        <div key={item.rel_path}>
          <button
            type="button"
            onClick={() => {
              if (item.is_dir) {
                toggleDir(item.rel_path);
              } else {
                void openFile(item.rel_path);
              }
            }}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className={`w-full pr-2 py-1 text-left flex items-center gap-1.5 text-xs transition ${
              isSelected
                ? "bg-blue-600/20 text-blue-200 font-medium"
                : "text-zinc-300 hover:bg-zinc-800/60"
            }`}
            title={item.rel_path}
          >
            <span className="text-[10px] text-zinc-500 w-3 shrink-0 text-center">
              {item.is_dir ? (isOpen ? "▾" : "▸") : ""}
            </span>
            {item.is_dir ? (
              <FolderIcon open={isOpen} />
            ) : (
              <FileTypeIcon filename={item.name} />
            )}
            <span className="truncate font-mono text-[11px]">{item.name}</span>
          </button>
          {item.is_dir && isOpen && renderTree(item.rel_path, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      {/* Sub-tabs: File Tree / Full-text Search */}
      <div className="h-9 shrink-0 px-2 border-b border-zinc-800 bg-zinc-900 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode("tree")}
            className={`px-2 py-1 rounded text-xs transition ${
              mode === "tree"
                ? "bg-zinc-800 text-zinc-100 font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {t(lang, "fileTree")}
          </button>
          <button
            type="button"
            onClick={() => setMode("search")}
            className={`px-2 py-1 rounded text-xs transition ${
              mode === "search"
                ? "bg-zinc-800 text-zinc-100 font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {t(lang, "textSearch")}
          </button>
        </div>
        {mode === "tree" && (
          <button
            type="button"
            onClick={() => {
              setChildrenByDir({});
              setExpandedDirs(new Set());
              void loadDir("");
            }}
            className="px-1.5 py-0.5 rounded text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            title={isKo ? "새로고침" : "Refresh"}
          >
            ↻
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="px-2.5 py-1.5 bg-rose-950/40 border-b border-rose-500/40 text-[11px] text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Main list area (Tree or Search Results) — always full height since preview opens as modal */}
      <div className="flex-1 flex flex-col min-h-0">
        {mode === "tree" ? (
          <div className="flex-1 overflow-y-auto py-1">{renderTree("", 0)}</div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            <form onSubmit={(e) => void handleSearch(e)} className="p-2 border-b border-zinc-800 flex gap-1.5 shrink-0">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(lang, "searchPlaceholder")}
                className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white shrink-0"
              >
                {searching ? "…" : t(lang, "searchBtn")}
              </button>
            </form>
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/60">
              {searching ? (
                <div className="p-3 text-zinc-500">{t(lang, "searching")}</div>
              ) : hasSearched && matches.length === 0 ? (
                <div className="p-3 text-zinc-500">{t(lang, "noMatches")}</div>
              ) : (
                matches.map((m, idx) => (
                  <div
                    key={`${m.rel_path}:${m.line_number}:${idx}`}
                    className="px-2.5 py-1.5 hover:bg-zinc-800/50 transition space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openFile(m.rel_path, m.line_number)}
                        className="text-left font-mono text-[11px] text-blue-300 hover:underline truncate flex items-center gap-1.5 min-w-0"
                        title={`${m.rel_path}:${m.line_number}`}
                      >
                        <FileTypeIcon filename={m.rel_path.split("/").pop() ?? m.rel_path} />
                        <span className="truncate">
                          {m.rel_path}:{m.line_number}
                        </span>
                      </button>
                      {hasActiveSession && onSendToAgent && (
                        <button
                          type="button"
                          onClick={() =>
                            onSendToAgent(
                              isKo
                                ? `${m.rel_path}:${m.line_number} 위치를 확인해줘.`
                                : `Please inspect ${m.rel_path}:${m.line_number}.`
                            )
                          }
                          className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-950 hover:border-blue-500 text-[10px] text-zinc-300 shrink-0"
                        >
                          → AI
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void openFile(m.rel_path, m.line_number)}
                      className="w-full text-left font-mono text-[11px] text-zinc-400 truncate block"
                    >
                      {m.line_text}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Read-only File Viewer Modal (portaled to body so filter on aside doesn't trap fixed positioning) */}
      {preview &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6"
            onClick={() => {
              setPreview(null);
              setHighlightLine(null);
            }}
          >
            <div
              className="kitdeck-chrome w-full max-w-4xl h-[82vh] rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-100 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-2.5 border-b border-zinc-800 bg-zinc-900 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0 flex items-center gap-2">
                  <FileTypeIcon filename={preview.rel_path.split("/").pop() ?? preview.rel_path} />
                  <span
                    className="font-mono text-xs font-semibold text-zinc-100 truncate"
                    title={preview.rel_path}
                  >
                    {preview.rel_path}
                    {highlightLine ? `:${highlightLine}` : ""}
                  </span>
                  <span className="text-[11px] text-zinc-400 shrink-0">
                    ({preview.total_lines} {isKo ? "줄" : "lines"})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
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
                  {hasActiveSession && onSendToAgent && (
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
                        setPreview(null);
                        setHighlightLine(null);
                      }}
                      className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-[11px] font-medium text-white transition"
                    >
                      {t(lang, "sendToAgent")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      setHighlightLine(null);
                    }}
                    className="px-2 py-1 rounded text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
                    title={t(lang, "closePreview")}
                  >
                    ✕
                  </button>
                </div>
              </div>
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
                      <span className="w-10 text-right text-zinc-500 select-none shrink-0">
                        {ln}
                      </span>
                      <span>{line || " "}</span>
                    </div>
                  );
                })}
                {preview.truncated && (
                  <div className="mt-3 pt-2 border-t border-zinc-800 text-[11px] text-zinc-400">
                    {t(lang, "truncatedNotice")} ({preview.total_lines} lines)
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
