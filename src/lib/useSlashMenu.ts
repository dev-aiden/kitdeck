import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readQuestion } from "./cliQuestion";
import { addBelow, readSlashMenu, type SlashMenu } from "./slashMenu";
import { writeSession } from "./tauri";
import { arrowKey, boxIsEmpty, listIsOpen, screenLines, terminalText, type ReplyCli } from "./terminalText";

const LOOK_MS = 80;
/** How long the CLI may take to show the next commands. */
const SETTLE_MS = 600;

/**
 * The commands of the CLI itself. What is written after a slash in the chat is written into the box
 * of the terminal too, and the list that the CLI shows there is read; it is taken back afterwards.
 * Enter is never pressed. `query` is the text with its slash, or null when it is no command.
 */
export function useSlashMenu(sessionId: string, cli: ReplyCli, query: string | null) {
  const [menu, setMenu] = useState<SlashMenu | null>(null);
  const menuRef = useRef<SlashMenu | null>(null);
  /** What this has written into the terminal. */
  const typedRef = useRef("");
  /** Which one the CLI has chosen in its list, and how far to go for more. */
  const at = useRef({ row: 0, bigSteps: true, waitsUntil: 0, ended: false });

  const loadMoreRef = useRef(() => {});

  const show = (next: SlashMenu | null) => {
    menuRef.current = next;
    setMenu(next);
  };
  const write = useCallback(
    (next: string): Promise<void> => {
      const typed = typedRef.current;
      let same = 0;
      while (same < typed.length && typed[same] === next[same]) same += 1;
      typedRef.current = next;
      const keys = "\x7f".repeat(typed.length - same) + next.slice(same);
      return keys ? writeSession(sessionId, keys) : Promise.resolve();
    },
    [sessionId]
  );
  const takeBack = useCallback(() => {
    show(null);
    return write("").catch(() => {});
  }, [write]);

  useEffect(() => {
    if (query === null) return void takeBack();
    if (typedRef.current === "") {
      const screen = terminalText(sessionId);
      // Not over the user's own text, and not into a question or a list.
      if (!boxIsEmpty(sessionId, cli) || listIsOpen(screen) || readQuestion(screen, cli)) return;
    }
    at.current = { row: 0, bigSteps: true, waitsUntil: 0, ended: false };
    write(query).catch(() => (typedRef.current = ""));
    let fresh = true;
    const look = () => {
      const seen = readSlashMenu(screenLines(sessionId), cli, query);
      const known = menuRef.current;
      const now = at.current;
      if (now.waitsUntil === 0) {
        // The CLI may still be reading its commands.
        if (!seen && fresh) return;
        fresh = false;
        if (JSON.stringify(seen) !== JSON.stringify(known)) show(seen);
        return;
      }
      const more = seen && known && addBelow(known, seen);
      if (more) {
        now.waitsUntil = 0;
        // From now on the known ones stay, whatever part of them the CLI shows.
        now.row = Math.max(now.row, 1);
        show(more);
      } else if (Date.now() > now.waitsUntil) {
        // Too far, back at its start. Then the last ones come one by one.
        now.ended = !now.bigSteps;
        now.bigSteps = false;
        now.waitsUntil = 0;
        loadMoreRef.current();
      }
    };
    const timer = setInterval(() => {
      if (at.current.row === 0 || at.current.waitsUntil > 0) look();
    }, LOOK_MS);
    // An answer of the CLI that nothing matches takes the old list away.
    const none = setTimeout(() => fresh && show(null), SETTLE_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(none);
    };
  }, [query, sessionId, cli, write, takeBack]);

  useEffect(() => () => void write("").catch(() => {}), [write]);

  /** Has the CLI go down its list, which shows only a part of it at a time. */
  const loadMore = useCallback(() => {
    const now = at.current;
    const known = menuRef.current;
    if (!known || now.ended || now.waitsUntil > 0 || typedRef.current === "" || known.more === 0) return;
    const shown = readSlashMenu(screenLines(sessionId), cli, typedRef.current)?.items.length ?? 0;
    if (shown === 0) return;
    const step = now.bigSteps ? Math.max(1, Math.min(Math.floor(shown / 2) - 1, known.more ?? Infinity)) : 1;
    const target = known.items.length - 1 + step;
    // After going round it is not known where the CLI is: typed again it starts at the top.
    const again = !now.bigSteps && now.row >= 0 ? typedRef.current : "";
    const from = again ? 0 : now.row;
    now.row = target;
    now.waitsUntil = Date.now() + SETTLE_MS;
    const keys = arrowKey(sessionId, "down").repeat(target - from);
    void (async () => {
      if (again) {
        await writeSession(sessionId, "\x7f".repeat(again.length) + again);
        await new Promise((r) => setTimeout(r, 150));
        if (typedRef.current !== again) return;
        now.waitsUntil = Date.now() + SETTLE_MS;
      }
      await writeSession(sessionId, keys);
    })().catch(() => {});
  }, [sessionId, cli]);

  loadMoreRef.current = loadMore;

  const usable = useMemo(() => {
    const items = menu?.items.filter((i) => !i.cut) ?? [];
    return menu && items.length > 0 ? { ...menu, items } : null;
  }, [menu]);
  return { menu: usable, loadMore, takeBack };
}
