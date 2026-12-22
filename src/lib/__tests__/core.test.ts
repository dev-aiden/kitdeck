import { describe, expect, it } from "vitest";
import { sanitizeLocalPreviewUrl } from "../../components/LocalPreviewPanel";
import { t } from "../i18n";
import { diffLineNumbers, formatCrossReviewPrompt, formatReviewNotesPrompt } from "../review";
import { isNewerVersion } from "../update";

describe("sanitizeLocalPreviewUrl", () => {
  it("allows localhost and 127.0.0.1 and auto-prepends http://", () => {
    expect(sanitizeLocalPreviewUrl("localhost:5173")).toBe("http://localhost:5173/");
    expect(sanitizeLocalPreviewUrl("http://127.0.0.1:3000/dashboard")).toBe(
      "http://127.0.0.1:3000/dashboard"
    );
    expect(sanitizeLocalPreviewUrl("https://localhost:8443")).toBe("https://localhost:8443/");
  });

  it("rejects external origins and unsafe protocols", () => {
    expect(sanitizeLocalPreviewUrl("https://example.com")).toBeNull();
    expect(sanitizeLocalPreviewUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeLocalPreviewUrl("file:///etc/passwd")).toBeNull();
    expect(sanitizeLocalPreviewUrl("   ")).toBeNull();
  });
});

describe("review prompt formatters", () => {
  const note = {
    id: "1",
    filePath: "src/App.tsx",
    line: 12,
    lineText: "+  const x = 1;",
    comment: "이름을 count로\n바꿔줘",
  };

  it("sends one note as feedback and several as one numbered single-line prompt", () => {
    expect(formatReviewNotesPrompt([note])).toBe(
      "Review feedback on src/App.tsx:12 (`+ const x = 1;`): 이름을 count로 바꿔줘"
    );
    const many = formatReviewNotesPrompt([
      note,
      { id: "2", filePath: "README.md", line: null, lineText: null, comment: "오타" },
    ]);
    expect(many).toContain("(1) src/App.tsx:12");
    expect(many).toContain("(2) README.md: 오타");
    expect(many).not.toMatch(/[\r\n]/);
  });

  it("numbers diff lines by the file they belong to", () => {
    const diff = ["--- a/x", "+++ b/x", "@@ -10,3 +20,3 @@ fn", " same", "-old", "+new", " end"];
    expect(diffLineNumbers(diff)).toEqual([null, null, null, 20, 11, 21, 22]);
  });

  it("formats cross-review prompt listing changed files", () => {
    const prompt = formatCrossReviewPrompt([
      { path: "src/App.tsx", status: "M", additions: 5, deletions: 2 },
      { path: "src/lib/i18n.ts", status: "A", additions: 20, deletions: 0 },
    ]);
    expect(prompt).toContain("src/App.tsx");
    expect(prompt).toContain("src/lib/i18n.ts");
  });
});

describe("semver update checker", () => {
  it("detects newer major/minor/patch versions accurately", () => {
    expect(isNewerVersion("v0.5.0", "0.4.0")).toBe(true);
    expect(isNewerVersion("v0.4.1", "0.4.0")).toBe(true);
    expect(isNewerVersion("v0.4.0", "0.4.0")).toBe(false);
    expect(isNewerVersion("v0.3.9", "0.4.0")).toBe(false);
  });
});

describe("i18n dictionary", () => {
  it("returns localized strings for both ko and en", () => {
    expect(t("ko", "newTask")).toContain("새 작업");
    expect(t("en", "newTask")).toContain("New Task");
    expect(t("ko", "preview")).toContain("미리보기");
    expect(t("en", "preview")).toContain("Preview");
  });
});
