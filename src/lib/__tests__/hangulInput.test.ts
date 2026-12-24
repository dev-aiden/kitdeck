import { describe, expect, it } from "vitest";
import { Unprinted, nextTyped, type TypedText } from "../hangulInput";

/** Feed successive values of the hidden input; return what the terminal got and what is pending. */
function type(values: string[], start = "") {
  let state: TypedText = { sent: start, pending: "" };
  let out = "";
  for (const v of values) {
    const next = nextTyped(state, v);
    state = next.state;
    out += next.data;
  }
  return [out, state.pending];
}

describe("Hangul typed as replacements", () => {
  it("sends finished syllables only", () => {
    expect(type(["ㅎ", "하", "한", "한ㄱ", "한그", "한글"])).toEqual(["한", "글"]);
  });
  it("moves a final consonant to the next syllable", () => {
    expect(type(["ㄱ", "가", "간", "가나"])).toEqual(["가", "나"]);
  });
  it("sends the last syllable with the next character", () => {
    expect(type(["ㄴ", "네", "네.", "네. "])).toEqual(["네. ", ""]);
  });
  it("follows deletion inside a syllable", () => {
    expect(type(["ㅎ", "하", "한", "하", "ㅎ", ""])).toEqual(["", ""]);
  });
  it("replaces text that was already sent", () => {
    expect(type(["ab한"], "abㅎ")).toEqual(["\x7f", "한"]);
  });
  it("sends emoji and dictation at once", () => {
    expect(type(["x👍"], "x")).toEqual(["👍", ""]);
  });
});

describe("Unprinted", () => {
  const at = (x: number, y = 0) => ({ x, y });
  /** What the program has printed, by column of the first row. */
  const screen = (cells: Record<number, string>) => (c: { x: number; y: number }) => (c.y === 0 ? (cells[c.x] ?? "") : "");

  it("keeps finished text until the program has printed it", () => {
    const u = new Unprinted();
    u.add("가", at(4));
    u.update(at(4), screen({}), true);
    expect([u.text, u.at.x]).toEqual(["가", 4]);
    u.add("나a", at(4));
    u.update(at(6), screen({ 4: "가" }), true);
    expect([u.text, u.at.x]).toEqual(["나a", 6]);
    u.update(at(9), screen({ 4: "가", 6: "나", 8: "a" }), true);
    expect([u.text, u.at.x]).toEqual(["", 9]);
  });

  it("stays where it is while a redraw moves the cursor around", () => {
    const u = new Unprinted();
    u.add("글", at(4));
    u.update(at(9, 3), screen({}), false);
    expect([u.text, u.at]).toEqual(["글", at(4)]);
    u.update(at(7), screen({ 4: "글" }), false);
    expect([u.text, u.at]).toEqual(["", at(6)]);
  });

  it("gives way when the cursor comes to rest somewhere else", () => {
    const u = new Unprinted();
    u.add("가", at(4));
    u.update(at(2, 1), screen({}), true);
    expect([u.text, u.at]).toEqual(["", at(2, 1)]);
  });
});
