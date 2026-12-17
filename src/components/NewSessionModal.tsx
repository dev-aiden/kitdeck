import { useEffect } from "react";
import type { Project } from "../lib/projects";
import type { DetectedCli } from "../lib/tauri";

export interface NewSessionModalProps {
  open: boolean;
  project: Project | null;
  clis: DetectedCli[];
  onClose: () => void;
  onLaunch: (title: string, command?: string) => void;
}

export function NewSessionModal({
  open,
  project,
  clis,
  onClose,
  onLaunch,
}: NewSessionModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open || !project) return null;

  const claude = clis.find((c) => c.id === "claude");
  const codex = clis.find((c) => c.id === "codex");

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100">새 작업 시작</h2>
            <p className="text-xs text-zinc-400 font-mono truncate mt-0.5">{project.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded"
          >
            ✕
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          <p className="text-xs text-zinc-400">
            명령어를 입력할 필요 없이 원하는 도구를 눌러 바로 실행합니다.
          </p>

          <button
            type="button"
            disabled={!claude?.installed}
            onClick={() => {
              onLaunch("Claude Code", claude?.command ?? "claude");
              onClose();
            }}
            className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-zinc-100">Claude Code</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                설계·구현·리팩토링 에이전트 시작
              </div>
            </div>
            <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
              {claude?.installed ? "추천" : "미설치"}
            </span>
          </button>

          <button
            type="button"
            disabled={!codex?.installed}
            onClick={() => {
              onLaunch("Codex CLI", codex?.command ?? "codex");
              onClose();
            }}
            className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-zinc-100">Codex CLI</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                병렬 테스트·코드 리뷰·보조 에이전트 시작
              </div>
            </div>
            <span className="text-xs text-zinc-400 shrink-0">
              {codex?.installed ? "→" : "미설치"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onLaunch("일반 셸");
              onClose();
            }}
            className="w-full text-left p-3 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:border-blue-500 transition flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-zinc-100">일반 터미널 (Shell)</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Dev 서버 실행이나 직접 명령어 입력용
              </div>
            </div>
            <span className="text-xs text-zinc-400 shrink-0">→</span>
          </button>
        </div>
      </div>
    </div>
  );
}
