import { useCallback, useEffect, useRef, useState } from "react";
import { LineIcon } from "./Icons";
import type { Project } from "../lib/projects";
import {
  formatCrossReviewPrompt,
  formatReviewNotesPrompt,
} from "../lib/review";
import {
  commitAndPushGit,
  createGhPr,
  createGitCheckpoint,
  fetchGhPrComments,
  getGhPrStatus,
  getGitStatus,
  initGitRepo,
  listGitCheckpoints,
  openExternalUrl,
  restoreGitCheckpoint,
  revertGitFile,
  type ChangedFile,
  type GhPrStatus,
  type GitCheckpoint,
} from "../lib/tauri";

import type { UiLanguage } from "../lib/settings";
import { useReviewNotes } from "../lib/useReviewNotes";

export interface GitSafetyPanelProps {
  lang?: UiLanguage;
  project: Project | null;
  refreshTrigger: number;
  hasActiveSession?: boolean;
  crossReviewTargetLabel?: string | null;
  onSendFeedback?: (prompt: string) => void;
  onCrossReview?: (prompt: string) => void;
  onBranchDetected?: (projectId: string, isGitRepo: boolean, branch: string | null) => void;
  onChangedCount?: (count: number) => void;
  onNotice?: (title: string, body: string) => void;
  /** File shown in the centre, highlighted in the list. */
  activePath: string | null;
  onOpenDiff: (path: string, line?: number) => void;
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

function filesSignature(list: ChangedFile[]): string {
  return list.map((f) => `${f.status}:${f.path}:${f.additions}:${f.deletions}`).join("|");
}

export function GitSafetyPanel({
  lang = "ko",
  project,
  refreshTrigger,
  hasActiveSession = false,
  crossReviewTargetLabel = null,
  onSendFeedback,
  onCrossReview,
  onBranchDetected,
  onChangedCount,
  onNotice,
  activePath,
  onOpenDiff,
}: GitSafetyPanelProps) {
  const isKo = lang === "ko";
  const [tab, setTab] = useState<"changes" | "checkpoints">("changes");
  const [isRepo, setIsRepo] = useState<boolean>(true);
  const [files, setFiles] = useState<ChangedFile[]>([]);
  const [confirmRevertPath, setConfirmRevertPath] = useState<string | null>(null);

  const [checkpoints, setCheckpoints] = useState<GitCheckpoint[]>([]);
  const [cpLabel, setCpLabel] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [confirmRestoreRef, setConfirmRestoreRef] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ghStatus, setGhStatus] = useState<GhPrStatus | null>(null);
  const [ghBusy, setGhBusy] = useState<boolean>(false);
  const [commitMsg, setCommitMsg] = useState<string>("");
  const [commitBusy, setCommitBusy] = useState<boolean>(false);

  // Keep callback props in refs so re-renders of App never re-trigger polling effects.
  const onBranchRef = useRef(onBranchDetected);
  const onCountRef = useRef(onChangedCount);
  const onNoticeRef = useRef(onNotice);
  onBranchRef.current = onBranchDetected;
  onCountRef.current = onChangedCount;
  onNoticeRef.current = onNotice;

  const projectId = project?.id ?? null;
  const projectPath = project?.path ?? null;
  const projectBranch = project?.branch ?? null;
  const projectName = project?.name ?? "";
  const [notes, updateNotes] = useReviewNotes(projectPath);

