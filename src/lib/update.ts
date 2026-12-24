import { version } from "../../package.json";

export interface UpdateInfo {
  version: string;
  url: string;
}

export const CURRENT_VERSION: string = version;

function parseSemver(tag: string): [number, number, number] | null {
  const clean = tag.replace(/^v/i, "").split("-")[0];
  const parts = clean.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return [parts[0], parts[1], parts[2]];
}

export function isNewerVersion(latestTag: string, currentVersion = CURRENT_VERSION): boolean {
  const latest = parseSemver(latestTag);
  const current = parseSemver(currentVersion);
  if (!latest || !current) return false;
  for (let i = 0; i < 3; i++) {
    if (latest[i] > current[i]) return true;
    if (latest[i] < current[i]) return false;
  }
  return false;
}

/** The latest release when it is newer than this app, null when there is none. Throws when GitHub can't be asked. */
async function checkForReleaseUpdate(): Promise<UpdateInfo | null> {
  const res = await fetch("https://api.github.com/repos/reynrhq/reynr/releases/latest", {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const data = (await res.json()) as { tag_name?: string; html_url?: string };
  if (!data.tag_name || !data.html_url || !isNewerVersion(data.tag_name)) return null;
  return { version: data.tag_name.replace(/^v/i, ""), url: data.html_url };
}

const HOUR = 60 * 60 * 1000;

/**
 * Asks at the start and then once a day, because the app often stays open for days.
 * Looks at the clock every hour instead of waiting 24: timers stand still while the computer sleeps.
 * When GitHub can't be reached it asks again an hour later. Returns a function that stops it.
 */
export function watchForUpdates(onFound: (info: UpdateInfo) => void): () => void {
  let stopped = false;
  let next = 0;
  const check = async () => {
    if (Date.now() < next) return;
    next = Date.now() + 24 * HOUR;
    try {
      const info = await checkForReleaseUpdate();
      if (info && !stopped) onFound(info);
    } catch {
      next = 0;
    }
  };
  void check();
  const timer = setInterval(() => void check(), HOUR);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
