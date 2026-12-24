import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronIcon, FileTypeIcon, FolderIcon, LineIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { Project } from "../lib/projects";
import { openMenu, type MenuEntry } from "../lib/contextMenu";
import { fullPath, startFileDrag } from "../lib/drop";
import type { Place } from "../lib/fileTabs";
import type { UiLanguage } from "../lib/settings";
import { groupMatches, type SymbolResults } from "../lib/symbols";
import {
  listProjectFiles,
  searchProjectFiles,
  searchProjectText,
  revealLabel,
  revealPath,
  type FileEntry,
  type SearchMatch,
} from "../lib/tauri";

export interface ProjectExplorerPanelProps {
  lang: UiLanguage;
  project: Project | null;
  hasActiveSession?: boolean;
  onSendToAgent?: (prompt: string) => void;
  /** Writes a path into the terminal in front. */
  onInsertPath?: (path: string) => void;
  /** File shown in the centre, highlighted in the tree. */
  activePath: string | null;
  /** The user asked to open a file by name: put the cursor in the search. */
  findFile: boolean;
  onFindFile: () => void;
  onOpenFile: (path: string, line?: number) => void;
  /** A name followed from a file: show where it is defined and used. */
  foundName: SymbolResults | null;
  onFoundName: () => void;
  onJump: (path: string, line: number, from: Place) => void;
}

