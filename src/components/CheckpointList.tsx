import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronIcon, LineIcon } from "./Icons";
import type { CheckpointCompare } from "../lib/fileTabs";
import type { UiLanguage } from "../lib/settings";
import {
  deleteCheckpoint,
  getCheckpointChanges,
  undeleteCheckpoint,
  type ChangedFile,
  type GitCheckpoint,
} from "../lib/tauri";

const UNDO_MS = 10_000;

export interface CheckpointListProps {
  lang: UiLanguage;
  root: string;
  checkpoints: GitCheckpoint[];
  /** Changed files right now: a new list means the comparison with now is out of date. */
  files: ChangedFile[];
  busy: boolean;
  active: (CheckpointCompare & { path: string }) | null;
  onOpen: (path: string, checkpoint: CheckpointCompare) => void;
  onRestore: (cp: GitCheckpoint) => Promise<void>;
  onRestoreFile: (path: string, cp: GitCheckpoint) => Promise<void>;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}

function formatRelativeTime(unixSeconds: number, isKo: boolean): string {
  if (!unixSeconds) return "";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 60) return isKo ? "방금 전" : "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return isKo ? `${mins}분 전` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return isKo ? `${hours}시간 전` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return isKo ? `${days}일 전` : `${days}d ago`;
}

const STATUS_COLOR: Record<string, string> = { A: "text-emerald-400", D: "text-rose-400" };

export function CheckpointList(props: CheckpointListProps) {
  const { lang, root, checkpoints, onChanged, onError } = props;
  const isKo = lang === "ko";
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<{ refName: string; commit: string }[]>([]);
  const timerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const remove = async (cp: GitCheckpoint) => {
    try {
      const commit = await deleteCheckpoint(root, cp.ref_name);
      setDeleted((prev) => [...prev, { refName: cp.ref_name, commit }]);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setDeleted([]), UNDO_MS);
      await onChanged();
    } catch (err) {
      onError(String(err));
    }
  };

  const undo = async () => {
    window.clearTimeout(timerRef.current);
    try {
      for (const d of deleted) await undeleteCheckpoint(root, d.refName, d.commit);
    } catch (err) {
      onError(String(err));
    }
    setDeleted([]);
    await onChanged();
  };

  const shown = checkpoints.filter((cp) => !deleted.some((d) => d.refName === cp.ref_name));

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
        {shown.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-500">
            {isKo ? "저장된 체크포인트가 없습니다." : "No checkpoints saved yet."}
          </div>
        ) : (
          shown.map((cp) => (
            <CheckpointItem
              key={cp.ref_name}
              {...props}
              cp={cp}
              open={openRef === cp.ref_name}
              onToggle={() => setOpenRef((prev) => (prev === cp.ref_name ? null : cp.ref_name))}
              onDelete={() => void remove(cp)}
            />
          ))
        )}
      </div>
      {deleted.length > 0 && (
        <div
          role="status"
          className="shrink-0 px-3 py-2 border-t border-hairline flex items-center justify-between text-xs text-zinc-300"
        >
          {isKo ? `체크포인트 ${deleted.length}개 삭제됨` : `Deleted ${deleted.length}`}
          <button
            type="button"
            onClick={() => void undo()}
            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition"
          >
            {isKo ? "삭제 취소" : "Undo"}
          </button>
        </div>
      )}
    </>
  );
}

