import { createContext, lazy, memo, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import type { Token, Tokens } from "marked";
import { LineIcon, type LineIconName } from "./Icons";
import { tr } from "../lib/i18n";
import { readMarkdown } from "../lib/markdown";
import type { UiLanguage } from "../lib/settings";
import { openExternalUrl } from "../lib/tauri";

const Diagram = lazy(() => import("./Diagram"));

/** With a `label`, a small button with an icon that only names itself to those who point at it. */
export function CopyButton({ text, lang, label }: { text: string; lang: UiLanguage; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const now = copied ? tr(lang, "복사됨", "Copied") : (label ?? tr(lang, "복사", "Copy"));
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
      className={label ? "reynr-icon-btn text-zinc-500" : "reynr-copy"}
      aria-label={label && now}
      title={label && now}
    >
      {label ? <LineIcon name={copied ? "check" : "copy"} /> : now}
    </button>
  );
}

function CodeBlock({ code, info, lang }: { code: string; info: string; lang: UiLanguage }) {
  const [colored, setColored] = useState<ReactNode[] | null>(null);
  useEffect(() => {
    let stale = false;
    setColored(null);
    const language = info ? LanguageDescription.matchLanguageName(languages, info, true) : null;
    // Very long blocks stay plain so that the page opens at once.
    if (!language || code.length > 50_000) return;
    void language
      .load()
      .then((support) => {
        if (stale) return;
        const parts: ReactNode[] = [];
        highlightCode(
          code,
          support.language.parser.parse(code),
          classHighlighter,
          (text, classes) =>
            parts.push(classes ? <span key={parts.length} className={classes}>{text}</span> : text),
          () => parts.push("\n")
        );
        setColored(parts);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [code, info]);
  return (
    <figure className="reynr-code">
      <figcaption>
        <span>{info || tr(lang, "텍스트", "text")}</span>
        <CopyButton text={code} lang={lang} />
      </figcaption>
      <pre>
        {/* As high as its lines even while the colored text takes the place of the plain one. WebKit
            would scroll the chat up for that moment. The line height is that of .reynr-code pre. */}
        <code className="block" style={{ minHeight: `${code.split("\n").length * 1.7}em` }}>
          {colored ?? code}
        </code>
      </pre>
    </figure>
  );
}

function Code(props: { code: string; info: string; lang: UiLanguage }) {
  const block = <CodeBlock {...props} />;
  if (props.info.toLowerCase() !== "mermaid") return block;
  return (
    <Suspense fallback={block}>
      <Diagram code={props.code} lang={props.lang} fallback={block} />
    </Suspense>
  );
}

/** Lets a document of the project show its own pictures and lead to its other files. */
export interface DocumentFiles {
  loadImage: (href: string) => Promise<string>;
  /** Null when the link does not lead to a file of the project. */
  open: (href: string) => (() => void) | null;
}
const Files = createContext<DocumentFiles | null>(null);

function LinkOrImage({ image, href, children }: { image: boolean; href: string; children: ReactNode }) {
  const files = useContext(Files);
  const remote = /^https?:\/\//i.test(href);
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!image || remote || !files) return;
    let stale = false;
    void files.loadImage(href).then((url) => !stale && setPicture(url)).catch(() => {});
    return () => {
      stale = true;
    };
  }, [image, remote, href, files]);
  if (picture) return <img src={picture} alt={typeof children === "string" ? children : ""} />;
  // Remote pictures are not loaded: opening an answer must not contact other servers.
  const go = remote ? () => void openExternalUrl(href) : image ? null : files?.open(href);
  if (!go) return <span title={href}>{children}</span>;
  return (
    <a
      href={href}
      title={href}
      onClick={(e) => {
        e.preventDefault();
        go();
      }}
    >
      {children}
    </a>
  );
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": "\u00a0",
};
const plain = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]);

const ALERT_RE = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/i;
const ALERTS: Record<string, { ko: string; en: string; tone: string; icon: LineIconName }> = {
  NOTE: { ko: "참고", en: "Note", tone: "info", icon: "chat" },
  TIP: { ko: "팁", en: "Tip", tone: "info", icon: "chat" },
  IMPORTANT: { ko: "중요", en: "Important", tone: "warn", icon: "warning" },
  WARNING: { ko: "주의", en: "Warning", tone: "warn", icon: "warning" },
  CAUTION: { ko: "위험", en: "Caution", tone: "danger", icon: "warning" },
};

