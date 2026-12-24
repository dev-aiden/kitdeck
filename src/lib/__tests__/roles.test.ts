import { describe, expect, it } from "vitest";
import { defaultRoles, isModelName, modelArgs, usableRoles } from "../roles";
import type { DetectedCli } from "../tauri";
import { assumeSent, noteInput, outputMeansWork } from "../workGuess";

const clis = (...ids: DetectedCli["id"][]) =>
  ids.map((id) => ({ id, name: id, command: id, installed: true, path: null }) as DetectedCli);

describe("roles", () => {
  it("passes the model the way each CLI documents", () => {
    const role = { model: "m", effort: "high" };
    expect(modelArgs({ cli: "claude", ...role })).toEqual(["--model", "m", "--effort", "high"]);
    expect(modelArgs({ cli: "codex", ...role })).toEqual(["-m", "m", "-c", "model_reasoning_effort=high"]);
    expect(modelArgs({ cli: "omp", ...role })).toEqual(["--model", "m", "--thinking", "high"]);
    expect(modelArgs({ cli: "copilot", ...role })).toEqual(["--model", "m", "--reasoning-effort", "high"]);
    expect(modelArgs({ cli: "codex", model: "", effort: "" })).toEqual([]);
  });

  it("starts with roles for the CLIs that are there", () => {
    const only = defaultRoles("en", clis("codex"));
    expect(only.every((r) => r.cli === "codex" && r.model === "")).toBe(true);
    const both = defaultRoles("ko", clis("claude", "codex"));
    expect(both.map((r) => r.cli)).toEqual(["claude", "claude", "codex", "claude"]);
    expect(usableRoles(both, clis("claude")).map((r) => r.id)).toEqual(["plan", "build", "quick"]);
  });

  it("refuses model names that could be read as options or commands", () => {
    expect(["", "opus[1m]", "claude-opus-4.8", "provider/model:tag"].every(isModelName)).toBe(true);
    expect(["--yolo", "a b", "x;rm", "$(x)", "a&b", "%PATH%"].some(isModelName)).toBe(false);
  });
});

describe("guessing work from output", () => {
  it("does not take typing for work", () => {
    expect(outputMeansWork("a")).toBe(false);
    noteInput("a", "h");
    expect(outputMeansWork("a")).toBe(false);
    noteInput("a", "\r");
    expect(outputMeansWork("a")).toBe(true);
    noteInput("a", "x");
    expect(outputMeansWork("a")).toBe(false);
    noteInput("a", "\x1b[200~one\rtwo\r\x1b[201~");
    expect(outputMeansWork("a")).toBe(false);
  });

  it("counts output of a session that was already running", () => {
    assumeSent("b");
    expect(outputMeansWork("b")).toBe(true);
    noteInput("b", "h");
    assumeSent("b");
    expect(outputMeansWork("b")).toBe(false);
  });
});
