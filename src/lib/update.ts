export interface UpdateInfo {
  version: string;
  url: string;
}

export const CURRENT_VERSION = "0.5.8";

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

/**
 * Optional check against GitHub Releases latest tag.
 * Returns null if offline, no release exists yet, or already up to date.
 */
export async function checkForReleaseUpdate(): Promise<UpdateInfo | null> {
  try {
    // Repository not renamed yet; GitHub redirects this address once it is.
    const res = await fetch("https://api.github.com/repos/dev-aiden/kitdeck/releases/latest", {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    if (!data.tag_name || !data.html_url) return null;
    if (isNewerVersion(data.tag_name)) {
      return {
        version: data.tag_name.replace(/^v/i, ""),
        url: data.html_url,
      };
    }
    return null;
  } catch {
    return null;
  }
}
