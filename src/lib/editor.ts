import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { LineEnding } from "./fileTabs";
import { nameLinks } from "./nameLinks";
import type { UiLanguage } from "./settings";
import type { NameAt } from "./symbols";

/** Colours come from the tokens in index.css, so both themes follow without rebuilding the editor. */
const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--color-zinc-200)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--editor-font)", fontSize: "var(--editor-size)", lineHeight: "1.6" },
  ".cm-content": { caretColor: "var(--color-blue-300)", padding: "8px 0" },
  ".cm-cursor": { borderLeftColor: "var(--color-blue-300)", borderLeftWidth: "2px" },
  ".cm-gutters": {
    backgroundColor: "var(--color-zinc-950)",
    color: "var(--color-zinc-500)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": { cursor: "pointer", padding: "0 8px 0 12px" },
  ".cm-lineNumbers .cm-gutterElement:hover": { color: "var(--color-blue-300)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--color-zinc-500) 9%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-zinc-200)" },
  "& .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--color-blue-500) 38%, transparent)",
  },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--color-blue-500) 22%, transparent)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--color-amber-400) 30%, transparent)" },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in srgb, var(--color-amber-400) 65%, transparent)",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in srgb, var(--color-blue-500) 35%, transparent)",
  },
  ".cm-panels": {
    backgroundColor: "var(--color-zinc-900)",
    color: "var(--color-zinc-200)",
    fontFamily: "var(--font-sans)",
  },
  ".cm-panels-top": { borderBottom: "1px solid var(--color-hairline)" },
  ".cm-panel.cm-search": { padding: "6px 28px 6px 10px", fontSize: "12px" },
  ".cm-panel.cm-search label": { fontSize: "11px", color: "var(--color-zinc-400)" },
  ".cm-textfield": {
    backgroundColor: "var(--color-zinc-950)",
    border: "1px solid var(--color-zinc-700)",
    borderRadius: "6px",
    fontSize: "12px",
    padding: "3px 7px",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--color-zinc-800)",
    border: "none",
    borderRadius: "6px",
    fontSize: "11px",
    padding: "4px 8px",
  },
  ".cm-name-link, .cm-name-link *": {
    color: "var(--color-blue-300) !important",
    textDecoration: "underline",
    textUnderlineOffset: "3px",
    cursor: "pointer",
  },
  // Comparison
  "&.cm-merge-a .cm-changedLine": {
    backgroundColor: "color-mix(in srgb, var(--color-rose-400) 13%, transparent)",
  },
  "&.cm-merge-b .cm-changedLine": {
    backgroundColor: "color-mix(in srgb, var(--color-emerald-400) 13%, transparent)",
  },
  "&.cm-merge-a .cm-changedText": {
    background: "color-mix(in srgb, var(--color-rose-400) 32%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-merge-b .cm-changedText": {
    background: "color-mix(in srgb, var(--color-emerald-400) 30%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-merge-a .cm-changedLineGutter": { background: "var(--color-rose-400)" },
  "&.cm-merge-b .cm-changedLineGutter": { background: "var(--color-emerald-400)" },
  ".cm-deletedChunk": {
    backgroundColor: "color-mix(in srgb, var(--color-rose-400) 13%, transparent)",
    paddingLeft: "6px",
  },
  ".cm-deletedChunk .cm-deletedText": {
    background: "color-mix(in srgb, var(--color-rose-400) 32%, transparent)",
    borderRadius: "2px",
  },
  ".cm-collapsedLines": {
    background: "var(--color-zinc-900)",
    color: "var(--color-zinc-400)",
    fontFamily: "var(--font-sans)",
    fontSize: "11px",
    padding: "4px 10px",
  },
  ".cm-collapsedLines:hover": { color: "var(--color-blue-300)" },
});

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: "var(--color-sky-300)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--color-emerald-300)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--color-amber-300)" },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName], color: "var(--color-blue-300)" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "var(--color-zinc-50)",
  },
  { tag: [tags.attributeName, tags.meta], color: "var(--color-amber-300)" },
  { tag: [tags.comment, tags.quote], color: "var(--color-zinc-500)", fontStyle: "italic" },
  { tag: tags.heading, color: "var(--color-zinc-50)", fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--color-blue-300)" },
  { tag: tags.invalid, color: "var(--color-rose-300)" },
]);

const KO_PHRASES = {
  Find: "찾기",
  Replace: "바꾸기",
  next: "다음",
  previous: "이전",
  all: "모두 선택",
  "match case": "대소문자 구분",
  regexp: "정규식",
  "by word": "단어 단위",
  replace: "바꾸기",
  "replace all": "모두 바꾸기",
  close: "닫기",
  "current match": "현재 결과",
  "on line": "줄",
  "Go to line": "줄로 이동",
  go: "이동",
  "replaced $ matches": "$개를 바꿨습니다",
  "replaced match on line $": "$번째 줄을 바꿨습니다",
  "$ unchanged lines": "바뀌지 않은 $줄 펼치기",
};

export interface EditorOptions {
  lang: UiLanguage;
  eol: LineEnding;
  readOnly: boolean;
  onSave: () => void;
  onLineClick: (view: EditorView, line: number) => void;
  /** The user asked where a name is defined or used. */
  onName: (at: NameAt) => void;
}

/** Everything an editor pane needs except its language, which loads on demand. */
export function editorExtensions({ lang, eol, readOnly, onSave, onLineClick, onName }: EditorOptions): Extension {
  return [
    theme,
    syntaxHighlighting(highlight),
    lineNumbers({
      domEventHandlers: {
        mousedown(view, block) {
          onLineClick(view, view.state.doc.lineAt(block.from).number);
          return true;
        },
      },
    }),
    history(),
    drawSelection(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    highlightSelectionMatches(),
    nameLinks(onName),
    search({ top: true }),
    keymap.of([
      { key: "Mod-s", preventDefault: true, run: () => (onSave(), true) },
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    // Keep stray "\r" as text in mixed files, or saving would rewrite their line endings.
    eol === "mixed" ? EditorState.lineSeparator.of("\n") : [],
    readOnly ? EditorState.readOnly.of(true) : [],
    lang === "ko" ? EditorState.phrases.of(KO_PHRASES) : [],
    EditorView.contentAttributes.of({ spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
  ];
}

/** Colour the code once its language has loaded; unknown files stay plain text. */
export function loadLanguage(path: string, language: Compartment, views: () => EditorView[]): void {
  const name = path.split("/").pop() ?? path;
  void LanguageDescription.matchFilename(languages, name)
    ?.load()
    .then((support) => {
      views().forEach((v) => v.dispatch({ effects: language.reconfigure(support) }));
    })
    .catch(() => {});
}
