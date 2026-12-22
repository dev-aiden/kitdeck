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

/**
 * WebKit on macOS types Hangul without composition events: "한" arrives as insertText "ㅎ", then
 * insertReplacementText "하" and "한". xterm.js ignores replacements, so only "ㅎ" got through.
 * This reads the hidden input instead and sends each syllable once it is finished.
 * Real compositions (Japanese, Chinese, other webviews) stay with xterm.js.
 */
export function attachHangulInput(term: Terminal, container: HTMLElement) {
  const textarea = term.textarea!;
  let state: TypedText = { sent: "", pending: "" };
  let composing = false;
  /** xterm.js already sent this key from its keypress event; the input event only echoes it. */
  let keySent = false;

  const overlay = document.createElement("div");
  overlay.className = "reynr-hangul";
  overlay.hidden = true;
  container.querySelector(".xterm-screen")?.appendChild(overlay);

  const draw = () => {
    overlay.hidden = !state.pending;
    if (!state.pending) return;
    const screen = overlay.parentElement!;
    const width = screen.clientWidth / term.cols;
    const height = screen.clientHeight / term.rows;
    const { cursorX, cursorY, baseY, viewportY } = term.buffer.active;
    overlay.textContent = state.pending;
    Object.assign(overlay.style, {
      left: `${Math.min(cursorX, term.cols - 2) * width}px`,
      top: `${(cursorY + baseY - viewportY) * height}px`,
      width: `${width * 2}px`,
      height: `${height}px`,
      lineHeight: `${height}px`,
      fontFamily: term.options.fontFamily,
      fontSize: `${term.options.fontSize}px`,
      color: term.options.theme?.foreground,
      background: term.options.theme?.background,
    });
  };

  const flush = () => {
    const { sent, pending } = state;
    if (!pending) return;
    state = { sent: sent + pending, pending: "" };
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
    if (next.data) term.input(next.data);
    draw();
  };
  const onCompositionStart = () => {
    flush();
    composing = true;
  };
  const onCompositionEnd = () => {
    // xterm.js reads the finished composition in a timeout of its own.
    setTimeout(() => setTimeout(() => (composing = false)));
  };

  // Capture on the container runs before xterm.js's own listeners on the input.
  const events: [string, (e: Event) => void][] = [
    ["beforeinput", onBeforeInput],
    ["input", onInput],
    ["compositionstart", onCompositionStart],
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
      if (composing || ev.isComposing) return false;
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
      overlay.remove();
    },
  };
}
