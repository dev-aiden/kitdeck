import { useEffect, useState } from "react";
import { LineIcon } from "./Icons";
import { formatCheckPrompt, type CheckConfig, type CheckState } from "../lib/checks";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { stopCheck } from "../lib/tauri";

export interface CheckRowProps {
  lang: UiLanguage;
  root: string;
  config: CheckConfig | null;
  result: CheckState | null;
  onConfig: (config: CheckConfig | null) => void;
  onRun: (command: string) => void;
  /** Null when no agent is open to send it to. */
  onSend: ((prompt: string) => void) | null;
}

/** The project's test command: how it last ended, and a button to run it. */
export function CheckRow({ lang, root, config, result, onConfig, onRun, onSend }: CheckRowProps) {
  const [editing, setEditing] = useState(false);
  const [command, setCommand] = useState("");
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setEditing(false);
    setOpen(false);
  }, [root]);

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfig(command.trim() ? { command: command.trim(), auto } : null);
          setEditing(false);
        }}
        className="space-y-2 pb-1"
      >
        <input
          autoFocus
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && setEditing(false)}
          aria-label={tr(lang, "검사 명령", "Check command")}
          placeholder="npm test"
          className="reynr-input w-full font-mono"
        />
        <div className="flex items-center gap-1.5">
          <label className="flex-1 flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="w-3.5 h-3.5 accent-blue-500" />
            {tr(lang, "작업이 끝날 때마다 실행", "Run after every task")}
          </label>
          <button type="button" onClick={() => setEditing(false)} className="reynr-btn">
            {tr(lang, "취소", "Cancel")}
          </button>
          <button type="submit" className="reynr-btn-soft">
            {tr(lang, "저장", "Save")}
          </button>
        </div>
      </form>
    );
  }

  const edit = () => {
    setCommand(config?.command ?? "");
    setAuto(config?.auto ?? false);
    setEditing(true);
  };
  if (!config) {
    return (
      <button type="button" onClick={edit} className="text-xs text-zinc-400 hover:text-zinc-100 transition">
        {tr(lang, "+ 검사 명령 정하기 (예: npm test)", "+ Set a check command (e.g. npm test)")}
      </button>
    );
  }

  const running = result?.state === "running";
  const label = {
    running: tr(lang, "실행 중", "Running"),
    passed: tr(lang, "통과", "Passed"),
    failed: tr(lang, "실패", "Failed"),
    stopped: tr(lang, "멈춤", "Stopped"),
  };
  const color = { running: "text-sky-300", passed: "text-emerald-400", failed: "text-rose-400", stopped: "text-zinc-400" };
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={!result?.output}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          title={result?.output ? tr(lang, "출력 보기", "Show output") : config.command}
          className="flex-1 min-w-0 h-7 flex items-center gap-2 text-left"
        >
          <span className="font-mono text-zinc-200 truncate">{config.command}</span>
          {result && (
            <span role="status" className={`shrink-0 font-medium ${result.stale ? "text-zinc-400" : color[result.state]}`}>
              {label[result.state]}
              {result.stale && tr(lang, " · 이후 파일이 바뀜", " · files changed since")}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => (running ? void stopCheck(root) : onRun(config.command))}
          className="reynr-icon-btn"
          aria-label={running ? tr(lang, "검사 멈추기", "Stop check") : tr(lang, "검사 실행", "Run check")}
          title={running ? tr(lang, "검사 멈추기", "Stop check") : tr(lang, "검사 실행", "Run check")}
        >
          <LineIcon name={running ? "stop" : "play"} />
        </button>
        <button
          type="button"
          onClick={edit}
          className="reynr-icon-btn"
          aria-label={tr(lang, "검사 명령 바꾸기", "Change check command")}
          title={tr(lang, "검사 명령 바꾸기", "Change check command")}
        >
          <LineIcon name="pencil" />
        </button>
      </div>
      {open && result?.output && (
        <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
          {result.output}
        </pre>
      )}
      {result?.state === "failed" && onSend && (
        <button type="button" onClick={() => onSend(formatCheckPrompt(result))} className="reynr-btn-soft w-full mt-1.5">
          {tr(lang, "실패 내용을 에이전트에게 보내기", "Send the failure to the agent")}
        </button>
      )}
    </div>
  );
}