export function ProjectExplorerPanel({
  lang,
  project,
  hasActiveSession = false,
  onSendToAgent,
  onInsertPath,
  activePath,
  findFile,
  onFindFile,
  onOpenFile,
  foundName,
  onFoundName,
  onJump,
}: ProjectExplorerPanelProps) {
  const [mode, setMode] = useState<"tree" | "search">("tree");
  const [childrenByDir, setChildrenByDir] = useState<Record<string, FileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [names, setNames] = useState<SymbolResults | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 파일 트리 위 파일명 검색 (하위 폴더까지)
  const [nameQuery, setNameQuery] = useState("");
  const [nameResults, setNameResults] = useState<FileEntry[]>([]);
  const [nameSearching, setNameSearching] = useState(false);

  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!findFile) return;
    if (mode !== "tree") return setMode("tree");
    nameInput.current?.focus();
    nameInput.current?.select();
    onFindFile();
  }, [findFile, mode, onFindFile]);

  const projectPath = project?.path ?? null;

  useEffect(() => {
    if (!foundName) return;
    setMode("search");
    setQuery(foundName.name);
    setNames(foundName);
    setErrorMsg(null);
    resultsRef.current?.scrollTo(0, 0);
    onFoundName();
  }, [foundName, onFoundName]);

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
    setMatches([]);
    setHasSearched(false);
    setNames(null);
    setErrorMsg(null);
    setNameQuery("");
    if (projectPath) {
      void loadDir("");
    }
  }, [projectPath, loadDir]);

  // Follow files added or removed outside the tree, e.g. by an agent.
  const loadedDirsRef = useRef<string[]>([]);
  loadedDirsRef.current = Object.keys(childrenByDir).filter((d) => d === "" || expandedDirs.has(d));
  useEffect(() => {
    if (!projectPath) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (!document.hasFocus()) return;
      for (const dir of loadedDirsRef.current) {
        void listProjectFiles(projectPath, dir || undefined)
          .then((list) => {
            if (cancelled) return;
            setChildrenByDir((prev) =>
              JSON.stringify(prev[dir]) === JSON.stringify(list) ? prev : { ...prev, [dir]: list }
            );
          })
          .catch(() => {});
      }
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [projectPath]);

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

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!projectPath || !trimmed) return;
    setSearching(true);
    setNames(null);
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
          <div style={{ paddingLeft: `${depth * 12 + 8}px` }} className="py-1 text-xs text-zinc-500">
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
      const isSelected = activePath === item.rel_path;
      return (
        <div key={item.rel_path}>
          <button
            type="button"
            onPointerDown={(e) => startFileDrag(e, project.path, item.rel_path)}
            onContextMenu={(e) => openMenu(e, fileMenu(item, () => toggleDir(item.rel_path)))}
            onClick={() => {
              if (item.is_dir) {
                toggleDir(item.rel_path);
              } else {
                onOpenFile(item.rel_path);
              }
            }}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className={`w-full pr-2 py-1 text-left flex items-center gap-1.5 text-xs transition ${
              isSelected
                ? "bg-zinc-800 text-zinc-50 font-medium"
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
            <span className="truncate font-mono text-xs">{item.name}</span>
          </button>
          {item.is_dir && isOpen && renderTree(item.rel_path, depth + 1)}
        </div>
      );
    });
  };

  const fileMenu = (item: FileEntry, openDir: () => void): MenuEntry[] => {
    if (!project) return [];
    const path = fullPath(project.path, item.rel_path);
    return [
      {
        label: !item.is_dir ? (isKo ? "열기" : "Open") : expandedDirs.has(item.rel_path) ? (isKo ? "접기" : "Collapse") : isKo ? "펼치기" : "Expand",
        onSelect: () => (item.is_dir ? openDir() : onOpenFile(item.rel_path)),
      },
      "line",
      { label: isKo ? "경로를 터미널에 넣기" : "Insert path in terminal", disabled: !hasActiveSession, onSelect: () => onInsertPath?.(path) },
      { label: isKo ? "경로 복사" : "Copy path", onSelect: () => void navigator.clipboard.writeText(path) },
      { label: revealLabel(lang), onSelect: () => void revealPath(path).catch(() => {}) },
    ];
  };

  const renderMatch = (m: SearchMatch, idx: number, open: () => void) => (
    <div
      key={`${m.rel_path}:${m.line_number}:${idx}`}
      className="px-2.5 py-1.5 hover:bg-zinc-800/50 transition space-y-0.5"
    >
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={open}
          className="text-left font-mono text-xs text-blue-300 hover:underline truncate flex items-center gap-1.5 min-w-0"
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
            className="reynr-btn-soft"
          >
            → AI
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={open}
        className="w-full text-left font-mono text-xs text-zinc-400 truncate block"
      >
        {m.line_text}
      </button>
    </div>
  );

  const renderNames = (found: SymbolResults) => {
    const { definitions, uses } = groupMatches(found);
    const section = (title: string, count: string, list: SearchMatch[]) => (
      <section aria-label={title}>
        <h3 className="sticky top-0 z-10 px-2.5 py-1.5 bg-zinc-900 text-zinc-400 font-medium">
          {title} <span className="text-zinc-500 font-normal">{count}</span>
        </h3>
        <div className="divide-y divide-zinc-800/60">
          {list.map((m, idx) => renderMatch(m, idx, () => onJump(m.rel_path, m.line_number, found.from)))}
        </div>
      </section>
    );
    return (
      <>
        {definitions.length > 0 ? (
          section(isKo ? "정의" : "Defined in", String(definitions.length), definitions)
        ) : (
          <p className="px-2.5 py-1.5 text-zinc-500">
            {isKo ? "이 프로젝트에서 정의를 찾지 못했습니다." : "No definition found in this project."}
          </p>
        )}
        {uses.length > 0 && section(isKo ? "쓰는 곳" : "Used in", `${uses.length}${found.more ? "+" : ""}`, uses)}
      </>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      {/* Sub-tabs: File Tree / Full-text Search */}
      <div className="h-9 shrink-0 px-2 bg-zinc-900 flex items-center justify-between gap-1">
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
      </div>

      {errorMsg && (
        <div className="px-2.5 py-1.5 bg-rose-950/40 border-b border-rose-500/40 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Main list area (Tree or Search Results) */}
      <div className="flex-1 flex flex-col min-h-0">
        {mode === "tree" ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="p-2 shrink-0 relative">
              <input
                ref={nameInput}
                type="text"
                value={nameQuery}
                onChange={(e) => setNameQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Escape") setNameQuery("");
                  const first = nameResults.find((r) => !r.is_dir);
                  if (e.key === "Enter" && first && !nameSearching) onOpenFile(first.rel_path);
                }}
                placeholder={isKo ? "파일명 검색" : "Search file names"}
                className="reynr-input w-full pr-7"
              />
              {nameQuery && (
                <button
                  type="button"
                  onClick={() => setNameQuery("")}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500 hover:text-zinc-200"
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
                        onPointerDown={(e) => startFileDrag(e, project.path, item.rel_path)}
                        onContextMenu={(e) => openMenu(e, fileMenu(item, () => revealDir(item.rel_path)))}
                        onClick={() =>
                          item.is_dir ? revealDir(item.rel_path) : onOpenFile(item.rel_path)
                        }
                        className="w-full px-2 py-1 text-left flex items-center gap-1.5 text-xs text-zinc-300 hover:bg-zinc-800/60 transition"
                        title={item.rel_path}
                      >
                        {item.is_dir ? <FolderIcon /> : <FileTypeIcon filename={item.name} />}
                        <span className="font-mono text-xs shrink-0">{item.name}</span>
                        {parent && (
                          <span className="font-mono text-xs text-zinc-500 truncate">{parent}</span>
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
            <form onSubmit={(e) => void handleSearch(e)} className="p-2 flex gap-1.5 shrink-0">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(lang, "searchPlaceholder")}
                className="reynr-input flex-1 min-w-0"
              />
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="reynr-btn-primary"
              >
                {searching ? "…" : t(lang, "searchBtn")}
              </button>
            </form>
            <div ref={resultsRef} className="flex-1 overflow-y-auto divide-y divide-zinc-800/60">
              {names ? (
                renderNames(names)
              ) : searching ? (
                <div className="p-3 text-zinc-500">{t(lang, "searching")}</div>
              ) : hasSearched && matches.length === 0 ? (
                <div className="p-3 text-zinc-500">{t(lang, "noMatches")}</div>
              ) : (
                matches.map((m, idx) => renderMatch(m, idx, () => onOpenFile(m.rel_path, m.line_number)))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
