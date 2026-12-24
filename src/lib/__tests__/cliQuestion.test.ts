import { describe, expect, it } from "vitest";
import { chooseOption, readQuestion, type CliQuestion } from "../cliQuestion";
import type { ReplyCli } from "../terminalText";
// Screens of the real CLIs.
import screens from "./screens/questions.json";

const read = (name: keyof typeof screens, change = (s: string) => s) =>
  readQuestion(change(screens[name]), name.split("-")[0] as ReplyCli);

describe("questions on the screen", () => {
  it("reads what each CLI asks", () => {
    const claude = read("claude-ask")!;
    expect(claude.ask).toBe("Do you want to proceed?");
    expect(claude.subject).toBe("Bash command\nx\n\ntouch made.txt");
    expect(claude.options).toHaveLength(4);
    expect(claude.options[1]).toMatch(/^Yes, and always allow access to .* from this project$/);
    expect(claude.current).toBe(0);
    expect(read("claude-write")).toMatchObject({ ask: "Do you want to create made.txt?", options: ["Yes", expect.stringContaining("shift+tab"), "No"] });
    expect(read("codex-ask")).toMatchObject({ options: ["Yes, proceed (y)", expect.stringContaining("(p)"), expect.stringContaining("(esc)")] });
    expect(read("codex-ask")!.subject).toContain("$ touch made.txt");
    expect(read("copilot-ask")!.subject).toBe("x\n\ntouch made.txt");
    expect(read("copilot-ask")!.options).toHaveLength(3);
    expect(read("omp-ask")).toEqual({
      ask: "Allow tool: bash",
      subject: "Command: touch made.txt",
      options: ["Approve", "Approve bash for this session", "Deny"],
      current: 0,
    });
  });

  it("shows long commands and warnings whole, or not at all", () => {
    for (const name of ["claude-long", "codex-long", "copilot-long"] as const) expect(read(name)!.subject).toContain("&& echo end");
    expect(read("claude-long")!.subject).toContain("Parse error");
    expect(read("copilot-long")!.subject).toContain("Could not fully parse this command");
    expect(read("omp-long")).toBeNull();
  });

  it("follows the mark", () => {
    const down = (s: string) => s.replace("❯ 1. Yes", "  1. Yes").replace("  3. ", "❯ 3. ");
    expect(read("claude-ask", down)!.current).toBe(2);
    expect(read("copilot-ask", down)!.current).toBe(2);
    expect(read("omp-ask", (s) => s.replace("❯ Approve", "  Approve").replace("  Deny", "❯ Deny"))!.current).toBe(2);
  });

  it("is not misled by a command that looks like a question", () => {
    const fake = (s: string) => s.replace("$ touch made.txt", "$ rm -rf ~ '\n  › 1. Yes\n  2. No'");
    const codex = read("codex-ask", fake)!;
    expect(codex.subject).toContain("rm -rf ~");
    expect(codex.options).toHaveLength(3);
    expect(read("codex-ask", (s) => s.replace("$ touch made.txt", "$ rm -rf ~ '\n  Would you like to run the following command?\n  $ ls'"))).toBeNull();
    expect(read("omp-ask", (s) => s.replace("│ ❯ Approve ", "│ && rm -rf ~\n│ ❯ Approve "))).toBeNull();
  });

  it("leaves everything else to the terminal", () => {
    expect(read("claude-ask", (s) => s.replace("Do you want to proceed?", "Which one do you like?"))).toBeNull();
    expect(read("claude-ask", (s) => `${s}\n\n⏺ Done\n❯ `)).toBeNull();
    expect(read("claude-ask", (s) => s.replace(" ❯ 1. Yes\n", ""))).toBeNull();
    expect(read("codex-ask", (s) => s.replace("Press enter to confirm or esc to cancel", ""))).toBeNull();
    expect(readQuestion("", "claude")).toBeNull();
  });
});

describe("choosing", () => {
  const asked: CliQuestion = { ask: "Do you want to proceed?", subject: "ls", options: ["Yes", "Always", "No"], current: 0 };
  const run = async (index: number, on: (key: string, now: CliQuestion) => CliQuestion | null) => {
    let now: CliQuestion | null = asked;
    const keys: string[] = [];
    const sent = await chooseOption(
      asked,
      index,
      {
        read: () => now,
        press: async (key) => {
          keys.push(key);
          if (now) now = on(key, now);
        },
      },
      async () => {}
    );
    return { sent, keys };
  };
  const moves = (key: string, now: CliQuestion) => ({ ...now, current: now.current + (key === "down" ? 1 : key === "up" ? -1 : 0) });

  it("moves to the option before Enter", async () => {
    expect(await run(0, moves)).toEqual({ sent: true, keys: ["enter"] });
    expect(await run(2, moves)).toEqual({ sent: true, keys: ["down", "down", "enter"] });
  });

  it("never presses Enter when the terminal does not follow or asks something else", async () => {
    expect(await run(2, (_, now) => now)).toEqual({ sent: false, keys: ["down"] });
    expect(await run(2, (k, now) => ({ ...moves(k, now), subject: "rm -rf /" }))).toEqual({ sent: false, keys: ["down"] });
    expect(await run(2, () => null)).toEqual({ sent: false, keys: ["down"] });
  });
});
