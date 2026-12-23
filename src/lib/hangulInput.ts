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

  /** Drop what the program has printed by now, which shows in how far the cursor went. */
  update(cursor: Cell) {
    if (cursor.y !== this.at.y || cursor.x < this.at.x) this.text = "";
    for (const char of this.text) {
      if (cursor.x - this.at.x < columns(char)) break;
      this.at.x += columns(char);
      this.text = this.text.slice(char.length);
    }
    if (!this.text) this.at = { ...cursor };
  }
}

/** Programs that print nothing (a password) or something else must not leave text behind. */
const PRINT_TIMEOUT_MS = 1000;

/**
 * Shows the text being typed with an input method, and keeps it until the program printed it.
 *
 * WebKit on macOS types Hangul without composition events: "한" arrives as insertText "ㅎ", then
 * insertReplacementText "하" and "한". xterm.js ignores replacements, so only "ㅎ" got through.
 * This reads the hidden input instead and sends each syllable once it is finished
 * (`replaces`). Real compositions (Japanese, Chinese, other webviews) are sent by xterm.js.
 */
export function attachHangulInput(term: Terminal, container: HTMLElement, replaces: boolean) {
  const textarea = term.textarea!;
  let state: TypedText = { sent: "", pending: "" };
  let composing = false;
  /** Text of a real composition, not sent yet. */
  let composed = "";
  const unprinted = new Unprinted();
  let printTimer: ReturnType<typeof setTimeout> | undefined;
  /** xterm.js already sent this key from its keypress event; the input event only echoes it. */
  let keySent = false;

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

  const draw = () => {
    unprinted.update(cursor());
    const text = unprinted.text + state.pending + composed;
    overlay.hidden = !text;
    if (!text) return;
    const screen = overlay.parentElement!;
    const width = screen.clientWidth / term.cols;
    const height = screen.clientHeight / term.rows;
    const chars = [...text];
    const total = chars.reduce((n, c) => n + columns(c), 0);
    overlay.replaceChildren(
      ...chars.map((char) => {
        const cell = document.createElement("span");
        cell.textContent = char;
        cell.style.width = `${columns(char) * width}px`;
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
      color: term.options.theme?.foreground,
      background: term.options.theme?.background,
    });
  };

  const keepUntilPrinted = (text: string) => {
    unprinted.add(text, cursor());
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
    term.input(pending);
  };

  const onBeforeInput = () => {
    // xterm.js empties the input by itself (Enter, blur), so start over from what is there now.
    if (!composing && !state.pending) state = { sent: textarea.value, pending: "" };
  };
  const onInput = (e: Event) => {
    const { isComposing, inputType } = e as InputEvent;
    // Pasted and dropped text has its own path in xterm.js.
    if (composing || isComposing || !/^(insert(Replacement)?Text|delete)/.test(inputType)) return;
    if (keySent) {
      keySent = false;
      state = { sent: textarea.value, pending: "" };
      return;
    }
    e.stopImmediatePropagation();
    const next = nextTyped(state, textarea.value);
    state = next.state;
    if (next.data.startsWith(DEL)) unprinted.text = "";
    else if (next.data) keepUntilPrinted(next.data);
    draw();
    if (next.data) term.input(next.data);
  };
  const onCompositionStart = () => {
    flush();
    composing = true;
  };
  const onCompositionUpdate = (e: Event) => {
    composed = (e as CompositionEvent).data;
    draw();
  };
  const onCompositionEnd = (e: Event) => {
    composed = "";
    const { data } = e as CompositionEvent;
    if (data) keepUntilPrinted(data);
    draw();
    // xterm.js reads the finished composition in a timeout of its own.
    setTimeout(() => setTimeout(() => (composing = false)));
  };

  // Capture on the container runs before xterm.js's own listeners on the input.
  const events: [string, (e: Event) => void][] = [
    ...(replaces
      ? ([
          ["beforeinput", onBeforeInput],
          ["input", onInput],
        ] as [string, (e: Event) => void][])
      : []),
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
      if (!replaces || composing || ev.isComposing) return false;
      if (ev.keyCode === 229 || HANGUL_TAIL.test(ev.key)) return true;
      const modifier = ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(ev.key);
      if (ev.type === "keydown" && !modifier) flush();
      if (ev.type === "keypress") {
        keySent = true;
        setTimeout(() => (keySent = false));
      }
      return false;
    },
    dispose() {
      for (const [name, fn] of events) container.removeEventListener(name, fn, true);
      cursorMoved.dispose();
      clearTimeout(printTimer);
      overlay.remove();
    },
  };
}
