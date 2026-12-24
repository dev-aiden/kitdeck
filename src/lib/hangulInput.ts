import type { Terminal } from "@xterm/xterm";

const DEL = "\x7f";
const HANGUL_TAIL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]$/;

export interface TypedText {
  /** Text of the hidden input that the terminal already received. */
  sent: string;
  /** Last syllable, which the next key may still change. */
  pending: string;
}

/** What to send after the hidden input changed to `value`. The syllable being typed is held back. */
export function nextTyped(prev: TypedText, value: string): { state: TypedText; data: string } {
  let same = 0;
  while (same < prev.sent.length && prev.sent[same] === value[same]) same++;
  const pending = HANGUL_TAIL.exec(value.slice(same))?.[0] ?? "";
  const sent = value.slice(0, value.length - pending.length);
  return {
    state: { sent, pending },
    data: DEL.repeat([...prev.sent.slice(same)].length) + sent.slice(same),
  };
}

/** One letter of a key that needs no input method. */
const LATIN = /^[\x20-\x7e]$/;

/** Columns a character takes in the terminal. */
const columns = (char: string) =>
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}]/u.test(char) ? 2 : 1;

interface Cell {
  x: number;
  /** Counted from the top of the scrollback. */
  y: number;
}

/**
 * Text that was sent but is not on the screen yet, because the program has to print it first.
 * Without it a finished syllable would vanish for a moment, with the next one drawn in its place.
 */
export class Unprinted {
  text = "";
  at: Cell = { x: 0, y: 0 };

  add(text: string, cursor: Cell) {
    if (!this.text) this.at = { ...cursor };
    this.text += text;
  }

  /**
   * Drop what the program has printed by now, which is read from the screen (`charAt`). The cursor
   * only counts once it rests: an agent that redraws moves it all over the screen, and following it
   * there leaves a gap in the text or hides it.
   */
  update(cursor: Cell, charAt: (at: Cell) => string, rests: boolean) {
    for (const char of this.text) {
      if (charAt(this.at) !== char) break;
      this.at.x += columns(char);
      this.text = this.text.slice(char.length);
    }
    if (rests && (cursor.x !== this.at.x || cursor.y !== this.at.y)) {
      this.text = "";
      this.at = { ...cursor };
    }
  }
}

/** Programs that print nothing (a password) or something else must not leave text behind. */
const PRINT_TIMEOUT_MS = 1000;
/** Longer than the pause between two parts of one redraw. */
const REST_MS = 50;

/**
 * Shows the text being typed with an input method, and keeps it until the program printed it.
 *
 * WebKit on macOS types Hangul without composition events: "한" arrives as insertText "ㅎ", then
 * insertReplacementText "하" and "한". xterm.js ignores replacements, so only "ㅎ" got through.
 * This reads the hidden input instead and sends each syllable once it is finished.
 *
 * Real compositions (Windows, Japanese, Chinese) are sent from here too. xterm.js reads them in a
 * timeout, and loses syllables when the next one ends before it has run on a busy screen.
 */
