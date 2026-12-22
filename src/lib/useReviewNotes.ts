import { useCallback, useSyncExternalStore } from "react";
import { loadReviewNotes, saveReviewNotes, type ReviewNote } from "./review";

const NONE: ReviewNote[] = [];
const cache = new Map<string, ReviewNote[]>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(projectPath: string | null): ReviewNote[] {
  if (!projectPath) return NONE;
  let notes = cache.get(projectPath);
  if (!notes) {
    notes = loadReviewNotes(projectPath);
    cache.set(projectPath, notes);
  }
  return notes;
}

/** Unsent review notes, shared by the comparison view and the changes panel. */
export function useReviewNotes(projectPath: string | null) {
  const notes = useSyncExternalStore(subscribe, () => read(projectPath));
  const update = useCallback(
    (change: (prev: ReviewNote[]) => ReviewNote[]) => {
      if (!projectPath) return;
      const next = change(read(projectPath));
      cache.set(projectPath, next);
      saveReviewNotes(projectPath, next);
      listeners.forEach((l) => l());
    },
    [projectPath]
  );
  return [notes, update] as const;
}
