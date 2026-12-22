import { useCallback, useEffect, useRef, useState } from "react";
import { loadRecord, saveJson } from "./storage";
import { getFileIds, type ChangedFile } from "./tauri";
import type { GitStatusApi } from "./useGitStatus";

const REVIEWED_FILES_KEY = "reynr.reviewedFiles.v1";
const CHECK_MS = 3000;

type Marks = Record<string, string>;
const NONE: Marks = {};

/** Marks that still hold: the file is changed since the last commit and reads as it did then. */
export function validMarks(marks: Marks, now: Marks, files: ChangedFile[]): Marks {
  const listed = new Set(files.map((f) => f.path));
  return Object.fromEntries(Object.entries(marks).filter(([path, id]) => listed.has(path) && now[path] === id));
}

/** Files the user has reviewed, each with what it contained then. Any later change takes the mark off. */
export function useReviewedFiles(git: GitStatusApi) {
  const root = git.path;
  const { files } = git;
  const [all, setAll] = useState(() => loadRecord<Marks>(REVIEWED_FILES_KEY));
  const marks = (root && all[root]) || NONE;

  const update = useCallback((target: string, change: (prev: Marks) => Marks) => {
    setAll((prev) => {
      const before = prev[target] ?? NONE;
      const after = change(before);
      if (JSON.stringify(before) === JSON.stringify(after)) return prev;
      const next = { ...prev, [target]: after };
      if (Object.keys(after).length === 0) delete next[target];
      saveJson(REVIEWED_FILES_KEY, next);
      return next;
    });
  }, []);

  const marksRef = useRef(marks);
  marksRef.current = marks;
  const marked = Object.keys(marks).length > 0;
  useEffect(() => {
    if (!root || !marked) return;
    let stale = false;
    const verify = async () => {
      const checked = marksRef.current;
      const now = await getFileIds(root, Object.keys(checked)).catch(() => null);
      if (!now || stale) return;
      const valid = validMarks(checked, now, files);
      update(root, (prev) =>
        Object.fromEntries(Object.entries(prev).filter(([p, id]) => checked[p] !== id || valid[p] === id))
      );
    };
    void verify();
    const timer = setInterval(() => document.hasFocus() && void verify(), CHECK_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [root, marked, files, update]);

  const setReviewed = useCallback(
    async (paths: string[], on: boolean) => {
      if (!root) return;
      const ids = on ? await getFileIds(root, paths) : {};
      update(root, (prev) => {
        const next = { ...prev };
        for (const path of paths) {
          if (ids[path]) next[path] = ids[path];
          else delete next[path];
        }
        return next;
      });
    },
    [root, update]
  );

  return { root, marks, setReviewed };
}

export type ReviewedFilesApi = ReturnType<typeof useReviewedFiles>;
