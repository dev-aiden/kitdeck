import { expect, it } from "vitest";
import { claudeBox, handedBack } from "../stopAgent";

const rule = "─".repeat(60);

it("reads Claude Code's own message box", () => {
  expect(claudeBox(`❯ earlier\n⏺ answer\n${rule}\n❯ 오후 10시에\n  배포해줘  \n${rule}\n  ⏵⏵ auto mode on`)).toBe("오후10시에배포해줘");
  expect(claudeBox(`${rule}\n❯  \n${rule}\n  hint`)).toBe("");
  expect(claudeBox(`❯ earlier\n${rule}\n Do you want to proceed?\n ❯ 1. Yes`)).toBe("");
  expect(claudeBox("nothing here")).toBe("");
});

it("knows which message was handed back", () => {
  const long = Array.from({ length: 14 }, (_, i) => `line ${i}`).join("\n");
  expect(handedBack("오후10시에배포", ["다른 말", "오후 10시에\n배포"])).toBe("오후 10시에\n배포");
  expect(handedBack("[Pastedtext#2+13lines]", ["short", long])).toBe(long);
  expect(handedBack("[Pastedtext#2+9lines]", [long])).toBeUndefined();
  expect(handedBack("내가쓰던글", ["다른 말"])).toBeUndefined();
  expect(handedBack("", [""])).toBeUndefined();
});
