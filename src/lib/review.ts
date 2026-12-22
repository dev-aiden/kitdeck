import type { ChangedFile } from "./tauri";

export interface ReviewNote {
  id: string;
  filePath: string;
  /** Line number in the new file, or in the old file for a removed line. */
  line: number | null;
  lineText: string | null;
  comment: string;
}

const NOTES_KEY = "reynr.reviewNotes.v1";

function readAllNotes(): Record<string, ReviewNote[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTES_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Unsent review notes, kept per project until they are sent or deleted. */
export function loadReviewNotes(projectPath: string): ReviewNote[] {
  const notes = readAllNotes()[projectPath];
  return Array.isArray(notes) ? notes : [];
}

export function saveReviewNotes(projectPath: string, notes: ReviewNote[]): void {
  const all = readAllNotes();
  if (notes.length > 0) all[projectPath] = notes;
  else delete all[projectPath];
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors
  }
}

/** File line number for each line of a unified diff; null for headers. */
export function diffLineNumbers(lines: string[]): (number | null)[] {
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  return lines.map((line) => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      return null;
    }
    if (!inHunk || line.startsWith("\\")) return null;
    if (line.startsWith("-")) return oldLine++;
    if (line.startsWith("+")) return newLine++;
    oldLine++;
    return newLine++;
  });
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function describeNote({ filePath, line, lineText, comment }: ReviewNote): string {
  const where = line === null ? filePath : `${filePath}:${line}`;
  const code = lineText ? oneLine(lineText) : "";
  const snippet = code.length > 90 ? `${code.slice(0, 89)}…` : code;
  return `${where}${snippet ? ` (\`${snippet}\`)` : ""}: ${oneLine(comment)}`;
}

/**
 * Format review notes as one single-line prompt, safe to type into an interactive CLI PTY.
 */
export function formatReviewNotesPrompt(notes: ReviewNote[]): string {
  if (notes.length === 1) return `Review feedback on ${describeNote(notes[0])}`;
  const list = notes.map((n, i) => `(${i + 1}) ${describeNote(n)}`).join(" ");
  return `Address these ${notes.length} review comments, then summarize what you changed for each: ${list}`;
}

/**
 * Format a read-only cross-review prompt listing currently modified files.
 */
export function formatCrossReviewPrompt(files: ChangedFile[]): string {
  const names = files
    .slice(0, 12)
    .map((f) => f.path)
    .join(", ");
  const more = files.length > 12 ? ` (+${files.length - 12} more)` : "";
  return `Please do a read-only code review of the current uncommitted git diff (${names}${more}). Look for bugs, edge cases, and security issues. Do not edit files. List each finding on its own line as [P0] blocks release, [P1] should fix before merge, [P2] fix later, or [P3] minor, with file:line, the problem, and how sure you are. Finish with one line: "Verdict: ready to merge" or "Verdict: not ready", and why.`;
}
