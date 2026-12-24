import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_VERSION, watchForUpdates } from "../update";

const HOUR = 60 * 60 * 1000;
const release = (tag: string) => ({ ok: true, json: async () => ({ tag_name: tag, html_url: `https://x/${tag}` }) });

describe("watchForUpdates", () => {
  const get = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", get);
    get.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("finds a version that came out while the app was open, asking once a day", async () => {
    get.mockResolvedValue(release(`v${CURRENT_VERSION}`));
    const found = vi.fn();
    const stop = watchForUpdates(found);
    await vi.advanceTimersByTimeAsync(23 * HOUR);
    expect(get).toHaveBeenCalledTimes(1);
    expect(found).not.toHaveBeenCalled();
    get.mockResolvedValue(release("v99.0.0"));
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(get).toHaveBeenCalledTimes(2);
    expect(found).toHaveBeenCalledWith({ version: "99.0.0", url: "https://x/v99.0.0" });
    stop();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("asks again an hour later when GitHub could not be reached", async () => {
    get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: false, status: 403 }).mockResolvedValue(release("v99.0.0"));
    const found = vi.fn();
    const stop = watchForUpdates(found);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(found).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(found).toHaveBeenCalledTimes(1);
    stop();
  });
});

it("says what changed in this version, in both languages", () => {
  const all = import.meta.glob<string>("../../../docs/releases/*.md", { query: "?raw", import: "default", eager: true });
  const file = `docs/releases/v${CURRENT_VERSION}.md`;
  const notes = all[`../../../${file}`];
  expect(notes, `write ${file}`).toBeDefined();
  expect(notes).toMatch(/^## What's new\n\n[^#]*^- /m);
  expect(notes).toMatch(/^## 바뀐 점\n\n[^#]*^- /m);
});
