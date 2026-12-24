import type { UiLanguage } from "./settings";
import type { DetectedCli } from "./tauri";

export type CliId = DetectedCli["id"];

/** The AI coding CLIs Reynr starts. Detection is in `src-tauri/src/cli.rs`. */
export const AGENT_CLIS: {
  id: CliId;
  name: string;
  short: string;
  install: string;
  docs: string;
  desc: Record<UiLanguage, string>;
}[] = [
  {
    id: "claude",
    name: "Claude Code",
    short: "Claude",
    install: "npm i -g @anthropic-ai/claude-code",
    docs: "https://code.claude.com/docs/en/overview",
    desc: { ko: "Anthropic의 코딩 에이전트", en: "Anthropic's coding agent" },
  },
  {
    id: "codex",
    name: "Codex CLI",
    short: "Codex",
    install: "npm i -g @openai/codex",
    docs: "https://github.com/openai/codex",
    desc: { ko: "OpenAI의 코딩 에이전트", en: "OpenAI's coding agent" },
  },
  {
    id: "copilot",
    name: "Copilot CLI",
    short: "Copilot",
    install: "npm i -g @github/copilot",
    docs: "https://github.com/github/copilot-cli",
    desc: { ko: "GitHub의 코딩 에이전트", en: "GitHub's coding agent" },
  },
  {
    id: "omp",
    name: "omp",
    short: "omp",
    install: "curl -fsSL https://omp.sh/install | sh",
    docs: "https://github.com/can1357/oh-my-pi",
    desc: { ko: "여러 회사의 모델을 쓰는 오픈소스 코딩 에이전트", en: "Open source coding agent for models of many companies" },
  },
];

/** PowerShell may refuse npm's script but not its .cmd. */
export function installCommand(id: CliId, windows: boolean): string {
  if (id === "omp" && windows) return "irm https://omp.sh/install.ps1 | iex";
  const command = AGENT_CLIS.find((c) => c.id === id)!.install;
  return windows ? command.replace(/^npm /, "npm.cmd ") : command;
}

/** The CLI's own way to continue a session from a phone or browser, or null without one. */
export function remoteCommand(cli: string | null): { command: string; via: string } | null {
  if (cli === "claude") return { command: "/remote-control", via: "Anthropic" };
  if (cli === "copilot") return { command: "/remote", via: "GitHub" };
  return null;
}
