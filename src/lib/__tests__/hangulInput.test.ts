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

  it("keeps finished text until the cursor has moved past it", () => {
    const u = new Unprinted();
    u.add("가", at(4));
    u.update(at(4));
    expect([u.text, u.at.x]).toEqual(["가", 4]);
    u.add("나a", at(4));
    u.update(at(6));
    expect([u.text, u.at.x]).toEqual(["나a", 6]);
    u.update(at(9));
    expect([u.text, u.at.x]).toEqual(["", 9]);
  });

  it("gives way when the program goes somewhere else", () => {
    const u = new Unprinted();
    u.add("가", at(4));
    u.update(at(2, 1));
    expect([u.text, u.at]).toEqual(["", at(2, 1)]);
  });
});
