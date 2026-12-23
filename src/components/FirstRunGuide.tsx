import { useEffect, useState } from "react";
import { LineIcon } from "./Icons";
import { FIRST_RUN_STEPS, firstRunStep, firstRunWork } from "../lib/firstRun";
import { tr } from "../lib/i18n";
import type { Project } from "../lib/projects";
import type { TerminalSession } from "../lib/sessions";
import type { UiLanguage } from "../lib/settings";
import { initGitRepo, listGitCheckpoints, promptSession, type GitCheckpoint } from "../lib/tauri";

const POLL_MS = 2000;

export interface FirstRunGuideProps {
  lang: UiLanguage;
  startedAt: number;
  hasCli: boolean;
  /** Folder the first task runs in. */
  project: Project | null;
  /** The folder has no Git, without which nothing can be undone. */
  needsGit: boolean;
  /** The agent that gets the first instruction. */
  agent: TerminalSession | null;
  /** The welcome screen is showing; it has the buttons of the first two steps. */
  welcome: boolean;
  onInstallCli: () => void;
  onAddFolder: () => void;
  onGitStarted: () => void;
  onNewTask: () => void;
  onShowAgent: () => void;
  onShowTask: (task: GitCheckpoint) => void;
  onEnd: () => void;
}

/** One line above the work that leads from an empty app to the first undo. */
export function FirstRunGuide({
  lang,
  startedAt,
  hasCli,
  project,
  needsGit,
  agent,
  welcome,
  onInstallCli,
  onAddFolder,
  onGitStarted,
  onNewTask,
  onShowAgent,
  onShowTask,
  onEnd,
}: FirstRunGuideProps) {
  const path = project?.path ?? null;
  const [work, setWork] = useState<ReturnType<typeof firstRunWork>>({ task: null, undone: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setWork({ task: null, undone: false });
    if (!path) return;
    let cancelled = false;
    const look = () =>
      void listGitCheckpoints(path).then(
        (entries) => !cancelled && setWork(firstRunWork(entries, startedAt)),
        () => {}
      );
    look();
    const timer = setInterval(look, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [path, startedAt]);

  const step = firstRunStep({
    hasCli,
    hasFolder: project !== null && !needsGit,
    hasTask: work.task !== null,
    undone: work.undone,
  });
  const status = agent?.status;
  useEffect(() => setError(null), [step, status, path]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(String(err));
    }
    setBusy(false);
  };

  const example = tr(
    lang,
    "reynr-hello.md 파일을 새로 만들고 인사말 한 줄을 적어 줘",
    "Create a new file reynr-hello.md with a one-line greeting"
  );

  let text: string;
  let action: { label: string; run: () => void } | null = null;
  if (step === "cli") {
    text = tr(lang, "이미 구독 중인 AI의 CLI를 하나 설치하세요.", "Install the CLI of an AI you already subscribe to.");
    if (!welcome) action = { label: tr(lang, "CLI 설치", "Install a CLI"), run: onInstallCli };
  } else if (step === "folder" && project && needsGit) {
    text = tr(
      lang,
      `${project.name} 폴더에는 Git이 없습니다. 켜야 AI가 바꾼 것을 되돌릴 수 있습니다.`,
      `${project.name} has no Git yet. Turn it on so that changes can be undone.`
    );
    action = {
      label: tr(lang, "Git 시작하기", "Initialize Git"),
      run: () => void run(() => initGitRepo(project.path).then(onGitStarted)),
    };
  } else if (step === "folder") {
    text = tr(lang, "AI에게 맡길 프로젝트 폴더를 고르세요.", "Choose the project folder to work in.");
    if (!welcome) action = { label: tr(lang, "폴더 선택", "Choose folder"), run: onAddFolder };
  } else if (step === "task" && !agent) {
    text = tr(lang, "쓸 AI를 골라 첫 작업을 여세요.", "Pick an AI and open your first task.");
    action = { label: tr(lang, "AI 고르기", "Pick an AI"), run: onNewTask };
  } else if (step === "task" && status === "blocked") {
    text = tr(lang, "AI가 묻고 있습니다. 터미널에서 답하세요.", "The AI is asking something. Answer in the terminal.");
  } else if (step === "task" && status === "working") {
    text = tr(lang, "AI가 일하고 있습니다. 끝나면 다음 단계로 넘어갑니다.", "The AI is working. The next step follows when it is done.");
  } else if (step === "task" && agent) {
    text = tr(
      lang,
      `로그인이나 폴더 확인을 마친 뒤 연습 지시를 보내세요: "${example}"`,
      `After signing in and trusting the folder, send a practice instruction: "${example}"`
    );
    action = {
      label: tr(lang, "보내기", "Send"),
      run: () => {
        onShowAgent();
        void run(() => promptSession(agent.id, example, lang));
      },
    };
  } else if (step === "undo") {
    text = tr(
      lang,
      '이제 되돌려 보세요. 기록에서 "이 작업만 되돌리기"를 누르면 이 작업이 바꾼 것만 사라집니다.',
      'Now take it back. Press "Undo only this task" in History. Only what this task changed goes away.'
    );
    action = { label: tr(lang, "기록 열기", "Open History"), run: () => work.task && onShowTask(work.task) };
  } else {
    text = tr(
      lang,
      "되돌렸습니다. 앞으로 맡기는 일도 모두 기록에 남아 이렇게 되돌릴 수 있습니다.",
      "Undone. Everything you hand over from now on is recorded and can be undone like this."
    );
    action = { label: tr(lang, "마치기", "Finish"), run: onEnd };
  }

  const names = {
    cli: tr(lang, "AI 준비", "Set up an AI"),
    folder: tr(lang, "폴더 선택", "Choose a folder"),
    task: tr(lang, "첫 작업", "First task"),
    undo: tr(lang, "되돌려 보기", "Undo it"),
  };
  const at = step === "done" ? FIRST_RUN_STEPS.length : FIRST_RUN_STEPS.indexOf(step);

  return (
    <section
      data-first-run={step}
      aria-label={tr(lang, "첫 실행 안내", "Getting started")}
      className="@container shrink-0 px-3.5 pt-2.5 pb-3 bg-zinc-800/40 space-y-2"
    >
      <div className="flex items-center gap-3">
        <ol className="flex-1 min-w-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {FIRST_RUN_STEPS.map((id, i) => (
            <li
              key={id}
              aria-current={i === at ? "step" : undefined}
              className={`flex items-center gap-1.5 ${i === at ? "font-semibold text-zinc-100" : "text-zinc-400"}`}
            >
              {i < at ? (
                <LineIcon name="check" className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <span className="font-mono">{i + 1}</span>
              )}
              {/* A narrow pane names only the step to do now. */}
              <span className={i === at ? undefined : "sr-only @md:not-sr-only"}>{names[id]}</span>
              {i < at && <span className="sr-only">{tr(lang, "완료", "done")}</span>}
            </li>
          ))}
        </ol>
        {step !== "done" && (
          <button
            type="button"
            onClick={onEnd}
            title={tr(lang, "명령 찾기에서 다시 열 수 있습니다", "You can open it again from the command palette")}
            className="shrink-0 text-xs text-zinc-400 hover:text-zinc-100 transition"
          >
            {tr(lang, "건너뛰기", "Skip")}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p role="status" className="grow basis-60 min-w-0 text-[13px] text-zinc-200 leading-relaxed break-words">
          {text}
          {error && <span className="block text-xs text-amber-300">{error}</span>}
        </p>
        {action && (
          <button type="button" disabled={busy} onClick={action.run} className="reynr-btn-primary reynr-btn-small shrink-0">
            {action.label}
          </button>
        )}
      </div>
    </section>
  );
}
