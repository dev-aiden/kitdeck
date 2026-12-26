/** Lines that stand apart from the next with an empty line, as in the answer. */
const APART = ":is(.reynr-prose, .reynr-prose blockquote, .reynr-prose aside) > *";

const numberOf = (item: Element): number => {
  const list = item.parentElement as HTMLOListElement;
  return (list.start || 1) + [...list.children].filter((e) => e.tagName === "LI").indexOf(item);
};

/** Whether the range has everything of an item from its first letter on. */
function fromStart(item: Element, range: Range): boolean {
  if (range.startContainer === item || !item.contains(range.startContainer)) return true;
  const before = document.createRange();
  before.setStart(item, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return !before.toString().trim();
}

/**
 * What is selected in an answer, as it looks: with the numbers and marks of lists, which the browser
 * only draws, the boxes of tasks, and the columns of tables apart.
 */
export function rangeText(range: Range): string {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) return range.toString();
  const read = (node: Node): string => {
    if (!range.intersectsNode(node)) return "";
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? "";
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : text.length;
      const part = text.slice(from, to);
      return /^(pre|break)/.test(getComputedStyle(node.parentElement!).whiteSpace) ? part : part.replace(/[ \t\n]+/g, " ");
    }
    if (!(node instanceof HTMLElement)) return "";
    if (node.tagName === "BR") return "\n";
    if (node.tagName === "HR") return "---";
    if (node instanceof HTMLInputElement) return node.type === "checkbox" ? (node.checked ? "[x] " : "[ ] ") : "";
    const style = getComputedStyle(node);
    // Buttons and labels of the app cannot be selected either.
    if (style.display === "none" || style.visibility === "hidden" || /^(BUTTON|FIGCAPTION)$/.test(node.tagName) || (style.webkitUserSelect || style.userSelect) === "none") return "";
    if (node.tagName === "TR") return [...node.children].filter((c) => range.intersectsNode(c)).map((c) => read(c).trim()).join("\t");
    const inside = join(node);
    if (node.tagName === "BLOCKQUOTE") return inside.replace(/^/gm, "> ");
    if (node.tagName !== "LI") return inside;
    const mark = !fromStart(node, range) ? "" : node.parentElement?.tagName === "OL" ? `${numberOf(node)}. ` : "- ";
    return mark + inside.replace(/\n(?=.)/g, `\n${" ".repeat(mark.length || 2)}`);
  };
  const join = (parent: Node): string => {
    let text = "";
    let wasBlock = false;
    let wasApart = false;
    for (const child of parent.childNodes) {
      const part = read(child);
      const element = child instanceof HTMLElement ? child : null;
      if (!part || (!part.trim() && element?.tagName !== "BR" && !text)) continue;
      const block = element !== null && element.tagName !== "BR" && !/^(inline|contents|none)/.test(getComputedStyle(element).display);
      const apart = block && element.matches(APART);
      if (text && (block || wasBlock)) text = text.replace(/\n+$/, "") + (apart && wasApart ? "\n\n" : "\n");
      text += part;
      wasBlock = block;
      wasApart = apart;
    }
    return text;
  };
  // Inside one item its number is not selected.
  return join(root).replace(/^\n+|\n+$/g, "");
}

/** The selection for programs that take formatted text. Items of a list keep their list. */
function rangeHtml(range: Range): string {
  const box = document.createElement("div");
  const root = range.commonAncestorContainer;
  const cut = range.cloneContents();
  if (root instanceof HTMLOListElement || root instanceof HTMLUListElement) {
    const list = document.createElement(root.tagName);
    const first = [...root.children].find((c) => range.intersectsNode(c));
    if (first && root instanceof HTMLOListElement) (list as HTMLOListElement).start = numberOf(first);
    list.append(cut);
    box.append(list);
  } else box.append(cut);
  box.querySelectorAll("button, svg, figcaption").forEach((e) => e.remove());
  box.querySelectorAll("*").forEach((e) => ["class", "style"].forEach((a) => e.removeAttribute(a)));
  return box.innerHTML;
}

const selected = (): Range | null => {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const at = range.commonAncestorContainer;
  const element = at instanceof Element ? at : at.parentElement;
  return element?.closest(".reynr-chat, .reynr-prose") || element?.querySelector(".reynr-prose") ? range : null;
};

/** What the user selected, as it should be copied. */
export function selectedText(): string {
  const range = selected();
  return range ? rangeText(range) : (window.getSelection()?.toString() ?? "");
}

export function copyAsShown(event: ClipboardEvent): void {
  if ((event.target as Element | null)?.closest?.("input, textarea, [contenteditable=true], .xterm")) return;
  const range = selected();
  const text = range && rangeText(range);
  if (!range || !text || !event.clipboardData) return;
  event.clipboardData.setData("text/plain", text);
  event.clipboardData.setData("text/html", rangeHtml(range));
  event.preventDefault();
}
