import { Marked, Tokenizer, type Tokens } from "marked";

const LETTER = "\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
const MARK = "[\\p{P}\\p{S}]";
const BOLD = /^\*\*(?![\s*])((?:[^*`\\\n]|\\.|`[^`\n]*`)+?)\*\*(?!\*)/u;
const ENDS_IN_LETTER = new RegExp(`[${LETTER}]$`, "u");
const STARTS_WITH_LETTER = new RegExp(`^[${LETTER}]`, "u");
const ENDS_IN_MARK = new RegExp(`${MARK}$`, "u");
const STARTS_WITH_MARK = new RegExp(`^${MARK}`, "u");

/**
 * Markdown decides by spaces and punctuation whether ** begins or ends bold text. Korean writes its
 * particles without a space, so in **Settings > +**에서 the end is not taken for one and the stars
 * stay. Only those cases are read here; everything else is left to the usual rules.
 */
function boldNextToLetters(tokenizer: Tokenizer, src: string, before: string): Tokens.Strong | undefined {
  const found = BOLD.exec(src);
  if (!found || /\s$/.test(found[1])) return;
  const text = found[1];
  const end = ENDS_IN_MARK.test(text) && STARTS_WITH_LETTER.test(src.slice(found[0].length));
  const start = STARTS_WITH_MARK.test(text) && ENDS_IN_LETTER.test(before);
  if (!end && !start) return;
  return { type: "strong", raw: found[0], text, tokens: tokenizer.lexer.inlineTokens(text) };
}

const marked = new Marked({
  tokenizer: {
    emStrong(src, _masked, before = "") {
      return boldNextToLetters(this as unknown as Tokenizer, src, before) ?? false;
    },
    // One ~ is a range, as in 5~10 or 1,000~2,000. Only ~~ strikes out.
    del(src) {
      return /^~(?!~)/.test(src) ? undefined : false;
    },
  },
});

export const readMarkdown = (text: string) => marked.lexer(text);
