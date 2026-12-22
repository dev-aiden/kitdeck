import { describe, expect, it } from "vitest";
import { nextTyped, type TypedText } from "../hangulInput";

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
