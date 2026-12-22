import type { TerminalSession } from "./sessions";
import type { ChangedFile, GitCheckpoint } from "./tauri";

/** Recorded work of one session that the user has not reviewed yet. */
export interface PendingWork {
  root: string;
  /** End of the newest record (ms). */
  upTo: number;
  refs: string[];
  /** Changed files, counted from the records. */
  files: number;
}

export function sessionRoot(s: Pick<TerminalSession, "cwd" | "worktreePath">): string {
  return s.worktreePath ?? s.cwd;
}

export function pendingWork(
  sessionId: string,
  root: string,
  history: GitCheckpoint[],
  reviewedUpTo: number
): PendingWork | null {
  const records = history.filter(
    ({ turn }) => turn?.kind === "turn" && turn.session === sessionId && turn.ended_ms > reviewedUpTo
  );
  if (records.length === 0) return null;
  return {
    root,
    upTo: Math.max(...records.map((r) => r.turn!.ended_ms)),
    refs: records.map((r) => r.ref_name),
    // Several records may name the same files, so the total would be too high.
    files: Math.max(...records.map((r) => r.turn!.files)),
  };
}

/** Sessions the user should look at: those waiting for an answer first, then finished ones, oldest first. */
export function reviewQueue(
  sessions: TerminalSession[],
  pending: Record<string, PendingWork>
): TerminalSession[] {
  const blocked = sessions
    .filter((s) => s.status === "blocked")
    .sort((a, b) => (a.blockedSince ?? 0) - (b.blockedSince ?? 0));
  const since = (s: TerminalSession) => pending[s.id]?.upTo ?? s.unseenSince ?? 0;
  const finished = sessions
    .filter((s) => s.status !== "blocked" && s.status !== "working" && since(s) > 0)
    .sort((a, b) => since(a) - since(b));
  return [...blocked, ...finished];
}

/** The next one in the queue, moving on from the one already open. */
export function nextInQueue(queue: TerminalSession[], currentId: string | null): TerminalSession | null {
  const at = queue.findIndex((s) => s.id === currentId);
  return queue[(at + 1) % queue.length] ?? null;
}

/** Whether a file still differs from the last commit. Large new folders are listed as one entry. */
export function isStillChanged(path: string, files: ChangedFile[]): boolean {
  return files.some((f) => f.path === path || (f.path.endsWith("/") && path.startsWith(f.path)));
}

/** The file to look at after `path`: the next unreviewed one, starting over at the top. */
export function nextUnreviewed(paths: string[], path: string, isReviewed: (path: string) => boolean): string | null {
  const at = paths.indexOf(path);
  const order = [...paths.slice(at + 1), ...paths.slice(0, Math.max(at, 0))];
  return order.find((p) => p !== path && !p.endsWith("/") && !isReviewed(p)) ?? null;
}
