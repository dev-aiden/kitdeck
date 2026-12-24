import type { Terminal } from "@xterm/xterm";

const DEL = "\x7f";
const HANGUL = /^[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]*$/;

/** WebKit keeps a space at the end of the input as U+00A0 and turns it back when a letter follows. */
const characters = (text: string) => [...text.replace(/\u00a0/g, " ")];

/**
 * What to send so that a program holding `before` ends up with `after`: deletions, then new text.
 * A deletion too many removes a number, because xterm.js sends those without the hidden input.
 */
export function typedChange(before: string, after: string): string {
  const a = characters(before);
  const b = characters(after);
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  return DEL.repeat(a.length - same) + b.slice(same).join("");
}

/**
 * Korean typing, sent as it changes: "ㅎ", then a deletion and "하", then a deletion and "한". The
 * program draws the unfinished syllable itself, as it does with Latin letters. Nothing is held back
 * and nothing is drawn over the terminal, so no syllable can get lost or stand in the wrong place.
 *
 * WebKit on macOS types Hangul without composition events: "한" arrives as insertText "ㅎ", then
 * insertReplacementText "하" and "한". xterm.js ignores replacements, so the hidden input is read
 * here instead.
 *
 * Compositions of other languages (Japanese, Chinese) show their text at the cursor and are sent
 * when they end. xterm.js reads compositions in a timeout, and loses text on a busy screen.
 */
export function attachHangulInput(term: Terminal, container: HTMLElement) {
  const textarea = term.textarea!;
  /** Text of the hidden input before the change that is about to come. */
  let before = textarea.value;
  let composing = false;
  /** Text of the composition, and how much of it the program already has. */
  let composed = "";
  let composedSent = "";
  /** A key that is not part of the composition had it sent before it ended. */
  let endedEarly = false;
  /** xterm.js already sent this key from its keypress event; the input event only echoes it. */
  let keySent = "";

  const overlay = document.createElement("div");
  overlay.className = "reynr-composing";
  overlay.hidden = true;
  const screen = container.querySelector<HTMLElement>(".xterm-screen")!;
  screen.appendChild(overlay);
  // Ours replaces the view of xterm.js.
  container.classList.add("reynr-ime");

  const pass = (data: string) => {
    if (data) term.input(data);
  };

  const draw = () => {
    const text = composing && !endedEarly && !HANGUL.test(composed) ? composed : "";
    overlay.hidden = !text;
    if (!text) return;
    const { cursorX, cursorY, baseY, viewportY } = term.buffer.active;
    const height = screen.clientHeight / term.rows;
    overlay.textContent = text;
    Object.assign(overlay.style, {
      left: `${(cursorX * screen.clientWidth) / term.cols}px`,
      top: `${(cursorY + baseY - viewportY) * height}px`,
      lineHeight: `${height}px`,
      fontFamily: term.options.fontFamily,
      fontSize: `${term.options.fontSize}px`,
      background: term.options.theme?.background,
      color: term.options.theme?.foreground,
    });
  };

  const sendComposed = (text: string) => {
    pass(typedChange(composedSent, text));
    composedSent = text;
  };

  const onBeforeInput = () => {
    before = textarea.value;
  };
  const onInput = (e: Event) => {
    const { isComposing, inputType, data } = e as InputEvent;
    if (composing || isComposing) return;
    // Enter that the input method kept for itself, to finish the syllable.
    if (/^insert(LineBreak|Paragraph)$/.test(inputType)) {
      e.stopImmediatePropagation();
      textarea.value = "";
      pass("\r");
      return;
    }
    // Pasted and dropped text has its own path in xterm.js.
    if (!/^(insert(Replacement)?Text|delete)/.test(inputType)) return;
    if (keySent && keySent === data) {
      keySent = "";
      return;
    }
    e.stopImmediatePropagation();
    pass(typedChange(before, textarea.value));
    before = textarea.value;
  };
  // xterm.js must not see these, or it would send the text a second time.
  const onCompositionStart = (e: Event) => {
    e.stopImmediatePropagation();
    composing = true;
    endedEarly = false;
    composed = "";
    composedSent = "";
  };
  const onCompositionUpdate = (e: Event) => {
    e.stopImmediatePropagation();
    if (endedEarly) return;
    composed = (e as CompositionEvent).data;
    if (HANGUL.test(composed)) sendComposed(composed);
    draw();
  };
  const onCompositionEnd = (e: Event) => {
    e.stopImmediatePropagation();
    composing = false;
    if (!endedEarly) sendComposed((e as CompositionEvent).data);
    draw();
  };

  // Capture on the container runs before xterm.js's own listeners on the input.
  const events: [string, (e: Event) => void][] = [
    ["beforeinput", onBeforeInput],
    ["input", onInput],
    ["compositionstart", onCompositionStart],
    ["compositionupdate", onCompositionUpdate],
    ["compositionend", onCompositionEnd],
  ];
  for (const [name, fn] of events) container.addEventListener(name, fn, true);
  const rendered = term.onRender(draw);

  return {
    /** For xterm's key handler: true when the key only feeds the input method. */
    ownsKey(ev: KeyboardEvent): boolean {
      const shortcut = ev.ctrlKey || ev.metaKey;
      const fromInputMethod = ev.keyCode === 229 || (ev.key.length === 1 && ev.key > "\x7f" && HANGUL.test(ev.key));
      if (ev.type !== "keypress" && !shortcut && fromInputMethod) return true;
      const modifier = ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(ev.key);
      if (ev.type === "keydown" && !modifier && composing && !endedEarly) {
        sendComposed(composed);
        endedEarly = true;
        draw();
      }
      // In Korean mode the key of a shortcut can arrive as one of the input method, without its letter.
      const letter = /^Key([A-Z])$/.exec(ev.code)?.[1];
      if (ev.keyCode === 229 && letter && ev.ctrlKey && !ev.metaKey && !ev.altKey && /Mac/.test(navigator.userAgent)) {
        ev.preventDefault();
        if (ev.type === "keydown") pass(String.fromCharCode(letter.charCodeAt(0) - 64));
        return true;
      }
      if (ev.type === "keypress") {
        keySent = ev.key;
        setTimeout(() => (keySent = ""));
      }
      return false;
    },
    dispose() {
      for (const [name, fn] of events) container.removeEventListener(name, fn, true);
      rendered.dispose();
      overlay.remove();
    },
  };
}
