import { useCallback, useEffect, useMemo, useState } from "react";
import { isStillChanged, pendingWork, sessionRoot, type PendingWork } from "./reviewQueue";
import type { TerminalSession } from "./sessions";
import { loadRecord, saveJson } from "./storage";
import { getCheckpointChanges, getGitStatus, listGitCheckpoints, type GitCheckpoint } from "./tauri";

const REVIEWED_WORK_KEY = "reynr.reviewedWork.v1";
/** Records are cleaned up after 30 days, so older marks have no use. */
const KEEP_MS = 31 * 24 * 60 * 60 * 1000;

/**
 * Finished work nobody has looked at yet, from the history kept in Git. Work leaves the list once
 * the user has it in front of them and each of its files is reviewed, committed or put back.
 */
export function useReviewQueue(
  sessions: TerminalSession[],
  trigger: number,
  /** Session on screen in the focused window. */
  seenId: string | null,
  reviewed: { root: string | null; marks: Record<string, string> }
) {
  const [upTo, setUpTo] = useState(() => loadRecord<number>(REVIEWED_WORK_KEY));
  const [history, setHistory] = useState<Record<string, GitCheckpoint[]>>({});
  const [filesOf, setFilesOf] = useState<Record<string, string[]>>({});

  const rootsKey = [...new Set(sessions.filter((s) => s.command).map(sessionRoot))].sort().join("\n");
  useEffect(() => {
    let stale = false;
    for (const root of rootsKey.split("\n").filter(Boolean)) {
      void listGitCheckpoints(root)
        .then((list) => {
          if (!stale) setHistory((prev) => ({ ...prev, [root]: list }));
        })
        .catch(() => {});
    }
    return () => {
      stale = true;
    };
  }, [rootsKey, trigger]);

  const idsKey = sessions.map((s) => `${s.id}\t${sessionRoot(s)}`).join("\n");
  const pending = useMemo(() => {
    const result: Record<string, PendingWork> = {};
    for (const line of idsKey.split("\n").filter(Boolean)) {
      const [id, root] = line.split("\t");
      const work = pendingWork(id, root, history[root] ?? [], upTo[id] ?? 0);
      if (work) result[id] = work;
    }
    return result;
  }, [idsKey, history, upTo]);

  const finish = useCallback((sessionId: string, until: number) => {
    setUpTo((prev) => {
      const kept = Object.entries(prev).filter(([, at]) => Date.now() - at < KEEP_MS);
      const next = { ...Object.fromEntries(kept), [sessionId]: until };
      saveJson(REVIEWED_WORK_KEY, next);
      return next;
    });
  }, []);

  const seen = seenId ? pending[seenId] : undefined;
  const seenRefs = seen?.refs.join("\n");
  useEffect(() => {
    if (!seen || !seenRefs) return;
    let stale = false;
    for (const ref of seenRefs.split("\n")) {
      if (filesOf[ref]) continue;
      void getCheckpointChanges(seen.root, ref, false)
        .then((list) => {
          if (!stale) setFilesOf((prev) => ({ ...prev, [ref]: list.map((f) => f.path) }));
        })
        .catch(() => {});
    }
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen?.root, seenRefs]);

  /** Files of the work on screen, or null until they are known. */
  const seenFiles = useMemo(() => {
    const refs = seenRefs?.split("\n") ?? [];
    if (refs.length === 0 || refs.some((ref) => !filesOf[ref])) return null;
    return [...new Set(refs.flatMap((ref) => filesOf[ref]))];
  }, [seenRefs, filesOf]);

  const { root: markedRoot, marks } = reviewed;
  const check = useCallback(async () => {
    if (!seenId || !seen || !seenFiles || markedRoot !== seen.root) return;
    // Asked again here: the list on screen may be from before the work ended.
    const status = await getGitStatus(seen.root).catch(() => null);
    if (status && seenFiles.every((path) => marks[path] || !isStillChanged(path, status.files))) {
      finish(seenId, seen.upTo);
    }
  }, [seenId, seen, seenFiles, marks, markedRoot, finish]);

  return { pending, seenFiles, check, finish };
}
