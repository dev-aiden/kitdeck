import { describe, expect, it } from "vitest";
import { typedChange } from "../hangulInput";

/** What a program holds after each change of the hidden input was sent to it. */
function program(values: string[], start = "") {
  let before = start;
  let text = [...start];
  for (const value of values) {
    for (const c of typedChange(before, value)) {
      if (c === "\x7f") text.pop();
      else text.push(c);
    }
    expect(text.join("")).toBe(value);
    before = value;
  }
  return text.join("");
}

describe("typedChange", () => {
  it("sends a syllable each time it grows", () => {
    expect(typedChange("", "ㅎ")).toBe("ㅎ");
    expect(typedChange("ㅎ", "하")).toBe("\x7f하");
    expect(typedChange("가하", "가한")).toBe("\x7f한");
  });
  it("sends nothing when the input method only confirms a syllable", () => {
    expect(typedChange("10시", "10시")).toBe("");
  });
  it("moves a final consonant to the next syllable", () => {
    expect(typedChange("간", "가나")).toBe("\x7f가나");
  });
  it("keeps numbers, spaces and syllables in order", () => {
    expect(program(["오", "옿", "오후", "오후 ", "오후 1", "오후 10", "오후 10ㅅ", "오후 10시", "오후 10시ㅇ", "오후 10시에"])).toBe("오후 10시에");
  });
  it("does not take a space that WebKit rewrote for a change", () => {
    // "오후 10시": the number is not in the hidden input, and a deletion would remove its 0.
    expect(typedChange("오후\u00a0", "오후 ㅅ")).toBe("ㅅ");
    expect(typedChange("오후", "오후\u00a0")).toBe(" ");
  });
  it("follows deletion inside a syllable", () => {
    expect(program(["ㅎ", "하", "한", "하", "ㅎ", ""])).toBe("");
  });
  it("counts an emoji as one character", () => {
    expect(typedChange("x👍", "x")).toBe("\x7f");
  });
});