export function attachHangulInput(term: Terminal, container: HTMLElement) {
  const textarea = term.textarea!;
  let state: TypedText = { sent: "", pending: "" };
  let composing = false;
  /** Text of a real composition, not sent yet. */
  let composed = "";
  /** A key that is not part of the composition had it sent before it ended. */
  let sentEarly = false;
  const unprinted = new Unprinted();
  let printTimer: ReturnType<typeof setTimeout> | undefined;
  /** xterm.js already sent this key from its keypress event; the input event only echoes it. */
  let keySent = "";

  const overlay = document.createElement("div");
  overlay.className = "reynr-hangul";
  overlay.hidden = true;
  container.querySelector(".xterm-screen")?.appendChild(overlay);

  // Ours replaces the view of xterm.js, which has the same gap.
  container.classList.add("reynr-ime");

  const cursor = (): Cell => {
    const { cursorX, cursorY, baseY } = term.buffer.active;
    return { x: cursorX, y: cursorY + baseY };
  };

  const charAt = ({ x, y }: Cell) => term.buffer.active.getLine(y)?.getCell(x)?.getChars() ?? "";

  let last = cursor();
  /** Where the cursor last stayed for a while. */
  let rest = last;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  const followCursor = () => {
    const now = cursor();
    if (now.x === last.x && now.y === last.y) return;
    last = now;
    clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      rest = last;
      draw();
    }, REST_MS);
  };
  /** Text starts where the last one ended, unless something else, such as a Latin letter, went there since. */
  const place = () => {
    followCursor();
    if (unprinted.text || state.pending || composed) return;
    if (charAt(unprinted.at).trim() && last.y === unprinted.at.y) unprinted.at = { ...last };
  };

  const draw = () => {
    followCursor();
    unprinted.update(last, charAt, rest.x === last.x && rest.y === last.y);
    const text = unprinted.text + state.pending + composed;
    overlay.hidden = !text;
    if (!text) return;
    const screen = overlay.parentElement!;
    const width = screen.clientWidth / term.cols;
    const height = screen.clientHeight / term.rows;
    const chars = [...text];
    const onlyLatin = chars.every((c) => LATIN.test(c));
    const total = chars.reduce((n, c) => n + columns(c), 0);
    overlay.replaceChildren(
      ...chars.map((char) => {
        const cell = document.createElement("span");
        cell.textContent = char;
        cell.style.width = `${columns(char) * width}px`;
        cell.style.background = term.options.theme?.background ?? "";
        if (onlyLatin) cell.style.visibility = "hidden";
        return cell;
      })
    );
    Object.assign(overlay.style, {
      left: `${Math.max(0, Math.min(unprinted.at.x, term.cols - total)) * width}px`,
      top: `${(unprinted.at.y - term.buffer.active.viewportY) * height}px`,
      height: `${height}px`,
      lineHeight: `${height}px`,
      fontFamily: term.options.fontFamily,
      fontSize: `${term.options.fontSize}px`,
      fontWeight: `${term.options.fontWeight}`,
      color: term.options.theme?.foreground,
    });
  };

  const keepUntilPrinted = (text: string) => {
    unprinted.add(text, unprinted.at);
    clearTimeout(printTimer);
    printTimer = setTimeout(() => {
      unprinted.text = "";
      draw();
    }, PRINT_TIMEOUT_MS);
  };

  const flush = () => {
    const { sent, pending } = state;
    if (!pending) return;
    state = { sent: sent + pending, pending: "" };
    keepUntilPrinted(pending);
    draw();
    pass(pending);
  };

  /** Set while this file sends, so that `onKeys` only hears what xterm.js sends for a key. */
  let sending = false;
  const pass = (data: string) => {
    sending = true;
    term.input(data);
    sending = false;
  };
  const send = (text: string) => {
    if (!text) return;
    keepUntilPrinted(text);
    pass(text);
  };
  /**
   * Latin letters take their place too, or a syllable typed right after them would be put where
   * they are about to be printed. Alone they are not drawn: it could be a password.
   */
  const onKeys = term.onData((data) => {
    if (sending) return;
    if (LATIN.test(data)) {
      place();
      keepUntilPrinted(data);
    } else unprinted.text = "";
  });

  const onBeforeInput = () => {
    // xterm.js empties the input by itself (Enter, blur), so start over from what is there now.
    if (!composing && !state.pending) state = { sent: textarea.value, pending: "" };
  };
  const onInput = (e: Event) => {
    const { isComposing, inputType } = e as InputEvent;
    if (composing || isComposing) return;
    // Enter that the input method kept for itself, to finish the syllable.
    if (/^insert(LineBreak|Paragraph)$/.test(inputType)) {
      e.stopImmediatePropagation();
      flush();
      textarea.value = "";
      state = { sent: "", pending: "" };
      pass("\r");
      return;
    }
    // Pasted and dropped text has its own path in xterm.js.
    if (!/^(insert(Replacement)?Text|delete)/.test(inputType)) return;
    if (keySent && keySent === (e as InputEvent).data) {
      keySent = "";
      state = { sent: textarea.value, pending: "" };
      return;
    }
    e.stopImmediatePropagation();
    const next = nextTyped(state, textarea.value);
    place();
    state = next.state;
    if (next.data.startsWith(DEL)) unprinted.text = "";
    else if (next.data) keepUntilPrinted(next.data);
    draw();
    if (next.data) pass(next.data);
  };
  // xterm.js must not see these, or it would send the text a second time.
  const onCompositionStart = (e: Event) => {
    e.stopImmediatePropagation();
    flush();
    composing = true;
    sentEarly = false;
  };
  const onCompositionUpdate = (e: Event) => {
    e.stopImmediatePropagation();
    if (sentEarly) return;
    place();
    composed = (e as CompositionEvent).data;
    draw();
  };
  const onCompositionEnd = (e: Event) => {
    e.stopImmediatePropagation();
    composing = false;
    place();
    composed = "";
    state = { sent: textarea.value, pending: "" };
    if (!sentEarly) send((e as CompositionEvent).data);
    draw();
  };

  // Capture on the container runs before xterm.js's own listeners on the input.
  const events: [string, (e: Event) => void][] = [
    ["beforeinput", onBeforeInput],
    ["input", onInput],
    ["compositionstart", onCompositionStart],
    ["compositionupdate", onCompositionUpdate],
    ["compositionend", onCompositionEnd],
    ["paste", flush],
    ["blur", flush],
  ];
  for (const [name, fn] of events) container.addEventListener(name, fn, true);
  const cursorMoved = term.onRender(draw);

  return {
    flush,
    /** For xterm's key handler: true when the key only feeds the input method. */
    ownsKey(ev: KeyboardEvent): boolean {
      const shortcut = ev.ctrlKey || ev.metaKey;
      if (ev.type !== "keypress" && !shortcut && (ev.keyCode === 229 || HANGUL_TAIL.test(ev.key))) return true;
      const modifier = ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(ev.key);
      if (ev.type === "keydown" && !modifier) {
        flush();
        if (composing && composed) {
          const text = composed;
          composed = "";
          sentEarly = true;
          send(text);
        }
        // The line goes away with Enter, and what is still shown above it would stay behind.
        if (ev.key === "Enter") unprinted.text = "";
      }
      // In Korean mode the key of a shortcut can arrive as one of the input method, without its letter.
      const letter = /^Key([A-Z])$/.exec(ev.code)?.[1];
      if (ev.keyCode === 229 && letter && ev.ctrlKey && !ev.metaKey && !ev.altKey && /Mac/.test(navigator.userAgent)) {
        ev.preventDefault();
        if (ev.type === "keydown") pass(String.fromCharCode(letter.charCodeAt(0) - 64));
        return true;
      }
      if (ev.type === "keypress") {
        // Its keydown can look like one of the input method, and then did not send the syllable.
        flush();
        keySent = ev.key;
        setTimeout(() => (keySent = ""));
      }
      return false;
    },
    dispose() {
      for (const [name, fn] of events) container.removeEventListener(name, fn, true);
      cursorMoved.dispose();
      onKeys.dispose();
      clearTimeout(printTimer);
      clearTimeout(restTimer);
      overlay.remove();
    },
  };
}
