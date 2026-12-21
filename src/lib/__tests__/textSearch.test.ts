import { describe, expect, it } from "vitest";
import { findTextMatches } from "../textSearch";

describe("findTextMatches", () => {
  it("returns nothing for an empty query", () => {
    expect(findTextMatches("abc", "")).toEqual([]);
  });

  it("finds every case-insensitive hit with line, column and absolute offset", () => {
    const text = "Hello world\nsay hello HELLO\n";
    const res = findTextMatches(text, "hello");
    expect(res).toEqual([
      { line: 0, column: 0, offset: 0, length: 5 },
      { line: 1, column: 4, offset: 16, length: 5 },
      { line: 1, column: 10, offset: 22, length: 5 },
    ]);
    for (const m of res) {
      expect(text.slice(m.offset, m.offset + m.length).toLowerCase()).toBe("hello");
    }
  });

  it("keeps offsets right with CRLF line endings and Korean text", () => {
    const text = "첫 줄\r\n둘째 줄 검색어\r\n검색어";
    const res = findTextMatches(text, "검색어");
    expect(res.map((m) => text.slice(m.offset, m.offset + m.length))).toEqual(["검색어", "검색어"]);
    expect(res.map((m) => m.line)).toEqual([1, 2]);
  });

  it("does not overlap matches and respects the limit", () => {
    expect(findTextMatches("aaaa", "aa")).toHaveLength(2);
    expect(findTextMatches("a a a a", "a", 3)).toHaveLength(3);
  });
});