function inline(tokens: Token[] | undefined, lead = false): ReactNode[] {
  return (tokens ?? []).map((token, i) => {
    switch (token.type) {
      case "strong": {
        // "**결론:** …" opens a paragraph like a small title.
        const isLead = lead && i === 0 && /[:：]\s*$/.test(token.text);
        return (
          <strong key={i} className={isLead ? "reynr-lead" : undefined}>
            {inline(token.tokens)}
          </strong>
        );
      }
      case "em":
        return <em key={i}>{inline(token.tokens)}</em>;
      case "del":
        return <del key={i}>{inline(token.tokens)}</del>;
      case "codespan":
        return <code key={i}>{token.text}</code>;
      case "br":
        return <br key={i} />;
      case "image":
      case "link": {
        const href = String(token.href ?? "");
        return (
          <LinkOrImage key={i} image={token.type === "image"} href={href}>
            {token.type === "link" ? inline(token.tokens) : token.text || href}
          </LinkOrImage>
        );
      }
      case "text":
        return "tokens" in token && token.tokens ? (
          <span key={i}>{inline(token.tokens, lead && i === 0)}</span>
        ) : (
          plain(token.text)
        );
      case "escape":
        return token.text;
      default:
        // HTML is shown as written, never run.
        return token.raw;
    }
  });
}

function Blocks({ tokens, lang }: { tokens: Token[]; lang: UiLanguage }) {
  return tokens.map((token, i) => {
    switch (token.type) {
      case "space":
      case "def":
        return null;
      case "heading": {
        const Tag = `h${Math.min(token.depth, 4)}` as "h1" | "h2" | "h3" | "h4";
        return <Tag key={i}>{inline(token.tokens)}</Tag>;
      }
      case "paragraph":
        return <p key={i}>{inline(token.tokens, true)}</p>;
      case "code":
        return <Code key={i} code={token.text} info={(token.lang ?? "").split(/\s/)[0]} lang={lang} />;
      case "hr":
        return <hr key={i} />;
      case "list": {
        const list = token as Tokens.List;
        const items = list.items.map((item, j) => (
          <li key={j} className={item.task ? "reynr-task" : undefined}>
            {item.task && <input type="checkbox" checked={Boolean(item.checked)} aria-label={tr(lang, "할 일", "Task")} readOnly disabled />}
            <Blocks tokens={item.tokens.filter((t) => t.type !== "checkbox")} lang={lang} />
          </li>
        ));
        return list.ordered ? (
          <ol key={i} start={Number(list.start) || 1}>{items}</ol>
        ) : (
          <ul key={i}>{items}</ul>
        );
      }
      case "blockquote": {
        const quote = token as Tokens.Blockquote;
        const kind = ALERTS[ALERT_RE.exec(quote.text)?.[1].toUpperCase() ?? ""];
        if (!kind) {
          return (
            <blockquote key={i}>
              <Blocks tokens={quote.tokens} lang={lang} />
            </blockquote>
          );
        }
        return (
          <aside key={i} className="reynr-alert" data-tone={kind.tone}>
            <p className="reynr-alert-title">
              <LineIcon name={kind.icon} />
              {tr(lang, kind.ko, kind.en)}
            </p>
            <Blocks tokens={readMarkdown(quote.text.replace(ALERT_RE, ""))} lang={lang} />
          </aside>
        );
      }
      case "table": {
        const table = token as Tokens.Table;
        return (
          <div key={i} className="reynr-table">
            <table>
              <thead>
                <tr>
                  {table.header.map((cell, j) => (
                    <th key={j} style={{ textAlign: cell.align ?? undefined }}>{inline(cell.tokens)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, j) => (
                      <td key={j} style={{ textAlign: cell.align ?? undefined }}>{inline(cell.tokens)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "text":
        // The line of a list item without blank lines around it.
        return <span key={i}>{inline((token as Tokens.Text).tokens ?? [token], true)}</span>;
      default:
        return <p key={i}>{token.raw.trim()}</p>;
    }
  });
}

/** Draws an answer as elements only: nothing in it can run or load anything from outside. */
export const Markdown = memo(function Markdown({
  text,
  lang,
  files = null,
}: {
  text: string;
  lang: UiLanguage;
  files?: DocumentFiles | null;
}) {
  return (
    <Files.Provider value={files}>
      <div className="reynr-prose">
        <Blocks tokens={readMarkdown(text)} lang={lang} />
      </div>
    </Files.Provider>
  );
});
