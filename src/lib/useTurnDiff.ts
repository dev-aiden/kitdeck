import { useEffect, useState } from "react";
import { getCheckpointChanges, listGitCheckpoints, type GitCheckpoint, type ReplyTurn } from "./tauri";
import type { ReplyCli } from "./terminalText";

export interface TurnDiff {
  files: number;
  additions: number;
  deletions: number;
}

const lists = new Map<string, { at: number; list: Promise<GitCheckpoint[]> }>();

function recent(cwd: string): Promise<GitCheckpoint[]> {
  const cached = lists.get(cwd);
  if (cached && Date.now() - cached.at < 2000) return cached.list;
  const list = listGitCheckpoints(cwd).catch(() => []);
  lists.set(cwd, { at: Date.now(), list });
  return list;
}

/** The record Reynr made of the same work. Not when others changed files at the same time. */
export function recordOf(list: GitCheckpoint[], cli: ReplyCli, turn: ReplyTurn): GitCheckpoint | null {
  const at = turn.at ? Date.parse(turn.at) : NaN;
  const near = list.filter(
    ({ turn: t }) =>
      t?.kind === "turn" && t.command?.includes(cli) && t.together.length === 0 && Math.abs(t.started_ms - at) < 5000
  );
  return near.length === 1 ? near[0] : null;
}

/** Lines changed by a finished turn, from the history Reynr keeps in git. */
export function useTurnDiff(cwd: string, cli: ReplyCli, turn: ReplyTurn, finished: boolean): TurnDiff | null {
  const [diff, setDiff] = useState<TurnDiff | null>(null);
  const { at } = turn;
  useEffect(() => {
    setDiff(null);
    if (!finished || !at) return;
    let stale = false;
    const load = async () => {
      const record = recordOf(await recent(cwd), cli, { at } as ReplyTurn);
      if (!record || stale) return;
      const files = await getCheckpointChanges(cwd, record.ref_name, false).catch(() => []);
      if (stale || files.length === 0) return;
      setDiff({
        files: files.length,
        additions: files.reduce((n, f) => n + f.additions, 0),
        deletions: files.reduce((n, f) => n + f.deletions, 0),
      });
    };
    void load();
    // The record is saved a moment after the agent reports that it is done.
    const again = setTimeout(() => void load(), 2500);
    return () => {
      stale = true;
      clearTimeout(again);
    };
  }, [cwd, cli, at, finished]);
  return diff;
}
