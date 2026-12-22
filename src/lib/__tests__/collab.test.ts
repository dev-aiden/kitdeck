import { describe, expect, it } from "vitest";
import { turnTitle } from "../../components/CheckpointList";
import { AGENT_CLIS, remoteCommand } from "../clis";
import { collabGuide, withContext } from "../collab";
import { displaySessionTitle } from "../i18n";
import { resumeArgs } from "../sessions";
import type { TurnInfo } from "../tauri";
import { replyCli } from "../terminalText";

const turn = (t: Partial<TurnInfo>): TurnInfo => ({
  kind: "turn",
  title: "Claude Code",
  command: "claude",
  started_ms: 0,
  ended_ms: 0,
  files: 1,
  names: ["src/App.tsx"],
  together: [],
  interrupted: false,
  ...t,
});

describe("history titles", () => {
  it("names the changed files", () => {
    expect(turnTitle(turn({}), true)).toBe("App.tsx");
    expect(turnTitle(turn({ files: 4 }), true)).toBe("App.tsx 외 3개");
    expect(turnTitle(turn({ files: 4, kind: "undo" }), false)).toBe("Undid App.tsx +3");
  });
});

describe("handing work over", () => {
  it("keeps the request and context within what the daemon accepts", () => {
    const text = withContext("ko", "가".repeat(9000), "Claude Code", "나".repeat(9000));
    expect(text.length).toBeLessThan(8000);
    expect(text).toContain('"Claude Code" 작업의 마지막 답변');
    expect(withContext("en", " fix ", "x", null)).toBe("fix");
  });

  it("translates the title of a handed-over task", () => {
    expect(displaySessionTitle("en", "Codex CLI (맡긴 일)")).toBe("Codex CLI (handed over)");
  });

  it("explains the command for the user's system", () => {
    expect(collabGuide("ko", false)).toContain("~/.reynr/bin/reynr task list");
    expect(collabGuide("en", true)).toContain("reynr.cmd task list");
  });
});

describe("supported CLIs", () => {
  it("can read answers of and resume every one", () => {
    for (const { id } of AGENT_CLIS) {
      expect(replyCli(id)).toBe(id);
      expect(resumeArgs(id, false).length).toBeGreaterThan(0);
    }
  });

  it("offers remote access only where the CLI has it", () => {
    expect(remoteCommand("claude")?.command).toBe("/remote-control");
    expect(remoteCommand("copilot")?.command).toBe("/remote");
    expect(remoteCommand("codex")).toBeNull();
    expect(remoteCommand(null)).toBeNull();
  });
});
