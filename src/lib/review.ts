import type { ChangedFile } from "./tauri";

export interface DiffFeedbackInput {
  filePath: string;
  lineText?: string | null;
  comment: string;
}

/**
 * Format a concise single-line review prompt safe to send to an interactive CLI PTY.
 */
export function formatDiffFeedbackPrompt({
  filePath,
  lineText,
  comment,
}: DiffFeedbackInput): string {
  const cleanComment = comment.replace(/\s+/g, " ").trim();
  const cleanLine = lineText?.replace(/\s+/g, " ").trim();
  if (cleanLine) {
    const snippet = cleanLine.length > 90 ? `${cleanLine.slice(0, 89)}…` : cleanLine;
    return `Review feedback on ${filePath} (near \`${snippet}\`): ${cleanComment}`;
  }
  return `Review feedback on ${filePath}: ${cleanComment}`;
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
  return `Please do a read-only code review of the current uncommitted git diff (${names}${more}). Point out bugs, edge cases, or security issues concisely without editing files.`;
}
