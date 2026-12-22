import { useCallback, useRef, useState } from "react";
import {
  clearDraft,
  fileTabId,
  nextActiveTab,
  openTab,
  restoreDraftTabs,
  type CheckpointCompare,
  type FileTab,
  type FileView,
} from "./fileTabs";

/** Open files of every project. The active one is remembered per project folder. */
export function useFileTabs(root: string | null) {
  const [tabs, setTabs] = useState<FileTab[]>(restoreDraftTabs);
  const [activeByRoot, setActiveByRoot] = useState<Record<string, string | null>>({});
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const activeId = root ? (activeByRoot[root] ?? null) : null;
  const active = tabs.find((t) => t.id === activeId) ?? null;

  const patch = useCallback((id: string, change: Partial<FileTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, ...change } : t)));
  }, []);

  const activate = useCallback(
    (id: string | null) => {
      if (!root) return;
      setActiveByRoot((prev) => (prev[root] === id ? prev : { ...prev, [root]: id }));
      if (id) patch(id, { usedAt: Date.now() });
    },
    [root, patch]
  );

  const open = useCallback(
    (path: string, view: FileView, line?: number, checkpoint?: CheckpointCompare) => {
      if (!root) return;
      setTabs((prev) => openTab(prev, { root, path, view, line, checkpoint }, Date.now()));
      setActiveByRoot((prev) => ({ ...prev, [root]: fileTabId(root, path, checkpoint) }));
    },
    [root]
  );

  const forceClose = useCallback((id: string) => {
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!tab) return;
    clearDraft(id);
    setConfirmCloseId((c) => (c === id ? null : c));
    const next = nextActiveTab(tabsRef.current, id);
    setActiveByRoot((prev) => (prev[tab.root] === id ? { ...prev, [tab.root]: next } : prev));
    setTabs((prev) => prev.filter((t) => t.id !== id));
  }, []);

  /** Close now. An unsaved tab saves first, and asks only when it can't. */
  const close = useCallback(
    (id: string) => {
      if (tabsRef.current.find((t) => t.id === id)?.dirty) {
        activate(id);
        setConfirmCloseId(id);
      } else {
        forceClose(id);
      }
    },
    [activate, forceClose]
  );

  const showTerminal = useCallback(() => activate(null), [activate]);

  return {
    tabs,
    active,
    confirmCloseId,
    setConfirmCloseId,
    patch,
    activate,
    open,
    close,
    forceClose,
    showTerminal,
  };
}

export type FileTabsApi = ReturnType<typeof useFileTabs>;
