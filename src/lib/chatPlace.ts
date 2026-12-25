/** Where the user was reading in a chat, kept while it is not on the screen. */
interface Place {
  /** The last question then. With a newer one the chat opens at that instead. */
  prompt: string;
  /** Length of the last answer then. */
  answer: number;
  atEnd: boolean;
  /** The turn at the top (`ReplyTurn.from`) and how far it was scrolled past. */
  from: string;
  past: number;
}

const places = new Map<string, Place>();

const distance = (part: Element, page: Element) => part.getBoundingClientRect().top - page.getBoundingClientRect().top;

export function keepPlace(sessionId: string, prompt: string | null, answer: number, page: HTMLElement): void {
  if (!prompt || page.clientHeight === 0) return;
  const turns = [...page.querySelectorAll<HTMLElement>("article[data-from]")];
  const last = turns[turns.length - 1];
  // At the last question, where a chat opens anyway.
  if (!last || Math.abs(distance(last, page)) < 4) return void places.delete(sessionId);
  const top = turns.filter((t) => distance(t, page) <= 0).pop() ?? turns[0];
  places.set(sessionId, {
    prompt,
    answer,
    atEnd: page.scrollHeight - page.scrollTop - page.clientHeight < 24,
    from: top.dataset.from ?? "",
    past: -distance(top, page),
  });
}

/**
 * How to go back to it, or null when there is nothing to go back to. To be done again when the page
 * changes height. `follow` keeps the end in view if it was.
 */
export function wayBack(sessionId: string, prompt: string, answer: number, follow: boolean): ((page: HTMLElement) => boolean) | null {
  const place = places.get(sessionId);
  if (place?.prompt !== prompt || (follow && place.atEnd)) return null;
  // The end stays the end, unless the answer went on below what was read.
  if (place.atEnd && place.answer === answer) return toEnd;
  return (page) => toPlace(place, page);
}

function toEnd(page: HTMLElement): boolean {
  page.scrollTop = page.scrollHeight;
  return true;
}

function toPlace(place: Place, page: HTMLElement): boolean {
  const turn = [...page.querySelectorAll<HTMLElement>("article[data-from]")].find((t) => t.dataset.from === place.from);
  if (!turn) return false;
  page.scrollTop += distance(turn, page) + place.past;
  return true;
}

export const forgetPlace = (sessionId: string): void => void places.delete(sessionId);
