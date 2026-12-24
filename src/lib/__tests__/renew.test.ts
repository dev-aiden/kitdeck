import { describe, expect, it } from "vitest";
import { conversationArgs, movedArgs, startedAgain } from "../renew";
import type { TerminalSession } from "../sessions";

const id = "0199a1b2-1111-7222-8333-444455556666";
const session: TerminalSession = {
  id: "s1",
  projectId: "p",
  title: "Dev",
  cwd: "/p",
  status: "working",
  statusMessage: "x",
  initialInput: "npm run dev\r",
  reattached: true,
};

describe("moving to another folder", () => {
  it("continues the conversation there, the way each CLI allows", () => {
    expect(movedArgs("claude", id, "/shop")).toEqual(["--resume", id, "--fork-session"]);
    expect(movedArgs("omp", `2026-12-24T08-02-30-678Z_${id}`, "/shop")).toEqual(["--fork", id]);
    expect(movedArgs("codex", `rollout-2026-12-23T10-00-00-${id}`, "/my shop")).toEqual(["resume", "-C", "/my shop", id]);
    expect(movedArgs("copilot", id, "/shop")).toEqual(["-C", "/shop", `--resume=${id}`]);
  });
  it("starts anew without a conversation", () => {
    expect(movedArgs("claude", undefined, "/shop")).toEqual([]);
    expect(movedArgs(undefined, id, "/shop")).toEqual([]);
  });
});

describe("opening sessions again", () => {
  it("names the conversation the way each CLI takes it", () => {
    expect(conversationArgs("claude", id)).toEqual(["--resume", id]);
    expect(conversationArgs("codex", `rollout-2026-12-23T10-00-00-${id}`)).toEqual(["resume", id]);
    expect(conversationArgs("omp", `2026-12-24T08-02-30-678Z_${id}`)).toEqual(["--resume", id]);
    expect(conversationArgs("copilot", id)).toEqual([`--resume=${id}`]);
    expect(conversationArgs("claude", "one; rm -rf x")).toBeNull();
  });
  it("lets the user pick when the conversation is not known", () => {
    expect(startedAgain({ ...session, command: "claude" }, undefined).args).toEqual(["--resume"]);
    expect(startedAgain({ ...session, command: "codex" }, undefined).args).toEqual(["resume"]);
  });
  it("keeps the id and does not run the first command again", () => {
    const again = startedAgain(session, undefined);
    expect(again).toMatchObject({ id: "s1", run: 1, args: [], reattached: false, status: "idle" });
    expect(again.initialInput).toBeUndefined();
  });
});
