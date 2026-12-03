// How the page renders what the editor shows as source: its headers, code
// blocks, notes, lists and colors, measured from probe elements styled by
// the page's CSS, as CSS variables of the editor (style.css).

import { over, parseColor, type Rgba, WHITE } from "./colors";

/**
 * Copies how the page renders headers, code blocks, notes and lists into CSS
 * variables of the editor, so a block being edited takes the same space and
 * has the same font as the rendered one, and list items are where the
 * rendered ones are. Both differ between Phorge versions and custom
 * styles, and code blocks use each user's "Monospaced Font" setting. The probe
 * goes into the editor element, so it has the font of the editor content like
 * the rendered blocks.
 *
 * The colors of the editor are the textarea's. Tools like Dark Reader change
 * the page's styles, but not the styles of an extension, so the editor takes
 * every color from the page.
 */
export function pageStyle(editor: HTMLElement, context: HTMLElement, textarea: HTMLTextAreaElement): void {
  const probe = document.createElement("div");
  probe.className = "phabricator-remarkup";
  probe.style.cssText = "position: absolute; visibility: hidden; pointer-events: none;";
  const headers = [1, 2, 3, 4, 5].map((level) => {
    const header = document.createElement(`h${level + 1}`);
    header.className = "remarkup-header";
    header.textContent = "x";
    probe.append(header);
    return header;
  });
  const quote = document.createElement("blockquote");
  const innerQuote = document.createElement("blockquote");
  quote.append(innerQuote);
  const link = document.createElement("a");
  link.href = "#";
  probe.append(quote, link);
  const codeBlock = document.createElement("div");
  codeBlock.className = "remarkup-code-block";
  const code = document.createElement("pre");
  code.className = "remarkup-code";
  code.textContent = "x";
  codeBlock.append(code);
  probe.append(codeBlock);
  const rule = document.createElement("hr");
  probe.append(rule);
  const notes = ["note", "important", "warning"].map((word) => {
    const note = document.createElement("div");
    note.className = `remarkup-${word}`;
    probe.append(note);
    return note;
  });
  /**
   * A list of one item in `parent`, as Phorge renders it: a checked
   * checklist item has its hidden input, then a space.
   */
  const listItem = (parent: HTMLElement, tag: "ul" | "ol", checked: boolean, letter: string) => {
    const list = document.createElement(tag);
    list.className = `remarkup-list${checked ? " remarkup-list-with-checkmarks" : ""}`;
    const item = document.createElement("li");
    item.className = `remarkup-list-item${checked ? " remarkup-checked-item" : ""}`;
    if (checked) {
      const input = document.createElement("input");
      input.type = "checkbox";
      item.append(input, " ");
    }
    const text = document.createTextNode(letter);
    item.append(text);
    list.append(item);
    parent.append(list);
    return { item, text };
  };
  // A list item and a checked checklist item: how much further the text of the second starts, and its color;
  // also in a quote, whose text is italic: so is the space before the checklist item's text, which is narrower.
  const [plain, check] = [false, true].map((checked) => listItem(probe, "ul", checked, "x"));
  const [quotedPlain, quotedCheck] = [false, true].map((checked) => listItem(quote, "ul", checked, "x"));
  // A list nested in each of them: further in, in a checklist item; and with its top margin, after the input.
  const [nested, checkNested] = [plain, check].map(({ item }) => listItem(item, "ul", false, "y"));
  // An item of each kind of list with its marker and without one: what the marker adds to its line.
  const marked = (["ul", "ol"] as const).map((tag) =>
    ["", "none"].map((style) => {
      const { item } = listItem(probe, tag, false, "x");
      item.style.listStyleType = style;
      return item;
    }),
  );
  context.append(probe);
  const textRect = (text: Node) => {
    const range = document.createRange();
    range.setStart(text, text.textContent!.length - 1);
    range.setEnd(text, text.textContent!.length);
    return range.getBoundingClientRect();
  };
  const textStart = (text: Node) => textRect(text).left;
  const px = (n: number) => `${n}px`;
  for (const [i, [withMarker, without]] of marked.entries()) {
    const [a, b] = [withMarker, without].map((item) => item.getBoundingClientRect());
    const above = textRect(withMarker.firstChild!).top - a.top - (textRect(without.firstChild!).top - b.top);
    const tag = i ? "ol" : "ul";
    editor.style.setProperty(`--rme-${tag}-marker-top`, px(above));
    editor.style.setProperty(`--rme-${tag}-marker-bottom`, px(a.height - b.height - above));
  }
  editor.style.setProperty("--rme-check-indent", px(textStart(check.text) - textStart(plain.text)));
  editor.style.setProperty("--rme-quote-check-indent", px(textStart(quotedCheck.text) - textStart(quotedPlain.text)));
  editor.style.setProperty("--rme-check-nest", px(textStart(checkNested.text) - textStart(nested.text)));
  // The margins of a nested list; Phorge takes the top one away where the
  // list comes first in its item (sourceStyle.ts).
  const nestedList = getComputedStyle(checkNested.item.parentElement!);
  editor.style.setProperty("--rme-nest-margin-top", nestedList.marginTop);
  editor.style.setProperty("--rme-nest-margin-bottom", nestedList.marginBottom);
  editor.style.setProperty("--rme-checked-color", getComputedStyle(check.item).color);

  headers.forEach((header, i) => {
    const style = getComputedStyle(header);
    editor.style.setProperty(`--rme-h${i + 1}-font-size`, style.fontSize);
    editor.style.setProperty(`--rme-h${i + 1}-line-height`, style.lineHeight);
  });
  const style = getComputedStyle(code);
  // The setting sets "font", so the line height may be "normal": measure it.
  const lineHeight =
    code.getBoundingClientRect().height -
    parseFloat(style.paddingTop) -
    parseFloat(style.paddingBottom) -
    parseFloat(style.borderTopWidth) -
    parseFloat(style.borderBottomWidth);
  const set = (name: string, value: string) => editor.style.setProperty(`--rme-code-${name}`, value);
  const transparent = (color: string) => color === "transparent" || /^rgba\(.*,\s*0\)$/.test(color);
  const background = [style.backgroundColor, getComputedStyle(codeBlock).backgroundColor].find((c) => !transparent(c));
  set("background", background ?? "transparent");
  set("font-family", style.fontFamily);
  set("font-size", style.fontSize);
  set("line-height", `${lineHeight}px`);
  set("padding-x", style.paddingLeft);
  set("padding-y", style.paddingTop);
  set("radius", style.borderTopLeftRadius);
  const quoteStyle = getComputedStyle(quote);
  editor.style.setProperty("--rme-quote-color", quoteStyle.color);
  editor.style.setProperty("--rme-quote-background", quoteStyle.backgroundColor);
  editor.style.setProperty("--rme-quote-border-color", quoteStyle.borderLeftColor);
  const innerQuoteStyle = getComputedStyle(innerQuote);
  editor.style.setProperty("--rme-inner-quote-background", innerQuoteStyle.backgroundColor);
  editor.style.setProperty("--rme-inner-quote-border-color", innerQuoteStyle.borderLeftColor);
  editor.style.setProperty("--rme-link-color", getComputedStyle(link).color);
  // A rule is its border or its background, depending on the style.
  const ruleStyle = getComputedStyle(rule);
  editor.style.setProperty(
    "--rme-rule-color",
    parseFloat(ruleStyle.borderTopWidth) > 0 ? ruleStyle.borderTopColor : ruleStyle.backgroundColor,
  );
  // Notes in quotes are drawn by the editor (style.css).
  for (const note of notes) {
    const word = note.className.replace("remarkup-", "");
    const noteStyle = getComputedStyle(note);
    editor.style.setProperty(`--rme-${word}-background`, noteStyle.backgroundColor);
    editor.style.setProperty(`--rme-${word}-border-color`, noteStyle.borderLeftColor);
    editor.style.setProperty(`--rme-${word}-border-width`, noteStyle.borderLeftWidth);
  }
  probe.remove();

  // The textarea is hidden, but has its colors.
  const own = getComputedStyle(textarea);
  editor.style.setProperty("--rme-color", own.color);
  // Opaque: Phorge's is a tint of the page behind it, which the fullscreen editor does not have.
  editor.style.setProperty("--rme-background", opaqueBackground(textarea));
  editor.style.setProperty("--rme-border-color", own.borderLeftColor);
}

/** The background of an element as it shows: its color over those of the elements behind it, opaque. */
function opaqueBackground(element: Element): string {
  const layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = parseColor(getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0) {
      layers.push(color);
      if (color[3] >= 1) {
        break;
      }
    }
  }
  // Over white where nothing behind it is opaque.
  const [r, g, b] = layers.reverse().reduce(over, WHITE);
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}
