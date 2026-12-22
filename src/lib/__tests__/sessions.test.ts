import { describe, expect, it } from "vitest";
import {
  QUICK_CHAT_PROJECT_ID,
  sessionsFromMetas,
  withResumeArgs,
  type TerminalSession,
} from "../sessions";
import type { SessionMeta } from "../tauri";

const session = (id: string, extra: Partial<TerminalSession> = {}): TerminalSession => ({
  id,
  projectId: "p",
  title: id,
  cwd: "/work/app",
  status: "idle",
  statusMessage: null,
  ...extra,
});

const meta = (id: string, extra: Partial<SessionMeta> = {}): SessionMeta => ({
  session_id: id,
  project_id: "p",
  title: id,
  cwd: "/work/app",
  command: null,
  worktree_path: null,
  worktree_branch: null,
  detected_url: null,
  status: null,
  ...extra,
});

describe("resuming interrupted sessions", () => {
  it("continues the last conversation, or shows the picker when a folder has several", () => {
    const resumed = withResumeArgs(
      [
        session("a", { command: "claude" }),
        session("b", { command: "codex" }),
        session("c", { command: "claude", cwd: "/work/other" }),
        session("d", { command: "npm run dev" }),
      ],
      [session("live", { command: "claude" })]
    );
    expect(resumed.map((s) => s.args)).toEqual([
      ["--resume"],
      ["resume", "--last"],
      ["--continue"],
      [],
    ]);
  });
});

describe("sessionsFromMetas", () => {
  const project = { id: "p", name: "app", path: "/work/app", branch: null, isGitRepo: false };

  it("reuses known projects and adds one per unknown folder", () => {
    const { sessions, newProjects } = sessionsFromMetas(
      [
        meta("1"),
        meta("2", { project_id: "x", cwd: "/work/new" }),
        meta("3", { project_id: "y", cwd: "/work/new/" }),
        meta("4", { project_id: QUICK_CHAT_PROJECT_ID, cwd: "/home/me" }),
      ],
      [project],
      "ko"
    );
    expect(sessions.map((s) => s.projectId)).toEqual(["p", "x", "x", QUICK_CHAT_PROJECT_ID]);
    expect(newProjects.map((p) => p.name)).toEqual(["new"]);
  });
});
