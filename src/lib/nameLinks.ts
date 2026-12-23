import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet } from "@codemirror/view";
import { isMember, nameRange, type NameAt } from "./symbols";
import { isMacOS } from "./tauri";

function nameAt(state: EditorState, pos: number): (NameAt & { from: number; to: number }) | null {
  const line = state.doc.lineAt(pos);
  const range = nameRange(line.text, pos - line.from);
  if (!range) return null;
  const name = line.text.slice(range.from, range.to);
  // Words of the language itself, and words in comments and strings, lead nowhere.
  const token = syntaxTree(state).resolveInner(line.from + range.from, 1).name;
  if (token === name || /comment|keyword|string/i.test(token)) return null;
  return {
    name,
    line: line.number,
    member: isMember(line.text.slice(0, range.from)),
    from: line.from + range.from,
    to: line.from + range.to,
  };
}

const setLink = StateEffect.define<{ from: number; to: number } | null>();
const linkMark = Decoration.mark({ class: "cm-name-link" });
const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) value = Decoration.none;
    for (const e of tr.effects) {
      if (e.is(setLink)) value = e.value ? Decoration.set(linkMark.range(e.value.from, e.value.to)) : Decoration.none;
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const held = (e: MouseEvent | KeyboardEvent) => (isMacOS() ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey;

/** ⌘/Ctrl+click or F12 on a name. Holding the key underlines the name under the mouse. */
export function nameLinks(onName: (at: NameAt) => void): Extension {
  const under = (view: EditorView, e: MouseEvent) => {
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    return pos === null ? null : nameAt(view.state, pos);
  };
  const hover = ViewPlugin.define(
    (view) => {
      let mouse: MouseEvent | null = null;
      let shown: number | null = null;
      const show = (at: { from: number; to: number } | null) => {
        if ((at?.from ?? null) === shown) return;
        shown = at?.from ?? null;
        view.dispatch({ effects: setLink.of(at) });
      };
      const move = (e: MouseEvent) => {
        mouse = e;
        show(held(e) ? under(view, e) : null);
      };
      const leave = () => {
        mouse = null;
        show(null);
      };
      const key = (e: KeyboardEvent) => mouse && show(held(e) ? under(view, mouse) : null);
      const blur = () => show(null);
      view.contentDOM.addEventListener("mousemove", move);
      view.contentDOM.addEventListener("mouseleave", leave);
      window.addEventListener("keydown", key);
      window.addEventListener("keyup", key);
      window.addEventListener("blur", blur);
      return {
        update(u) {
          if (u.docChanged) shown = null;
        },
        destroy() {
          view.contentDOM.removeEventListener("mousemove", move);
          view.contentDOM.removeEventListener("mouseleave", leave);
          window.removeEventListener("keydown", key);
          window.removeEventListener("keyup", key);
          window.removeEventListener("blur", blur);
        },
      };
    }
  );
  return [
    linkField,
    hover,
    // ⌘/Ctrl+click added a second cursor. As in other editors, that is Alt+click now.
    EditorView.clickAddsSelectionRange.of((e) => e.altKey),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (e.button !== 0 || !held(e)) return false;
        const at = under(view, e);
        if (!at) return false;
        e.preventDefault();
        onName(at);
        return true;
      },
    }),
    keymap.of([
      {
        key: "F12",
        run: (view) => {
          const at = nameAt(view.state, view.state.selection.main.head);
          if (at) onName(at);
          return true;
        },
      },
    ]),
  ];
}
