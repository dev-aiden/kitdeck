import { describe, expect, it } from "vitest";
import type { Replies, ReplyTurn } from "../tauri";
import { withEarlierTurns, withKnownTurns } from "../turns";

const turn = (from: number, prompt = `q${from}`, rest: Partial<ReplyTurn> = {}): ReplyTurn => ({
  prompt, reply: "", at: `t${from}`, ended: null, tools: 0, steps: [], helpers: [], from, ...rest,
});
const replies = (turns: ReplyTurn[], end: number, more = true, id = "a"): Replies => ({ id, turns, end, more });
const prompts = (r: Replies | null) => r?.turns.map((t) => t.prompt).join(" ");

describe("turns read in parts", () => {
  it("keeps what was read before", () => {
    const next = withKnownTurns(replies([turn(10), turn(20), turn(30)], 40, false), replies([turn(20), turn(30), turn(40)], 50));
    expect(prompts(next)).toBe("q10 q20 q30 q40");
    expect(next?.more).toBe(false);
  });

  it("starts over when something was missed, or the conversation is another one", () => {
    const known = replies([turn(10), turn(20)], 30);
    expect(prompts(withKnownTurns(known, replies([turn(50)], 60)))).toBe("q50");
    expect(prompts(withKnownTurns(known, replies([turn(25)], 60, true, "b")))).toBe("q25");
    expect(prompts(withKnownTurns(known, replies([turn(15)], 20)))).toBe("q15");
    expect(withKnownTurns(known, null)).toBeNull();
  });

  it("keeps the question of a turn longer than what is read", () => {
    const next = withKnownTurns(replies([turn(10), turn(20, "q20", { tools: 9 })], 90), replies([turn(80, "", { reply: "done", tools: 4 })], 120));
    expect(next?.turns.map((t) => [t.prompt, t.reply, t.tools, t.from])).toEqual([["q10", "", 0, 10], ["q20", "done", 9, 20]]);
  });

  it("puts an earlier page in front", () => {
    const page = replies([turn(1), turn(5, "q5", { tools: 2, reply: "first" })], 10, false);
    expect(prompts(withEarlierTurns(replies([turn(10)], 20), page))).toBe("q1 q5 q10");
    const joined = withEarlierTurns(replies([turn(8, "", { tools: 3, reply: "answer" }), turn(10)], 20), page);
    expect(joined.turns.map((t) => [t.prompt, t.reply, t.tools])).toEqual([["q1", "", 0], ["q5", "answer", 5], ["q10", "", 0]]);
    expect(joined.more).toBe(false);
    expect(withEarlierTurns(replies([turn(10)], 20), replies([], 0, false)).more).toBe(false);
  });
});
