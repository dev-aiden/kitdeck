import { describe, expect, it } from "vitest";
import { listIsOpen } from "../terminalText";

const RULE = "─".repeat(80);

describe("listIsOpen", () => {
  // The last lines the real CLIs draw.
  it.each([
    ["Claude /model", "  ◐ Medium effort (default) ←/→ to adjust\n  ↑/↓ to navigate · enter to save · esc to cancel"],
    ["Claude /help", "  For more help: https://code.claude.com\n  ←/→ to switch · esc to close"],
    ["Claude /config", "    ↓ 20 more\n  ↓ to navigate · ↑ to switch tabs · esc to go back"],
    ["Codex /model", "  8. GPT-6 Luna\n↓\n  enter select · esc back"],
    ["Codex /resume", " enter resume   ⌃a archive   esc exit   ⌃c exit\n ⌃o comfy   ⌃t preview"],
    ["Copilot /model", " ↑/↓ to navigate · ctrl+x → m\n manage · enter to select · esc to cancel"],
    ["omp /model", "│ ⏎/→ models · type to search · ⎋ close   │\n╰────────╯"],
    ["omp /settings", "│ Type to search · ⎋ to close   │\n╰────────╯\n"],
  ])("%s", (_, screen) => expect(listIsOpen(screen)).toBe(true));

  it.each([
    ["Claude", `❯ \n${RULE}\n  ⏸ manual mode on · ? for shortcuts`],
    ["Claude at work", `❯ \n${RULE}\n  ⏸ manual mode on · esc to interrupt`],
    ["Codex", "› Ask Codex to do anything\n  m default · ~/app\n  ← for agents · ? for shortcuts"],
    ["Copilot", "┃\n╹▀▀▀\n ← open sidebar · / commands · ? help"],
    ["omp", " π > Fake > ~/app > main\n╰─"],
    ["an answer about Esc", `Press esc to cancel the dialog.\n${RULE}\n❯ \n${RULE}\n  ⏸ manual mode on\n  ← for agents`],
    ["nothing yet", ""],
  ])("not %s", (_, screen) => expect(listIsOpen(screen)).toBe(false));
});