  useEffect(() => {
    if (!projectPath || !isRepo) {
      setGhStatus(null);
      return;
    }
    let cancelled = false;
    void getGhPrStatus(projectPath)
      .then((st) => {
        if (!cancelled) setGhStatus(st);
      })
      .catch(() => {
        if (!cancelled) setGhStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectPath, projectBranch, isRepo]);

  const inFlightRef = useRef(false);
  const lastFilesSigRef = useRef("");

  const refreshAll = useCallback(async () => {
    if (!projectId || !projectPath || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      setErrorMsg(null);
      const summary = await getGitStatus(projectPath);
      setIsRepo(summary.is_repo);
      onBranchRef.current?.(projectId, summary.is_repo, summary.branch);
      onCountRef.current?.(summary.files.length);

      const nextSig = filesSignature(summary.files);
      if (nextSig !== lastFilesSigRef.current) {
        lastFilesSigRef.current = nextSig;
        setFiles(summary.files);
      }

      if (summary.is_repo) {
        const cps = await listGitCheckpoints(projectPath);
        setCheckpoints(cps);
      } else {
        setCheckpoints([]);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      inFlightRef.current = false;
    }
  }, [projectId, projectPath]);

  // Initial load + gentle 5s polling (paused when window is unfocused)
  useEffect(() => {
    lastFilesSigRef.current = "";
    setConfirmRevertPath(null);
    if (!projectId || !projectPath) {
      setFiles([]);
      setCheckpoints([]);
      onCountRef.current?.(0);
      return;
    }
    void refreshAll();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && !document.hasFocus()) return;
      void refreshAll();
    }, 5000);
    return () => clearInterval(timer);
  }, [projectId, projectPath, refreshTrigger, refreshAll]);

