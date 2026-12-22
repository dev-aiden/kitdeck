import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKEND_MESSAGES, backendMessage } from "../backend";
import { displayCheckpointLabel } from "../i18n";
import { DEFAULT_SETTINGS, detectLanguage, loadSettings } from "../settings";

const RUST = Object.values(
  import.meta.glob<string>("../../../src-tauri/src/*.rs", { query: "?raw", import: "default", eager: true })
);

describe("language on first start", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is Korean only when the system is in Korean", () => {
    for (const l of ["ko", "ko-KR", "KO-kr"]) expect(detectLanguage(l)).toBe("ko");
    for (const l of ["en-US", "ja", "fr-FR", "zh-Hans-CN", "kok-IN", ""]) expect(detectLanguage(l)).toBe("en");
  });

  it("never replaces the language the user already has", () => {
    let saved = "";
    vi.stubGlobal("localStorage", { getItem: () => saved });
    for (const language of ["ko", "en"]) {
      saved = JSON.stringify({ language });
      expect(loadSettings().language).toBe(language);
    }
    saved = JSON.stringify({ language: "xx" });
    expect(loadSettings().language).toBe(DEFAULT_SETTINGS.language);
  });
});

describe("messages of the Rust side", () => {
  it("has words for every code, and no words without a code", () => {
    const used = new Set(RUST.flatMap((s) => [...s.matchAll(/"reynr:([a-z0-9-]+)/g)].map((m) => m[1])));
    expect(used.size).toBeGreaterThan(0);
    expect([...used].sort()).toEqual(Object.keys(BACKEND_MESSAGES).sort());
  });

  it("does not report errors as Korean sentences", () => {
    const korean = /(?:Err\(|ok_or\(|map_err\(\|\w+\| )(?:format!\()?\s*"[^"]*[가-힣]/;
    expect(RUST.filter((s) => korean.test(s))).toEqual([]);
  });

  it("puts the detail after the words, also when it is a code itself", () => {
    expect(backendMessage("en", "reynr:not-a-git-repo")).toBe("This is not a Git repository.");
    expect(backendMessage("ko", "reynr:not-a-git-repo")).toBe("Git 저장소가 아닙니다.");
    expect(backendMessage("en", "reynr:file-read-failed: denied\nline 2")).toBe("Could not read the file: denied\nline 2");
    expect(backendMessage("en", "reynr:merge-backup-failed: reynr:not-a-git-repo")).toBe(
      "Not merged, because the backup failed: This is not a Git repository."
    );
  });

  it("leaves everything else alone", () => {
    for (const raw of ["FILE_CHANGED_ON_DISK", "fatal: bad revision", "reynr:unknown-code: x", "reynr:constructor"])
      expect(backendMessage("en", raw)).toBe(raw);
  });
});

describe("displayCheckpointLabel", () => {
  it("translates automatic labels and keeps the user's own", () => {
    expect(displayCheckpointLabel("en", "복구 전 자동 백업")).toBe("Automatic backup before restore");
    expect(displayCheckpointLabel("en", "되돌리기 전 자동 백업: src/a.ts")).toBe("Automatic backup before revert: src/a.ts");
    expect(displayCheckpointLabel("en", "병합 전 자동 백업 (reynr/a)")).toBe("Automatic backup before merge (reynr/a)");
    expect(displayCheckpointLabel("en", "로그인 완성")).toBe("로그인 완성");
    expect(displayCheckpointLabel("ko", "복구 전 자동 백업")).toBe("복구 전 자동 백업");
  });
});
