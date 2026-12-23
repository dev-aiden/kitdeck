/** "preview" shows a document or drawing as what it is. */
export type FileView = "edit" | "diff" | "preview";

/** Read-only comparison with a checkpoint: what it had changed, or what changed since. */
export interface CheckpointCompare {
  refName: string;
  label: string;
  since: boolean;
  /** One recorded task: its start on the left, its end on the right. */
  turn?: boolean;
}

export interface FileTab {
  id: string;
  /** Project (or isolated workspace) folder the file belongs to. */
  root: string;
  path: string;
  view: FileView;
  pinned: boolean;
  dirty: boolean;
  /** Autosave stopped: the file changed on disk, or writing it failed. */
  blocked: boolean;
  usedAt: number;
  /** Line to jump to; `seq` makes a repeated jump to the same line count. */
  jump: { line: number; seq: number } | null;
  checkpoint?: CheckpointCompare;
}

export const MAX_FILE_TABS = 10;

/** A line of a file as it was on screen. */
export interface Place {
  path: string;
  view: FileView;
  line: number;
  checkpoint?: CheckpointCompare;
}

/** A jump from a name to another place, so that the user can go back. */
export interface Step {
  root: string;
  from: Place;
  /** Tab the jump led to. */
  to: string;
}

const MAX_STEPS = 50;

/** Trying several results of one search is one step: going back leads to where it started. */
export function addStep(steps: Step[], step: Step): Step[] {
  const rest = steps.filter((s) => s.from !== step.from);
  return [...rest, step].slice(-MAX_STEPS);
}

/** The jump that led to the tab on screen. After opening something else there is none. */
export function stepBack(steps: Step[], activeId: string | null): Step | null {
  return steps.filter((s) => s.to === activeId).pop() ?? null;
}

export function fileTabId(root: string, path: string, checkpoint?: CheckpointCompare): string {
  const of = checkpoint ? `\n${checkpoint.refName}\n${checkpoint.since}` : "";
  return `${root}\n${path}${of}`;
}

/** Close the least recently viewed tabs over the limit. Unsaved, pinned and active tabs stay. */
export function pruneTabs(tabs: FileTab[], activeId: string, limit = MAX_FILE_TABS): FileTab[] {
  const root = tabs.find((t) => t.id === activeId)?.root;
  const inRoot = tabs.filter((t) => t.root === root);
  const closing = new Set(
    inRoot
      .filter((t) => !t.dirty && !t.pinned && t.id !== activeId)
      .sort((a, b) => a.usedAt - b.usedAt)
      .slice(0, Math.max(0, inRoot.length - limit))
      .map((t) => t.id)
  );
  return closing.size > 0 ? tabs.filter((t) => !closing.has(t.id)) : tabs;
}

export function openTab(
  tabs: FileTab[],
  file: { root: string; path: string; view: FileView; line?: number; checkpoint?: CheckpointCompare },
  now: number
): FileTab[] {
  const id = fileTabId(file.root, file.path, file.checkpoint);
  const jump = file.line ? { line: file.line, seq: now } : null;
  const existing = tabs.find((t) => t.id === id);
  if (existing) {
    return tabs.map((t) => (t === existing ? { ...t, view: file.view, usedAt: now, jump } : t));
  }
  const tab: FileTab = {
    id,
    root: file.root,
    path: file.path,
    view: file.view,
    pinned: false,
    dirty: false,
    blocked: false,
    usedAt: now,
    jump,
    checkpoint: file.checkpoint,
  };
  return pruneTabs([...tabs, tab], id);
}

/** Tab to show after `id` closes: the most recently viewed one left in the same folder. */
export function nextActiveTab(tabs: FileTab[], id: string): string | null {
  const root = tabs.find((t) => t.id === id)?.root;
  const rest = tabs.filter((t) => t.root === root && t.id !== id);
  return rest.sort((a, b) => b.usedAt - a.usedAt)[0]?.id ?? null;
}

export type LineEnding = "lf" | "crlf" | "mixed";

/** The editor works with "\n". Only a file that uses CRLF throughout can be converted back exactly. */
export function toEditorText(raw: string): { text: string; eol: LineEnding } {
  if (!raw.includes("\r")) return { text: raw, eol: "lf" };
  const text = raw.replace(/\r\n/g, "\n");
  return text.replace(/\n/g, "\r\n") === raw ? { text, eol: "crlf" } : { text: raw, eol: "mixed" };
}

export function fromEditorText(text: string, eol: LineEnding): string {
  return eol === "crlf" ? text.replace(/\n/g, "\r\n") : text;
}

/** Smallest single replacement that turns `before` into `after`, so cursor and scroll survive. */
export function minimalChange(before: string, after: string) {
  let from = 0;
  const max = Math.min(before.length, after.length);
  while (from < max && before[from] === after[from]) from++;
  let end = 0;
  while (
    end < max - from &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

const DRAFT_PREFIX = "reynr.fileDraft.v1:";

export interface FileDraft {
  root: string;
  path: string;
  /** Raw file content the draft was started from. */
  base: string;
  text: string;
}

/** Unsaved text survives quitting the app. Files that usually hold secrets are never copied. */
export function saveDraft(draft: FileDraft): void {
  if (/(^|\/)\.env[^/]*$|\.(pem|key)$/i.test(draft.path)) return;
  try {
    localStorage.setItem(DRAFT_PREFIX + fileTabId(draft.root, draft.path), JSON.stringify(draft));
  } catch {
    // Too large for localStorage: the open tab still has it.
  }
}

export function clearDraft(id: string): void {
  try {
    localStorage.removeItem(DRAFT_PREFIX + id);
  } catch {
    // Ignore storage errors
  }
}

export function loadDraft(id: string): FileDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_PREFIX + id) ?? "null");
    const ok = d && [d.root, d.path, d.base, d.text].every((v) => typeof v === "string");
    return ok ? d : null;
  } catch {
    return null;
  }
}

export function restoreDraftTabs(): FileTab[] {
  const tabs: FileTab[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(DRAFT_PREFIX)) continue;
      const id = key.slice(DRAFT_PREFIX.length);
      const draft = loadDraft(id);
      if (!draft) continue;
      tabs.push({
        id,
        root: draft.root,
        path: draft.path,
        view: "edit",
        pinned: false,
        dirty: true,
        blocked: false,
        usedAt: 0,
        jump: null,
      });
    }
  } catch {
    // Ignore storage errors
  }
  return tabs;
}
