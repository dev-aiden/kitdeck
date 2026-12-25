/** Where the user was reading in a chat, kept while it is not on the screen. */
interface Place {
  /** The last question then. With a newer one the chat opens at that instead. */
  prompt: string;
  atEnd: boolean;
  /** The turn at the top (`ReplyTurn.from`) and how far it was scrolled past. */
  from: string;
  past: number;
}

const places = new Map<string, Place>();

const distance = (part: Element, page: Element) => part.getBoundingClientRect().top - page.getBoundingClientRect().top;

export function keepPlace(sessionId: string, prompt: string | null, page: HTMLElement): void {
  if (!prompt || page.clientHeight === 0) return;
  const turns = [...page.querySelectorAll<HTMLElement>("article[data-from]")];
  const last = turns[turns.length - 1];
  // At the last question, where a chat opens anyway.
  if (!last || Math.abs(distance(last, page)) < 4) return void places.delete(sessionId);
  const top = turns.filter((t) => distance(t, page) <= 0).pop() ?? turns[0];
  places.set(sessionId, {
    prompt,
    atEnd: page.scrollHeight - page.scrollTop - page.clientHeight < 24,
    from: top.dataset.from ?? "",
    past: -distance(top, page),
  });
}

/** False when there is nothing to go back to. `follow` keeps the end in view if it was. */
export function returnToPlace(sessionId: string, prompt: string, page: HTMLElement, follow: boolean): boolean {
  const place = places.get(sessionId);
  if (place?.prompt !== prompt || (follow && place.atEnd)) return false;
  const turn = [...page.querySelectorAll<HTMLElement>("article[data-from]")].find((t) => t.dataset.from === place.from);
  if (!turn) return false;
  page.scrollTop += distance(turn, page) + place.past;
  return true;
}

export const forgetPlace = (sessionId: string): void => void places.delete(sessionId);
