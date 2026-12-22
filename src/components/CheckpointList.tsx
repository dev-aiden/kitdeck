import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronIcon, LineIcon, SessionKindIcon } from "./Icons";
import type { CheckpointCompare } from "../lib/fileTabs";
import { displaySessionTitle } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import {
  deleteCheckpoint,
  getCheckpointChanges,
  undeleteCheckpoint,
  type ChangedFile,
  type GitCheckpoint,
  type TurnInfo,
} from "../lib/tauri";

const UNDO_MS = 10_000;

export interface CheckpointListProps {
  lang: UiLanguage;
  root: string;
  /** Null while loading. */
  checkpoints: GitCheckpoint[] | null;
  /** Changed files right now: a new list means the comparison with now is out of date. */
  files: ChangedFile[];
  busy: boolean;
  agentBusy: boolean;
  focus: { refName: string } | null;
  active: (CheckpointCompare & { path: string }) | null;
  onOpen: (path: string, checkpoint: CheckpointCompare) => void;
  /** Returns the files that stand in the way; then nothing was changed. */
  onUndo: (cp: GitCheckpoint, skipConflicts: boolean) => Promise<string[]>;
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

/** The files say more than the task's name, which is the same for every turn. */
export function turnTitle(turn: TurnInfo, isKo: boolean): string {
  const first = turn.names[0]?.split("/").pop() ?? turn.title;
  const more = turn.files - 1;
  const files = more > 0 ? (isKo ? `${first} 외 ${more}개` : `${first} +${more}`) : first;
  return turn.kind === "undo" ? (isKo ? `되돌림: ${files}` : `Undid ${files}`) : files;
}

const STATUS_COLOR: Record<string, string> = { A: "text-emerald-400", D: "text-rose-400" };

export function CheckpointList(props: CheckpointListProps) {
  const { lang, root, checkpoints, focus, onChanged, onError } = props;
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

  // Open what was just saved, so it is clear where it went.
  useEffect(() => {
    if (focus) setOpenRef(focus.refName);
  }, [focus]);

  const shown = checkpoints?.filter((cp) => !deleted.some((d) => d.refName === cp.ref_name));

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
        {!shown ? null : shown.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-500">
            {isKo
              ? "아직 기록이 없습니다. 에이전트가 파일을 바꾸면 자동으로 쌓입니다."
              : "Nothing yet. Files changed by agents are recorded here."}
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
          {isKo ? `기록 ${deleted.length}개 삭제됨` : `Deleted ${deleted.length}`}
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
  agentBusy,
  focus,
  active,
  onOpen,
  onUndo,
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

  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);

  const turn = cp.turn ?? null;
  const name = turn ? turnTitle(turn, isKo) : cp.label;
  const refName = cp.ref_name;
  const focused = focus?.refName === refName;
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [focused, focus]);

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
    setConflicts(null);
  };

  const confirmBox = (text: React.ReactNode, run: () => Promise<void>, action?: string) => (
    <div className="mt-1 mb-1.5 p-2 rounded-lg bg-amber-950/50 text-[11px] text-amber-200 space-y-1.5">
      <div>{text}</div>
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => {
            setConfirming(null);
            setConflicts(null);
          }}
          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
        >
          {isKo ? "취소" : "Cancel"}
        </button>
        <button
          type="button"
          disabled={busy || agentBusy}
          onClick={() =>
            void run().then(() => {
              setConfirming(null);
              load();
            })
          }
          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition"
        >
          {action ?? (isKo ? "되돌리기" : "Restore")}
        </button>
      </div>
    </div>
  );

  return (
    <div ref={rowRef} className={`rounded-lg ${open ? "bg-zinc-800/40" : ""}`}>
      <div className="group flex items-center rounded-lg hover:bg-zinc-800/50 transition">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          title={isKo ? `${name}\n바뀐 파일 보기` : `${name}\nShow changed files`}
          className="flex-1 min-w-0 flex items-center gap-2 pl-2 py-1.5 text-left"
        >
          <ChevronIcon open={open} />
          {turn?.kind === "undo" ? (
            <LineIcon name="restore" className="w-3.5 h-3.5 text-zinc-500" />
          ) : turn ? (
            <SessionKindIcon command={turn.command ?? undefined} title={turn.title} />
          ) : (
            <LineIcon name="flag" className="w-3.5 h-3.5 text-zinc-400" />
          )}
          <span className="min-w-0">
            <span className="block text-xs text-zinc-200 truncate">{name}</span>
            <span className="block text-[11px] text-zinc-500 truncate">
              {formatRelativeTime(cp.created_at, isKo)}
              {turn?.kind === "turn" && ` · ${displaySessionTitle(lang, turn.title)}`}
              {turn?.interrupted && (isKo ? " · 중단됨" : " · interrupted")}
            </span>
          </span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          aria-label={isKo ? `${name} 삭제` : `Delete ${name}`}
          title={isKo ? "기록에서 삭제 (파일은 그대로)" : "Delete from history (files stay as they are)"}
          className={`reynr-icon-btn shrink-0 focus-visible:opacity-100 group-hover:opacity-100 ${open ? "" : "opacity-0"}`}
        >
          <LineIcon name="trash" />
        </button>
      </div>

      {open && (
        <div className="px-2 pb-2 space-y-1.5">
          {turn && turn.together.length > 0 && (
            <p className="px-1 text-[11px] text-amber-200 leading-relaxed">
              {isKo
                ? `같은 폴더에서 함께 일한 작업이 있어 그 변경도 섞여 있습니다: ${turn.together.map((n) => displaySessionTitle(lang, n)).join(", ")}`
                : `Also includes changes of tasks that ran in the same folder: ${turn.together.join(", ")}`}
            </p>
          )}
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
                    : turn
                      ? isKo
                        ? "작업을 시작할 때와 끝났을 때의 차이"
                        : "Difference between the start and the end of the task"
                      : isKo
                      ? "체크포인트를 저장할 때 마지막 커밋에서 바뀌어 있던 내용"
                      : "What had changed since the last commit when it was saved"
                }
                className={`flex-1 px-2 py-0.5 rounded-md transition ${
                  since === v ? "bg-zinc-950 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {v
                  ? isKo
                    ? "지금과 비교"
                    : "Compared with now"
                  : turn
                    ? isKo
                      ? "이 작업의 변경"
                      : "Changes in this task"
                    : isKo
                      ? "저장 당시 변경"
                      : "Changes when saved"}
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
                        onClick={() => onOpen(f.path, { refName, label: name, since, turn: turn !== null })}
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

          {turn && !since ? (
            conflicts ? (
              confirmBox(
                <>
                  {isKo
                    ? "아래 파일은 그 뒤에 같은 곳이 또 바뀌었습니다. 이 파일은 두고 나머지만 되돌릴까요?"
                    : "These files changed again in the same place. Leave them and undo the rest?"}
                  <span className="block mt-1 font-mono break-all">{conflicts.join(", ")}</span>
                </>,
                () => onUndo(cp, true).then(() => setConflicts(null)),
                isKo ? "나머지만 되돌리기" : "Undo the rest"
              )
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy || agentBusy}
                  onClick={() => void onUndo(cp, false).then((c) => setConflicts(c.length > 0 ? c : null))}
                  className="w-full py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs text-zinc-200 transition"
                >
                  {turn.kind === "undo"
                    ? isKo
                      ? "되돌리기 취소"
                      : "Reverse this undo"
                    : isKo
                      ? "이 작업만 되돌리기"
                      : "Undo only this task"}
                </button>
                <p className="px-1 text-[11px] text-zinc-500 leading-relaxed">
                  {agentBusy
                    ? isKo
                      ? "에이전트가 이 폴더에서 일하는 동안에는 되돌릴 수 없습니다."
                      : "Not available while an agent works in this folder."
                    : isKo
                      ? "그 뒤에 한 작업은 그대로 둡니다."
                      : "Later work stays as it is."}
                </p>
              </>
            )
          ) : confirming === "" ? (
            confirmBox(
              isKo
                ? "위에 보이는 파일을 모두 이 시점으로 되돌립니다. 지금 상태는 체크포인트에 백업합니다."
                : "Every file above goes back to this checkpoint. The current state is backed up first.",
              () => onRestore(cp)
            )
          ) : (
            <button
              type="button"
              disabled={busy || agentBusy}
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
