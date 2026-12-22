import { useEffect, useMemo, useRef, useState } from "react";
import { LineIcon } from "./Icons";

export interface CommandPaletteItem {
  id: string;
  group: string;
  label: string;
  detail?: string;
  shortcut?: string;
  keywords?: string;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  isKo: boolean;
  items: CommandPaletteItem[];
  onClose: () => void;
}

export function CommandPalette({ open, isKo, items, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const tokens = q.split(/\s+/);
    return items.filter((item) => {
      const haystack = `${item.group} ${item.label} ${item.detail ?? ""} ${item.keywords ?? ""}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${selectedIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, selectedIndex]);

  if (!open) return null;

  const execute = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.onSelect();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] px-4"
      onClick={onClose}
    >
      <div
        className="reynr-dialog w-full max-w-lg rounded-2xl bg-zinc-900 border border-hairline text-zinc-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-hairline flex items-center gap-2">
          <LineIcon name="search" className="w-3.5 h-3.5 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) =>
                  filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                execute(filtered[selectedIndex]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder={
              isKo
                ? "프로젝트 전환, 세션 이동, 작업 실행 검색…"
                : "Search projects, sessions, or actions…"
            }
            className="flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-950 text-[10px] font-mono text-zinc-400">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              {isKo ? "일치하는 항목이 없습니다." : "No matching commands."}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              const showGroup = item.group !== prevGroup;
              const isSelected = idx === selectedIndex;
              return (
                <div key={item.id}>
                  {showGroup && (
                    <div className="px-3.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    data-idx={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => execute(item)}
                    className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 text-xs transition ${
                      isSelected
                        ? "bg-blue-600/20 text-zinc-100"
                        : "text-zinc-300 hover:bg-zinc-800/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{item.label}</div>
                      {item.detail && (
                        <div className="text-[11px] text-zinc-500 font-mono truncate">
                          {item.detail}
                        </div>
                      )}
                    </div>
                    {item.shortcut && (
                      <kbd className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-950 text-[10px] font-mono text-zinc-400 shrink-0">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-1.5 border-t border-hairline bg-zinc-950/60 flex items-center justify-between text-[10px] text-zinc-500">
          <span>↑↓ {isKo ? "이동" : "Navigate"} · ↵ {isKo ? "실행" : "Select"}</span>
          <span>Reynr Command Palette</span>
        </div>
      </div>
    </div>
  );
}