  const handleInitGit = async () => {
    if (!projectPath) return;
    setBusy(true);
    try {
      await initGitRepo(projectPath);
      onNoticeRef.current?.(
        isKo ? "Git 저장소 초기화 완료" : "Git repository initialized",
        isKo
          ? `${projectName}에서 변경 추적과 체크포인트를 사용할 수 있습니다.`
          : `Change tracking and checkpoints are now available in ${projectName}.`
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCheckpoint = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!projectPath) return;
    setBusy(true);
    try {
      const created = await createGitCheckpoint(projectPath, cpLabel.trim() || undefined);
      setCpLabel("");
      setTab("checkpoints");
      onNoticeRef.current?.(isKo ? "Git 체크포인트 저장됨" : "Git checkpoint saved", `"${created.label}" (${created.commit})`);
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRevertFile = async (path: string) => {
    if (!projectPath) return;
    setBusy(true);
    try {
      await revertGitFile(projectPath, path);
      setConfirmRevertPath(null);
      onNoticeRef.current?.(
        isKo ? "마지막 커밋 상태로 되돌림" : "Reverted to the last commit",
        isKo
          ? `${path} · 직전 상태는 체크포인트에 백업했습니다.`
          : `${path} · The previous state was saved as a checkpoint.`
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (cp: GitCheckpoint) => {
    if (!projectPath) return;
    setBusy(true);
    try {
      await restoreGitCheckpoint(projectPath, cp.ref_name);
      setConfirmRestoreRef(null);
      onNoticeRef.current?.(
        isKo ? "체크포인트 복구 완료" : "Checkpoint restored",
        isKo
          ? `"${cp.label}" 시점으로 되돌렸습니다. 직전 상태는 자동 백업되었습니다.`
          : `Restored to "${cp.label}". The previous state was backed up automatically.`
      );
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!project) {
    return (
      <div className="flex-1 p-4 flex items-center justify-center text-center">
        <p className="text-xs text-zinc-500 leading-relaxed">
          {isKo
            ? "프로젝트를 선택하면 실시간 변경 파일과 Git 체크포인트가 여기에 표시됩니다."
            : "Select a project to inspect live changed files and Git checkpoints."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Panel Header Tabs */}
      <div className="h-9 shrink-0 px-2 border-b border-hairline flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("changes")}
            className={`px-2 py-1 rounded text-xs transition ${
              tab === "changes"
                ? "bg-zinc-800 text-zinc-100 font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {isKo ? `변경 파일 (${files.length})` : `Changes (${files.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab("checkpoints")}
            className={`px-2 py-1 rounded text-xs transition ${
              tab === "checkpoints"
                ? "bg-zinc-800 text-zinc-100 font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {isKo ? `체크포인트 (${checkpoints.length})` : `Checkpoints (${checkpoints.length})`}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 bg-rose-950/50 border-b border-rose-800/60 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {!isRepo ? (
        <div className="flex-1 p-4 flex flex-col items-center justify-center text-center space-y-3">
          <div className="text-xs font-semibold text-zinc-200">
            {isKo ? "Git 저장소가 아닙니다" : "Not a Git repository"}
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {isKo
              ? "Git을 초기화하면 AI가 바꾼 파일을 바로 비교하고, 원클릭 체크포인트로 안전하게 되돌릴 수 있습니다."
              : "Initialize Git to compare AI edits live and roll back safely with one-click checkpoints."}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInitGit()}
            className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition"
          >
            {isKo ? "Git 시작하기 (git init)" : "Initialize Git (git init)"}
          </button>
        </div>
      ) : tab === "changes" ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Changed files list */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
            {files.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                {isKo ? "변경된 파일이 없습니다." : "No changed files."}
              </div>
            ) : (
              files.map((f) => {
                const statusColor =
                  f.status === "A"
                    ? "text-emerald-400"
                    : f.status === "D"
                      ? "text-rose-400"
                      : "text-amber-400";
                const isFolder = f.path.endsWith("/");
                const slash = f.path.lastIndexOf("/", f.path.length - 2) + 1;
                return (
                  <div key={f.path}>
                    <div
                      className={`group flex items-center rounded-lg text-xs transition ${
                        f.path === activePath ? "bg-zinc-800" : "hover:bg-zinc-800/50"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isFolder}
                        onClick={() => onOpenDiff(f.path)}
                        className="flex-1 min-w-0 flex items-center gap-2 pl-2 py-1.5 text-left"
                        title={
                          isFolder
                            ? isKo
                              ? `${f.path} (파일이 많은 새 폴더)`
                              : `${f.path} (new folder with many files)`
                            : isKo
                              ? `${f.path}\n이전 내용과 나란히 비교`
                              : `${f.path}\nCompare with the last commit`
                        }
                      >
                        <span className={`font-mono font-bold shrink-0 ${statusColor}`}>{f.status}</span>
                        <span className="min-w-0 truncate">
                          <span className="text-zinc-200">{f.path.slice(slash)}</span>
                          <span className="ml-1.5 text-[11px] text-zinc-500">{f.path.slice(0, slash)}</span>
                        </span>
                        <span className="ml-auto pr-1 font-mono text-[11px] shrink-0 flex items-center gap-1">
                          {f.additions > 0 && <span className="text-emerald-400">+{f.additions}</span>}
                          {f.deletions > 0 && <span className="text-rose-400">-{f.deletions}</span>}
                        </span>
                      </button>
                      {!isFolder && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setConfirmRevertPath((prev) => (prev === f.path ? null : f.path))
                          }
                          aria-label={isKo ? `${f.path} 되돌리기` : `Revert ${f.path}`}
                          title={isKo ? "마지막 커밋 상태로 되돌리기" : "Revert to the last commit"}
                          className="reynr-icon-btn shrink-0"
                        >
                          <LineIcon name="restore" />
                        </button>
                      )}
                    </div>
                    {confirmRevertPath === f.path && (
                      <div className="mt-1 mb-1.5 p-2 rounded-lg bg-amber-950/50 text-[11px] text-amber-200 space-y-1.5">
                        <p>
                          {f.status === "A"
                            ? isKo
                              ? "마지막 커밋에 없는 새 파일이라 삭제됩니다. 지금 상태는 체크포인트에 백업합니다."
                              : "The last commit doesn't have this file, so it will be deleted. A checkpoint is saved first."
                            : isKo
                              ? "이 파일만 마지막 커밋 상태로 되돌립니다. 지금 상태는 체크포인트에 백업합니다."
                              : "Only this file goes back to the last commit. A checkpoint is saved first."}
                        </p>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmRevertPath(null)}
                            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                          >
                            {isKo ? "취소" : "Cancel"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRevertFile(f.path)}
                            className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition"
                          >
                            {f.status === "A" ? (isKo ? "삭제" : "Delete") : isKo ? "되돌리기" : "Revert"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

            {/* Collected review notes */}
            {notes.length > 0 && onSendFeedback && (
              <section className="p-2.5 border-t border-hairline space-y-1.5">
                <ul className="max-h-28 overflow-y-auto space-y-1">
                  {notes.map((n) => (
                    <li key={n.id} className="flex items-start gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenDiff(n.filePath, n.lineText?.startsWith("- ") ? undefined : (n.line ?? undefined))}
                        className="flex-1 min-w-0 text-left"
                        title={n.lineText ?? n.filePath}
                      >
                        <span className="block font-mono text-[11px] text-blue-300 truncate">
                          {n.filePath}
                          {n.line === null ? "" : `:${n.line}`}
                        </span>
                        <span className="block text-zinc-200 truncate">{n.comment}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateNotes((prev) => prev.filter((o) => o.id !== n.id))}
                        aria-label={isKo ? "의견 삭제" : "Delete comment"}
                        className="text-zinc-500 hover:text-rose-400 shrink-0"
                      >
                        <LineIcon name="close" />
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={!hasActiveSession}
                  onClick={() => {
                    onSendFeedback(formatReviewNotesPrompt(notes));
                    updateNotes(() => []);
                  }}
                  className="w-full px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-xs font-medium text-white transition"
                >
                  {hasActiveSession
                    ? isKo
                      ? `의견 ${notes.length}개 에이전트에게 보내기`
                      : `Send ${notes.length} comment${notes.length > 1 ? "s" : ""} to agent`
                    : isKo
                      ? "보내려면 작업을 먼저 시작하세요"
                      : "Start a task to send"}
                </button>
              </section>
            )}

          {/* Footer Quick Actions: Commit & Push + GitHub PR + Cross-review + Checkpoint */}
          <div className="p-2.5 border-t border-hairline space-y-1.5">
            {files.length > 0 && projectPath && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const msg = commitMsg.trim();
                  if (!msg || commitBusy) return;
                  setCommitBusy(true);
                  setErrorMsg(null);
                  void commitAndPushGit(projectPath, msg, false)
                    .then((res) => {
                      setCommitMsg("");
                      onNoticeRef.current?.(isKo ? "Git 커밋 완료" : "Git Commit Done", res);
                      return refreshAll();
                    })
                    .catch((err) => setErrorMsg(String(err)))
                    .finally(() => setCommitBusy(false));
                }}
                className="space-y-1.5 pb-1.5 border-b border-hairline"
              >
                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder={isKo ? "커밋 메시지 입력…" : "Commit message…"}
                  className="w-full px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="submit"
                    disabled={commitBusy || !commitMsg.trim()}
                    className="py-1 px-2 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-zinc-200 transition"
                  >
                    {commitBusy ? (isKo ? "처리 중…" : "Working…") : isKo ? "커밋" : "Commit"}
                  </button>
                  <button
                    type="button"
                    disabled={commitBusy || !commitMsg.trim()}
                    onClick={() => {
                      const msg = commitMsg.trim();
                      if (!msg || commitBusy) return;
                      setCommitBusy(true);
                      setErrorMsg(null);
                      void commitAndPushGit(projectPath, msg, true)
                        .then((res) => {
                          setCommitMsg("");
                          onNoticeRef.current?.(
                            isKo ? "Git 커밋·푸시 완료" : "Committed & Pushed",
                            res
                          );
                          return refreshAll();
                        })
                        .catch((err) => setErrorMsg(String(err)))
                        .finally(() => setCommitBusy(false));
                    }}
                    className="py-1 px-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white transition"
                  >
                    {commitBusy
                      ? isKo
                        ? "처리 중…"
                        : "Working…"
                      : isKo
                        ? "커밋 & 푸시"
                        : "Commit & Push"}
                  </button>
                </div>
              </form>
            )}
            {ghStatus?.installed && ghStatus.authenticated && projectPath && (
              ghStatus.pr ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(ghStatus.pr!.url)}
                    className="px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs text-emerald-300 font-mono shrink-0 transition"
                    title={ghStatus.pr.title}
                  >
                    PR #{ghStatus.pr.number}
                  </button>
                  {hasActiveSession && onSendFeedback && (
                    <button
                      type="button"
                      disabled={ghBusy}
                      onClick={() => {
                        setGhBusy(true);
                        setErrorMsg(null);
                        void fetchGhPrComments(projectPath)
                          .then((prompt) => {
                            onSendFeedback(prompt);
                          })
                          .catch((err) => setErrorMsg(String(err)))
                          .finally(() => setGhBusy(false));
                      }}
                      className="flex-1 py-1.5 px-2.5 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-45 text-xs font-medium text-zinc-200 truncate transition"
                      title={
                        isKo
                          ? "PR 리뷰 코멘트를 불러와 현재 활성 에이전트에게 바로 전달합니다"
                          : "Fetch PR review comments and send to active agent"
                      }
                    >
                      {ghBusy
                        ? isKo
                          ? "불러오는 중…"
                          : "Loading…"
                        : isKo
                          ? "PR 리뷰를 에이전트에게"
                          : "Send PR comments to agent"}
                    </button>
                  )}
                </div>
              ) : projectBranch && projectBranch !== "main" && projectBranch !== "master" ? (
                <button
                  type="button"
                  disabled={ghBusy}
                  onClick={() => {
                    setGhBusy(true);
                    setErrorMsg(null);
                    void createGhPr(projectPath)
                      .then((url) => {
                        onNoticeRef.current?.(
                          isKo ? "GitHub PR 생성됨" : "GitHub PR Created",
                          url || projectBranch
                        );
                        if (url) void openExternalUrl(url);
                        return getGhPrStatus(projectPath).then(setGhStatus);
                      })
                      .catch((err) => setErrorMsg(String(err)))
                      .finally(() => setGhBusy(false));
                  }}
                  className="w-full py-1.5 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-45 text-xs font-medium text-zinc-200 transition"
                >
                  {ghBusy
                    ? isKo
                      ? "PR 생성 중…"
                      : "Creating PR…"
                    : isKo
                      ? `${projectBranch} 브랜치 PR 만들기 (gh)`
                      : `Create PR for ${projectBranch} (gh)`}
                </button>
              ) : null
            )}
            {files.length > 0 && crossReviewTargetLabel && onCrossReview && (
              <button
                type="button"
                onClick={() => onCrossReview(formatCrossReviewPrompt(files))}
                className="w-full py-1.5 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition"
              >
                {isKo
                  ? `${crossReviewTargetLabel}로 교차 리뷰`
                  : `Cross-review with ${crossReviewTargetLabel}`}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateCheckpoint()}
              className="w-full py-1.5 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-200 transition"
            >
              {isKo ? "지금 상태 체크포인트 저장" : "Save Git Checkpoint"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Create checkpoint form */}
          <form
            onSubmit={(e) => void handleCreateCheckpoint(e)}
            className="p-3 border-b border-hairline space-y-2"
          >
            <div className="text-xs text-zinc-400">
              {isKo
                ? "커밋 기록을 건드리지 않고 현재 폴더 상태를 안전하게 스냅샷으로 남깁니다."
                : "Capture a safe non-destructive snapshot without touching Git commit history."}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={cpLabel}
                onChange={(e) => setCpLabel(e.target.value)}
                placeholder={isKo ? "메모 (예: 결제 화면 작업 전)" : "Note (e.g. before checkout UI)"}
                className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white shrink-0 transition"
              >
                {isKo ? "저장" : "Save"}
              </button>
            </div>
          </form>

          {/* Checkpoints List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {checkpoints.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                {isKo ? "저장된 체크포인트가 없습니다." : "No checkpoints saved yet."}
              </div>
            ) : (
              checkpoints.map((cp) => {
                const confirming = confirmRestoreRef === cp.ref_name;
                return (
                  <div
                    key={cp.ref_name}
                    className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 space-y-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">{cp.label}</div>
                      <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                        {formatRelativeTime(cp.created_at, isKo)} · {cp.commit}
                      </div>
                    </div>

                    {confirming ? (
                      <div className="space-y-1.5 pt-1 border-t border-zinc-800">
                        <p className="text-[11px] text-amber-300">
                          {isKo
                            ? "현재 상태는 자동 백업된 뒤 이 시점으로 되돌립니다. 진행할까요?"
                            : "Current state will be backed up automatically before restoring. Continue?"}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRestore(cp)}
                            className="flex-1 py-1 rounded bg-amber-600 hover:bg-amber-500 text-xs font-medium text-white transition"
                          >
                            {isKo ? "복구 실행" : "Restore"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreRef(null)}
                            className="flex-1 py-1 rounded border border-zinc-700 text-xs text-zinc-300 hover:bg-zinc-800 transition"
                          >
                            {isKo ? "취소" : "Cancel"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmRestoreRef(cp.ref_name)}
                        className="w-full py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 transition"
                      >
                        {isKo ? "이 시점으로 되돌리기" : "Restore this checkpoint"}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
