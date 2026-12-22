import { useCallback, useRef, useState } from "react";
import { contentsChanged, plainOutput, type CheckConfig, type CheckState } from "./checks";
import { loadRecord, saveJson } from "./storage";
import { getFileIds, getGitStatus, runCheck, type ChangedFile } from "./tauri";

const CHECKS_KEY = "reynr.checks.v1";

function pathsOf(files: ChangedFile[]): string[] {
  return files.map((f) => f.path).filter((p) => !p.endsWith("/"));
}

/** The check command of each project and its latest result in each folder. */
export function useChecks(onAutoFailed: (command: string) => void) {
  const [configs, setConfigs] = useState(() => loadRecord<CheckConfig>(CHECKS_KEY));
  const [results, setResults] = useState<Record<string, CheckState>>({});
  const runningRef = useRef(new Map<string, { again: boolean }>());
  /** What the changed files contained when the last check ended, to tell whether its result is out of date. */
  const checkedRef = useRef(new Map<string, Record<string, string>>());
  const failedRef = useRef(onAutoFailed);
  failedRef.current = onAutoFailed;

  const setConfig = useCallback((projectId: string, config: CheckConfig | null) => {
    setConfigs((prev) => {
      const next = { ...prev };
      if (config) next[projectId] = config;
      else delete next[projectId];
      saveJson(CHECKS_KEY, next);
      return next;
    });
  }, []);

  const run = useCallback(async (root: string, command: string, auto = false) => {
    const running = runningRef.current.get(root);
    if (running) {
      // Files changed while it ran, so its result would already be old.
      running.again ||= auto;
      return;
    }
    const entry = { again: false };
    runningRef.current.set(root, entry);
    const set = (change: Partial<CheckState>) =>
      setResults((prev) => ({
        ...prev,
        [root]: { state: "running", command, at: Date.now(), output: "", code: null, stale: false, ...change },
      }));
    let result: Partial<CheckState>;
    do {
      entry.again = false;
      set({});
      try {
        const r = await runCheck(root, command);
        result = {
          state: r.stopped ? "stopped" : r.ok ? "passed" : "failed",
          output: plainOutput(r.output),
          code: r.code,
        };
        if (r.stopped) entry.again = false;
      } catch (err) {
        result = { state: "failed", output: String(err) };
      }
    } while (entry.again);
    const checked = await getGitStatus(root)
      .then((s) => getFileIds(root, pathsOf(s.files)))
      .catch(() => null);
    if (checked) checkedRef.current.set(root, checked);
    else checkedRef.current.delete(root);
    runningRef.current.delete(root);
    set(result);
    if (auto && result.state === "failed") failedRef.current(command);
  }, []);

  const noteFiles = useCallback(async (root: string, files: ChangedFile[]) => {
    const before = checkedRef.current.get(root);
    if (!before || runningRef.current.has(root)) return;
    const paths = [...new Set([...Object.keys(before), ...pathsOf(files)])];
    const now = await getFileIds(root, paths).catch(() => null);
    // A new run may have started or ended meanwhile.
    if (!now || checkedRef.current.get(root) !== before || runningRef.current.has(root)) return;
    if (!contentsChanged(before, now)) return;
    setResults((prev) => (prev[root] && !prev[root].stale ? { ...prev, [root]: { ...prev[root], stale: true } } : prev));
  }, []);

  return { configs, setConfig, results, run, noteFiles };
}
