export interface CheckConfig {
  command: string;
  /** Run whenever an agent finishes changing files. */
  auto: boolean;
}

export interface CheckState {
  state: "running" | "passed" | "failed" | "stopped";
  command: string;
  at: number;
  output: string;
  code: number | null;
  /** Files changed after it ran. */
  stale: boolean;
}

const PROMPT_OUTPUT = 1500;

/** Output of a command as plain text. */
export function plainOutput(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      .replace(/\r\n/g, "\n")
      .replace(/^.*\r(?!\n)/gm, "")
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
      .trim()
  );
}

/** Whether files read differently than when a check ended. Committing them changes nothing. */
export function contentsChanged(before: Record<string, string>, now: Record<string, string>): boolean {
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].some((path) => before[path] !== now[path]);
}

/** Ask an agent to fix a failed check. One line, so that typing it never submits half of it. */
export function formatCheckPrompt({ command, code, output }: CheckState): string {
  const text = output.replace(/\s+/g, " ").trim();
  const tail = text.length > PROMPT_OUTPUT ? `…${text.slice(-PROMPT_OUTPUT)}` : text;
  return `\`${command}\` failed${code === null ? "" : ` with exit code ${code}`}. Find the cause and fix it, then run it again.${tail ? ` End of its output: ${tail}` : ""}`;
}
