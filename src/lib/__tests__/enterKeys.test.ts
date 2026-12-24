import { describe, expect, it } from "vitest";
import { enterSequence } from "../enterKeys";

const press = (over: Partial<KeyboardEvent>) =>
  enterSequence({ key: "Enter", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...over });

describe("enterSequence", () => {
  it("tells Enter with Shift or Ctrl apart", () => {
    expect(press({ ctrlKey: true })).toBe("\x1b[13;5u");
    expect(press({ shiftKey: true })).toBe("\x1b[13;2u");
    expect(press({ shiftKey: true, ctrlKey: true })).toBe("\x1b[13;6u");
  });
  it("leaves every other key alone", () => {
    expect(press({})).toBeNull();
    expect(press({ altKey: true })).toBeNull();
    expect(press({ metaKey: true })).toBeNull();
    expect(press({ key: "a", ctrlKey: true })).toBeNull();
  });
});
