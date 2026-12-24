import { AGENT_CLIS, type CliId } from "./clis";
import { tr } from "./i18n";
import type { UiLanguage } from "./settings";
import { saveJson } from "./storage";
import type { DetectedCli } from "./tauri";

/** A kind of work, with the CLI and the model that do it. */
export interface Role {
  id: string;
  name: string;
  cli: CliId;
  /** Empty for the CLI's own default. */
  model: string;
  effort: string;
}

/** The role cross-review uses. */
export const REVIEW_ROLE = "review";
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** Aliases Claude Code documents for the latest model of each kind. Other CLIs list their own. */
export const CLAUDE_MODELS = ["fable", "opus", "sonnet", "haiku"];

const ROLES_KEY = "reynr.roles.v1";

/** Model names go on a command line. */
export const isModelName = (model: string) => model === "" || /^[A-Za-z0-9][\w.:/@[\]-]*$/.test(model);

/** Roles until the user changes one, with CLIs that are installed. */
export function defaultRoles(lang: UiLanguage, clis: DetectedCli[]): Role[] {
  const has = (id: CliId) => clis.some((c) => c.id === id && c.installed);
  const first = AGENT_CLIS.find((c) => has(c.id))?.id ?? "claude";
  const claude = (model: string) => (has("claude") ? { cli: "claude" as const, model } : { cli: first, model: "" });
  return [
    { id: "plan", name: tr(lang, "계획", "Plan"), ...claude("opus"), effort: "" },
    { id: "build", name: tr(lang, "구현", "Build"), cli: first, model: "", effort: "" },
    { id: REVIEW_ROLE, name: tr(lang, "리뷰", "Review"), cli: has("codex") ? "codex" : first, model: "", effort: "" },
    { id: "quick", name: tr(lang, "빠른 일", "Quick"), ...claude("haiku"), effort: "" },
  ];
}

/** The user's own roles, or null while they use the defaults. */
export function loadRoles(): Role[] | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ROLES_KEY) ?? "null");
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (r): r is Role =>
        [r?.id, r?.name, r?.model, r?.effort].every((v) => typeof v === "string") &&
        AGENT_CLIS.some((c) => c.id === r.cli)
    );
  } catch {
    return null;
  }
}

export const saveRoles = (roles: Role[] | null) => saveJson(ROLES_KEY, roles);

/** Roles that can start now: named, with an installed CLI and a model name that can be passed on. */
export function usableRoles(roles: Role[], clis: DetectedCli[]): Role[] {
  return roles.filter(
    (r) => r.name.trim() && isModelName(r.model) && clis.some((c) => c.id === r.cli && c.installed)
  );
}

/** Options the CLIs document for choosing a model and how long it thinks. */
export function modelArgs({ cli, model, effort }: Pick<Role, "cli" | "model" | "effort">): string[] {
  const args = model ? [cli === "codex" ? "-m" : "--model", model] : [];
  if (!effort) return args;
  if (cli === "claude") return [...args, "--effort", effort];
  if (cli === "omp") return [...args, "--thinking", effort];
  if (cli === "copilot") return [...args, "--reasoning-effort", effort];
  return [...args, "-c", `model_reasoning_effort=${effort}`];
}

/** e.g. "Claude Code · opus · high" */
export function roleSummary(role: Role): string {
  const cli = AGENT_CLIS.find((c) => c.id === role.cli)?.name;
  return [cli, role.model, role.effort].filter(Boolean).join(" · ");
}
