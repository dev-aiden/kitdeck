import { useCallback, useEffect, useState } from "react";
import { FileViewerModal } from "./FileViewerModal";
import { ChevronIcon, FileTypeIcon, FolderIcon, LineIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { Project } from "../lib/projects";
import type { UiLanguage } from "../lib/settings";
import {
  listProjectFiles,
  readProjectFile,
  searchProjectFiles,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 파일 트리 위 파일명 검색 (하위 폴더까지)
  const [nameQuery, setNameQuery] = useState("");
  const [nameResults, setNameResults] = useState<FileEntry[]>([]);
  const [nameSearching, setNameSearching] = useState(false);

  const projectPath = project?.path ?? null;

  useEffect(() => {
    const q = nameQuery.trim();
    if (!projectPath || !q) {
      setNameResults([]);
      setNameSearching(false);
      return;
    }
    let cancelled = false;
    setNameSearching(true);
    const timer = setTimeout(() => {
      searchProjectFiles(projectPath, q)
        .then((res) => {
          if (!cancelled) setNameResults(res);
        })
        .catch((err) => {
          if (!cancelled) setErrorMsg(String(err));
        })
        .finally(() => {
          if (!cancelled) setNameSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nameQuery, projectPath]);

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
    setNameQuery("");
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

  // 검색 결과의 폴더를 누르면 상위 폴더부터 모두 펼쳐 트리에서 보여 준다.
  const revealDir = (relPath: string) => {
    const parts = relPath.split("/");
    const chain = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      chain.forEach((d) => next.add(d));
      return next;
    });
    chain.forEach((d) => {
      if (!childrenByDir[d]) void loadDir(d);
    });
    setNameQuery("");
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
            <span className="w-3.5 shrink-0 flex items-center justify-center text-zinc-300">
              {item.is_dir ? <ChevronIcon open={isOpen} /> : null}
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
      <div className="h-9 shrink-0 px-2 border-b border-hairline bg-zinc-900 flex items-center justify-between gap-1">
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
            <LineIcon name="refresh" />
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
          <div className="flex-1 flex flex-col min-h-0">
            <div className="p-2 border-b border-hairline shrink-0 relative">
              <input
                type="text"
                value={nameQuery}
                onChange={(e) => setNameQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setNameQuery("");
                }}
                placeholder={isKo ? "파일명 검색" : "Search file names"}
                className="w-full px-2 py-1 pr-6 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
              />
              {nameQuery && (
                <button
                  type="button"
                  onClick={() => setNameQuery("")}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500 hover:text-zinc-200"
                  title={isKo ? "검색 지우기" : "Clear"}
                >
                  <LineIcon name="close" />
                </button>
              )}
            </div>
            {nameQuery.trim() ? (
              <div className="flex-1 overflow-y-auto py-1">
                {nameSearching && nameResults.length === 0 ? (
                  <div className="p-3 text-zinc-500">{t(lang, "searching")}</div>
                ) : nameResults.length === 0 ? (
                  <div className="p-3 text-zinc-500">{t(lang, "noMatches")}</div>
                ) : (
                  nameResults.map((item) => {
                    const slash = item.rel_path.lastIndexOf("/");
                    const parent = slash > 0 ? item.rel_path.slice(0, slash) : "";
                    return (
                      <button
                        key={item.rel_path}
                        type="button"
                        onClick={() =>
                          item.is_dir ? revealDir(item.rel_path) : void openFile(item.rel_path)
                        }
                        className="w-full px-2 py-1 text-left flex items-center gap-1.5 text-xs text-zinc-300 hover:bg-zinc-800/60 transition"
                        title={item.rel_path}
                      >
                        {item.is_dir ? <FolderIcon /> : <FileTypeIcon filename={item.name} />}
                        <span className="font-mono text-[11px] shrink-0">{item.name}</span>
                        {parent && (
                          <span className="font-mono text-[10px] text-zinc-500 truncate">{parent}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto py-1">{renderTree("", 0)}</div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            <form onSubmit={(e) => void handleSearch(e)} className="p-2 border-b border-hairline flex gap-1.5 shrink-0">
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
                          className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-950 hover:border-zinc-600 hover:bg-zinc-800/60 text-[10px] text-zinc-300 shrink-0"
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

      {preview && projectPath && (
        <FileViewerModal
          key={preview.rel_path}
          lang={lang}
          projectPath={projectPath}
          preview={preview}
          highlightLine={highlightLine}
          hasActiveSession={hasActiveSession}
          onSendToAgent={onSendToAgent}
          onClose={() => {
            setPreview(null);
            setHighlightLine(null);
          }}
          onSaved={(next) => setPreview(next)}
        />
      )}
    </div>
  );
}
