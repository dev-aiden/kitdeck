import { expect, it } from "vitest";
import { taskName } from "../taskNames";

it("names a shell after the agent that runs in it", () => {
  expect(taskName("ko", { title: "일반 셸" })).toBe("일반 셸");
  expect(taskName("ko", { title: "Shell", command: "claude" })).toBe("Claude Code");
  expect(taskName("en", { title: "일반 셸", command: "codex" })).toBe("Codex CLI");
  expect(taskName("ko", { title: "일반 셸", command: "claude", name: "결제" })).toBe("결제");
  expect(taskName("ko", { title: "Claude", command: "claude" })).toBe("Claude Code");
  expect(taskName("ko", { title: "Claude", command: "codex" })).toBe("Claude");
  expect(taskName("ko", { title: "omp" })).toBe("일반 셸");
  expect(taskName("en", { title: "Claude Code" })).toBe("Shell");
  expect(taskName("ko", { title: "omp", name: "내 작업" })).toBe("내 작업");
  expect(taskName("ko", { title: "로그인 화면", command: "claude" })).toBe("로그인 화면");
});