function CheckpointItem({
  lang,
  root,
  files,
  busy,
  active,
  onOpen,
  onRestore,
  onRestoreFile,
  cp,
  open,
  onToggle,
  onDelete,
}: CheckpointListProps & {
  cp: GitCheckpoint;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const isKo = lang === "ko";
  const [since, setSince] = useState(false);
  const [changes, setChanges] = useState<ChangedFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "" asks about the whole checkpoint, a path about that file. */
  const [confirming, setConfirming] = useState<string | null>(null);

  const refName = cp.ref_name;
  const load = useCallback(() => {
    let cancelled = false;
    getCheckpointChanges(root, refName, since)
      .then((list) => {
        if (cancelled) return;
        setChanges(list);
        setError(null);
      })
      .catch((err) => !cancelled && setError(String(err)));
    return () => {
      cancelled = true;
    };
  }, [root, refName, since]);

  // What the checkpoint had changed never changes; the difference from now does.
  const nowKey = since ? files : null;
  useEffect(() => (open ? load() : undefined), [open, load, nowKey]);

  const show = (next: boolean) => {
    if (next !== since) setChanges(null);
    setSince(next);
    setConfirming(null);
  };

  const confirmBox = (text: string, run: () => Promise<void>) => (
    <div className="mt-1 mb-1.5 p-2 rounded-lg bg-amber-950/50 text-[11px] text-amber-200 space-y-1.5">
      <p>{text}</p>
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => setConfirming(null)}
          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
        >
          {isKo ? "취소" : "Cancel"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run().then(() => {
              setConfirming(null);
              load();
            })
          }
          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition"
        >
          {isKo ? "되돌리기" : "Restore"}
        </button>
      </div>
    </div>
  );

  return (
    <div className={`rounded-lg ${open ? "bg-zinc-800/40" : ""}`}>
      <div className="group flex items-center rounded-lg hover:bg-zinc-800/50 transition">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          title={isKo ? `${cp.label}\n바뀐 파일 보기` : `${cp.label}\nShow changed files`}
          className="flex-1 min-w-0 flex items-center gap-2 pl-2 py-1.5 text-left"
        >
          <ChevronIcon open={open} />
          <span className="min-w-0">
            <span className="block text-xs text-zinc-200 truncate">{cp.label}</span>
            <span className="block text-[11px] text-zinc-500">{formatRelativeTime(cp.created_at, isKo)}</span>
          </span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          aria-label={isKo ? `${cp.label} 삭제` : `Delete ${cp.label}`}
          title={isKo ? "체크포인트 삭제 (파일은 그대로)" : "Delete checkpoint (files stay as they are)"}
          className="reynr-icon-btn shrink-0"
        >
          <LineIcon name="trash" />
        </button>
      </div>

      {open && (
        <div className="px-2 pb-2 space-y-1.5">
          <div className="flex rounded-lg bg-zinc-800 p-0.5 text-[11px]" role="group">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={since === v}
                onClick={() => show(v)}
                title={
                  v
                    ? isKo
                      ? "이 시점과 지금 파일의 차이"
                      : "Difference between this checkpoint and now"
                    : isKo
                      ? "체크포인트를 저장할 때 마지막 커밋에서 바뀌어 있던 내용"
                      : "What had changed since the last commit when it was saved"
                }
                className={`flex-1 px-2 py-0.5 rounded-md transition ${
                  since === v ? "bg-zinc-950 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {v ? (isKo ? "지금과 비교" : "Compared with now") : isKo ? "저장 당시 변경" : "Changes when saved"}
              </button>
            ))}
          </div>

          {error ? (
            <p className="px-1 py-1 text-[11px] text-rose-300">{error}</p>
          ) : !changes ? (
            <p className="px-1 py-1 text-[11px] text-zinc-500">{isKo ? "불러오는 중…" : "Loading…"}</p>
          ) : changes.length === 0 ? (
            <p className="px-1 py-1 text-[11px] text-zinc-500">
              {since
                ? isKo
                  ? "지금 파일과 똑같습니다."
                  : "Same as the files now."
                : isKo
                  ? "저장할 때 커밋하지 않은 변경이 없었습니다."
                  : "Nothing was uncommitted when it was saved."}
            </p>
          ) : (
            <ul className="max-h-72 overflow-y-auto">
              {changes.map((f) => {
                const slash = f.path.lastIndexOf("/") + 1;
                const on = active?.path === f.path && active.refName === refName && active.since === since;
                return (
                  <li key={f.path}>
                    <div
                      className={`flex items-center rounded-lg text-xs transition ${on ? "bg-zinc-800" : "hover:bg-zinc-800/50"}`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpen(f.path, { refName, label: cp.label, since })}
                        title={isKo ? `${f.path}\n좌우로 비교` : `${f.path}\nCompare side by side`}
                        className="flex-1 min-w-0 flex items-center gap-2 pl-2 py-1.5 text-left"
                      >
                        <span className={`font-mono font-bold shrink-0 ${STATUS_COLOR[f.status] ?? "text-amber-400"}`}>
                          {f.status}
                        </span>
                        <span className="min-w-0 truncate">
                          <span className="text-zinc-200">{f.path.slice(slash)}</span>
                          <span className="ml-1.5 text-[11px] text-zinc-500">{f.path.slice(0, slash)}</span>
                        </span>
                        <span className="ml-auto pr-1 font-mono text-[11px] shrink-0 flex items-center gap-1">
                          {f.additions > 0 && <span className="text-emerald-400">+{f.additions}</span>}
                          {f.deletions > 0 && <span className="text-rose-400">-{f.deletions}</span>}
                        </span>
                      </button>
                      {since && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirming((prev) => (prev === f.path ? null : f.path))}
                          aria-label={isKo ? `${f.path} 이 시점으로 되돌리기` : `Restore ${f.path}`}
                          title={isKo ? "이 파일만 이 시점으로 되돌리기" : "Restore only this file"}
                          className="reynr-icon-btn shrink-0"
                        >
                          <LineIcon name="restore" />
                        </button>
                      )}
                    </div>
                    {confirming === f.path &&
                      confirmBox(
                        f.status === "A"
                          ? isKo
                            ? "이 시점에는 없던 파일이라 삭제됩니다. 지금 상태는 체크포인트에 백업합니다."
                            : "This file didn't exist then, so it will be deleted. A checkpoint is saved first."
                          : isKo
                            ? "이 파일만 이 시점으로 되돌립니다. 지금 상태는 체크포인트에 백업합니다."
                            : "Only this file goes back. A checkpoint is saved first.",
                        () => onRestoreFile(f.path, cp)
                      )}
                  </li>
                );
              })}
            </ul>
          )}

          {confirming === "" ? (
            confirmBox(
              isKo
                ? "위에 보이는 파일을 모두 이 시점으로 되돌립니다. 지금 상태는 체크포인트에 백업합니다."
                : "Every file above goes back to this checkpoint. The current state is backed up first.",
              () => onRestore(cp)
            )
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                // Show what restoring would change before asking.
                show(true);
                setConfirming("");
              }}
              className="w-full py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs text-zinc-200 transition"
            >
              {isKo ? "전체를 이 시점으로 되돌리기" : "Restore everything to this checkpoint"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
