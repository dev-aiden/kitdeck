import type { Answered, Replies, ReplyTurn } from "./tauri";

const MAX_STEPS = 80;

/** The answers of a turn, oldest first, and last what it works on now. */
export const partsOf = (turn: ReplyTurn): Answered[] => [...(turn.earlier ?? []), { ...turn, at: turn.since ?? turn.at }];
/** The last answer that is there, also while it works on. */
export const answerOf = (turn: ReplyTurn): string => turn.reply || (turn.earlier?.[turn.earlier.length - 1]?.reply ?? "");
/** Answers that were read before and are no longer in the part that is read. */
function answersOf(start: ReplyTurn, first: ReplyTurn): Answered[] {
  const known = first.earlier ?? [];
  const from = known[0]?.ended ?? null;
  return [...(start.earlier ?? []).filter((a) => from === null || (a.ended !== null && a.ended < from)), ...known];
}

/**
 * Only the end of a conversation is read each time. What was read before stays in front of it, as
 * long as nothing between the two was missed.
 */
export function withKnownTurns(known: Replies | null | undefined, next: Replies | null): Replies | null {
  const first = next?.turns[0];
  if (!known || !next || !first || known.id !== next.id || next.end < known.end || first.from > known.end) return next;
  const before = known.turns.filter((t) => t.from < first.from).map((t) => (t.helpers.length ? { ...t, helpers: [] } : t));
  if (before.length === 0) return next;
  let turns = next.turns;
  if (!first.prompt) {
    // The turn began before the part that was read.
    const start = before.pop()!;
    const { prompt, at, from } = start;
    const earlier = answersOf(start, first);
    const same = earlier.length === (start.earlier?.length ?? 0);
    turns = [{ ...first, prompt, at, from, earlier, since: first.since ?? start.since, tools: same ? Math.max(start.tools, first.tools) : first.tools }, ...turns.slice(1)];
  }
  return { ...next, turns: [...before, ...turns], more: known.more };
}

/** The second half of a turn after its first. What was cut in two is its first part. */
function joinParts(start: ReplyTurn, end: ReplyTurn): Partial<ReplyTurn> {
  const [cut, ...rest] = [...(end.earlier ?? []), end];
  const whole = {
    reply: cut.reply || start.reply,
    tools: start.tools + cut.tools,
    steps: [...start.steps, ...cut.steps].slice(-MAX_STEPS),
  };
  const before = start.earlier ?? [];
  if (rest.length === 0) return { ...whole, earlier: before, since: start.since };
  return { earlier: [...before, { ...whole, at: start.since ?? start.at, ended: cut.ended }, ...(end.earlier ?? []).slice(1)] };
}

/** Puts an earlier page in front. */
export function withEarlierTurns(known: Replies, page: Replies): Replies {
  const [first, ...rest] = known.turns;
  const start = page.turns[page.turns.length - 1];
  if (!start || first.prompt) return { ...known, turns: [...page.turns, ...known.turns], more: page.more };
  const joined: ReplyTurn = {
    ...first,
    prompt: start.prompt,
    at: start.at,
    from: start.from,
    ...joinParts(start, first),
  };
  return { ...known, turns: [...page.turns.slice(0, -1), joined, ...rest], more: page.more };
}

const TAKEN_UP_MS = 3000;
/** Whether the agent left this turn for the next message, instead of having stopped before it came. */
export function wentOnWith(turn: Pick<ReplyTurn, "ended">, next: Pick<ReplyTurn, "at"> | undefined): boolean {
  if (!turn.ended || !next?.at) return false;
  return Math.abs(Date.parse(next.at) - Date.parse(turn.ended)) < TAKEN_UP_MS;
}
