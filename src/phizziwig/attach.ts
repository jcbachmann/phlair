// Puts Phizziwig, the live-preview editor, in place of a remarkup textarea.
//
// The textarea stays in the form, hidden, and always holds the text and the
// selection of the editor. Everything Phorge does with the textarea
// keeps working: submitting, drafts, its toolbar buttons and the "Quote"
// action. Changes Phorge makes to the textarea are copied back.

import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { ChangeSet, Compartment, EditorSelection, EditorState, Prec } from "@codemirror/state";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { EditorView, keymap, panels, placeholder } from "@codemirror/view";
import { minimalChange } from "./diff";
import { phabricatorAutocomplete } from "./editor/autocomplete";
import { focusTableBar, markupKeymap, tableBar, tidyQuotes } from "./editor/commands";
import {
  ACTIONS,
  cellShortcuts,
  nativeTooltips,
  OVERVIEW_KEYS,
  SHORTCUTS_BY_ICON,
  shortcuts,
  showShortcuts,
} from "./editor/actions";
import { addFormattingButtons } from "./editor/formatting";
import { cursor } from "./editor/cursor";
import { clearGaps } from "./editor/gaps";
import { hostTextarea } from "./editor/host";
import { imageMenu, imageMenuKeys } from "./editor/imageMenu";
import { editLink, links } from "./editor/links";
import { keepsFocus } from "./editor/focus";
import { livePreview, renderedEffect } from "./editor/livePreview";
import { mouseSelection } from "./editor/mouseSelection";
import { verticalMotion } from "./editor/verticalMotion";
import { markdownHabits } from "./editor/markdown";
import { linkSelection, pasting } from "./editor/pasting";
import { cellSlashMenu, slashMenu } from "./editor/slashMenu";
import { pickerRanges } from "./editor/picker";
import { cellPreview, inlinePreview } from "./editor/inlinePreview";
import { sourceStyle } from "./editor/sourceStyle";
import { cellSupport, formatFocusedCell } from "./editor/tableEditor";
import { compactToolbar } from "./compactToolbar";
import { feedbackUrl } from "./feedback";
import { showTablePicker } from "./editor/tablePicker";
import { fileDropTarget, fileUpload, submitWhenUploaded, uploadPanel } from "./editor/upload";
import { keyLabel, MAC } from "./keys";
import { CONTROL, notifyChange, rendererFor, TOOLBAR } from "./phorge";
import { BlockRenderer } from "./renderer";
import { storedChoice } from "../storage";
import { buttonIcon, toolbarButton } from "./toolbar";

// Installed in Phorge, the user's setting turns the editor on or off for
// good, and the wand button only for the page.
const enabledChoice = storedChoice(__TARGET__ === "phorge" ? null : "phizziwig-enabled", "1", ["1", "0"]);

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
function pageStyle(editor: HTMLElement, context: HTMLElement, textarea: HTMLTextAreaElement): void {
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

const editors = new Set<LiveEditor>();
let restyleTimer: ReturnType<typeof setTimeout> | undefined;

function restyleSoon(): void {
  clearTimeout(restyleTimer);
  restyleTimer = setTimeout(() => editors.forEach((editor) => editor.restyle()), 100);
}

let watchingStyle = false;

/** Restyles the editors when the page's styles change; from the first editor on. */
function watchPageStyle(): void {
  if (watchingStyle) {
    return;
  }
  watchingStyle = true;
  // Dark Reader and similar tools add and remove styles and mark the root
  // element while the page is open.
  new MutationObserver(restyleSoon).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style", "data-darkreader-mode", "data-darkreader-scheme"],
  });
  // Fonts that arrive later change what pageStyle() measures (e.g. how far checklist items start).
  document.fonts?.addEventListener("loadingdone", restyleSoon);
}

/**
 * Toolbar buttons the editor does itself instead of Phorge, by icon.
 * Returning false lets Phorge's own handler run.
 */
type ToolbarOverride = (view: EditorView, button: HTMLElement) => boolean;

/**
 * Phorge's formatting buttons that the editor's commands replace: those
 * toggle (a second click undoes the first), switch between kinds of lists, and
 * do not indent list items.
 */
const REPLACED = new Set([
  "fa-bold",
  "fa-italic",
  "fa-text-width",
  "fa-list-ul",
  "fa-list-ol",
  "fa-code",
  "fa-quote-right",
]);

const overrides: ToolbarOverride[] = [
  // In a focused table cell, formatting buttons act on the cell.
  (view, button) => formatFocusedCell(view, buttonIcon(button) ?? ""),
  // A new table: pick its size.
  (view, button) => buttonIcon(button) === "fa-table" && (showTablePicker(view, button), true),
  // Links: search pages and tasks, or change the link the cursor is in.
  (view, button) => buttonIcon(button) === "fa-link" && editLink(view),
  (view, button) => {
    const icon = buttonIcon(button);
    const action = icon && REPLACED.has(icon) && ACTIONS.find((a) => a.icon === icon);
    return !!action && action.run(view);
  },
];

/**
 * The placeholder with where to find what the editor can do, as a sentence of
 * its own after the page's (e.g. "Write here… Type / to insert, F1 for shortcuts.").
 */
function withHints(placeholder: string): string {
  const text = placeholder.trim();
  // On a Mac, F1 needs Fn.
  const overview = MAC ? keyLabel("Mod-/") : "F1";
  return `${text}${/[.…!?:]$/.test(text) ? "" : "."} Type / to insert, ${overview} for shortcuts.`;
}

/** The red, green, blue and alpha of a computed color ("rgb(…)" or "rgba(…)"); null for others. */
function rgba(color: string): [number, number, number, number] | null {
  const parts = /^rgba?\(([^)]+)\)$/
    .exec(color)?.[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return parts && parts.length >= 3 && parts.every((n) => !Number.isNaN(n))
    ? [parts[0], parts[1], parts[2], parts[3] ?? 1]
    : null;
}

/** The background of an element as it shows: its color over those of the elements behind it, opaque. */
function opaqueBackground(element: Element): string {
  const layers: [number, number, number, number][] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = rgba(getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0) {
      layers.push(color);
      if (color[3] >= 1) {
        break;
      }
    }
  }
  // Over white where nothing behind it is opaque.
  let [r, g, b] = [255, 255, 255];
  for (const [lr, lg, lb, la] of layers.reverse()) {
    r = lr * la + r * (1 - la);
    g = lg * la + g * (1 - la);
    b = lb * la + b * (1 - la);
  }
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

class LiveEditor {
  readonly view: EditorView;
  private readonly renderer: BlockRenderer;
  private readonly bar: HTMLElement;
  /** The editor's top panels (Ctrl+F) in the toolbar, which stays in view. */
  private readonly panelBox = document.createElement("div");
  private readonly wrapper: HTMLElement;
  /** What the editor is busy with: parts of the text wait for the server, or the space between blocks is measured. */
  private readonly busy = { rendering: false, measuring: false };
  private readonly status: HTMLElement;
  private readonly removeButtons: () => void;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly resizes: ResizeObserver;
  private lastValue: string;
  private destroyed = false;
  private readonly editable = new Compartment();
  private readonly onBarMouseDown = (event: MouseEvent) => {
    // Clicking a toolbar button must not take the focus from the editor.
    if ((event.target as Element).closest(".remarkup-assist-button")) {
      event.preventDefault();
    }
  };
  private readonly onBarClick = () => setTimeout(() => this.pull(), 0);
  /** Runs before Phorge's own handlers, which work on the textarea. */
  private readonly onWindowClick = (event: MouseEvent) => {
    const button = (event.target as Element).closest?.<HTMLElement>(".remarkup-assist-button");
    if (!button || !this.bar.contains(button) || button.closest(".rme-own")) {
      return;
    }
    if (overrides.some((override) => override(this.view, button))) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  constructor(
    private readonly textarea: HTMLTextAreaElement,
    private readonly root: HTMLElement,
    private readonly onDestroy: (detached: boolean) => void,
  ) {
    this.lastValue = textarea.value;
    // Phorge focuses the textarea of a new inline comment or dialog before the editor replaces it.
    const focused = document.activeElement === textarea;
    this.bar = root.querySelector<HTMLElement>(TOOLBAR)!;
    this.panelBox.className = "rme-panels";
    this.bar.append(this.panelBox);
    this.renderer = new BlockRenderer(
      rendererFor(textarea),
      () => {
        if (!this.destroyed) {
          this.view.dispatch({ effects: renderedEffect.of(null) });
          this.showStatus();
        }
      },
      (busy) => this.setBusy("rendering", busy),
    );

    this.wrapper = document.createElement("div");
    this.wrapper.className = "rme-editor";
    // As high as the textarea; Phorge's preview gets the same height (style.css).
    root.style.setProperty("--rme-height", `${Math.max(textarea.offsetHeight, 120)}px`);
    this.status = this.createStatus();
    textarea.after(this.wrapper);

    const length = textarea.value.length;
    this.view = new EditorView({
      parent: this.wrapper,
      state: EditorState.create({
        doc: textarea.value,
        selection: EditorSelection.single(
          Math.min(textarea.selectionStart, length),
          Math.min(textarea.selectionEnd, length),
        ),
        extensions: [
          hostTextarea.of(textarea),
          // Not while Phorge submits the form, which disables the textarea.
          this.editable.of(EditorView.editable.of(!locked(textarea))),
          history(),
          // Not drawSelection(), only its cursor: the browser's own selection is
          // drawn over the backgrounds of notes and quotes, and in the same color in cells.
          cursor,
          EditorView.lineWrapping,
          EditorState.allowMultipleSelections.of(false),
          // With where to find what the editor can do.
          placeholder(withHints(textarea.placeholder || "Write here…")),
          livePreview(this.renderer, (pending) => this.setBusy("measuring", pending)),
          mouseSelection,
          verticalMotion,
          // The editors of table cells.
          cellSupport.of({
            extensions: (main) => [
              cellPreview(main),
              phabricatorAutocomplete,
              cellSlashMenu,
              cellShortcuts,
              markdownHabits,
              links,
              pickerRanges,
              keymap.of([
                // Finds in the whole text.
                { key: "Mod-f", run: () => openSearchPanel(main) },
                { key: "Alt-F10", run: () => focusTableBar(main) },
              ]),
            ],
            // What fits in a cell (Action.inline), like in the text.
            format: (icon) => ACTIONS.find((action) => action.inline && action.icon === icon)?.run ?? null,
            linkSelection,
          }),
          // Before sourceStyle, whose marks then wrap its widgets: the rendered list markers hang like the source ones.
          inlinePreview,
          sourceStyle,
          imageMenu,
          imageMenuKeys,
          markupKeymap,
          tidyQuotes,
          tableBar,
          phabricatorAutocomplete,
          pickerRanges,
          fileUpload,
          fileDropTarget,
          uploadPanel,
          links,
          pasting,
          shortcuts,
          slashMenu,
          markdownHabits,
          // Take over changes of the toolbar before handling the next key.
          EditorView.domEventHandlers({
            keydown: () => {
              this.pull();
              return false;
            },
          }),
          Prec.high(keymap.of([{ key: "Mod-Enter", run: () => submitWhenUploaded(textarea) }])),
          // Ctrl+F finds in all of the text: the browser's find sees only the
          // part CodeMirror draws. Not its other keys (Ctrl+D is the browser's bookmark).
          search({ top: true }),
          panels({ topContainer: this.panelBox }),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap.filter((binding) => ["Mod-f", "F3", "Mod-g", "Escape"].includes(binding.key!)),
          ]),
          // "phabricator-remarkup" lets Phorge's CSS style monospaced and
          // highlighted text in the source like in the rendered text.
          EditorView.contentAttributes.of({
            "aria-label": "Remarkup editor (Phizziwig)",
            spellcheck: "true",
            class: "phabricator-remarkup",
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              this.push(update.changes, update.startState.doc.length, update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet) {
              const { main } = update.state.selection;
              textarea.setSelectionRange(main.from, main.to);
            }
          }),
        ],
      }),
    });

    root.classList.add("rme-active");
    // Phorge focuses the textarea (e.g. "z" pins the form, fullscreen): the editor takes the focus.
    textarea.focus = () => this.view.focus();
    if (focused) {
      this.view.focus();
    }
    this.restyle();
    editors.add(this);
    watchPageStyle();
    this.bar.addEventListener("mousedown", this.onBarMouseDown);
    this.bar.addEventListener("click", this.onBarClick);
    window.addEventListener("click", this.onWindowClick, true);
    const removeFormatting = addFormattingButtons(this.bar, this.view, SHORTCUTS_BY_ICON);
    const restoreTooltips = nativeTooltips(this.bar);
    const help = toolbarButton({
      title: `Keyboard shortcuts (${OVERVIEW_KEYS.map(keyLabel).join(", ")})`,
      icon: "fa-keyboard-o",
      className: "remarkup-assist-right rme-own rme-shortcuts-button",
      run: () => {
        const rect = help.getBoundingClientRect();
        showShortcuts(this.view, rect.right, rect.bottom + 2);
      },
    });
    this.bar.querySelector(".rme-toggle")?.after(help);
    const feedback = toolbarButton({
      title: "Feedback on the editor: a new task, in a new tab",
      icon: "fa-commenting-o",
      className: "remarkup-assist-right rme-own rme-feedback-button",
      run: () => window.open(feedbackUrl(), "_blank", "noopener"),
    });
    help.after(feedback);
    const restoreToolbar = compactToolbar(this.bar);
    this.removeButtons = () => {
      restoreToolbar();
      removeFormatting();
      restoreTooltips();
      help.remove();
      feedback.remove();
    };
    // Uploads and quoting change the textarea later; poll for that: Phorge
    // sets its value from its scripts, which fires no event, and the
    // extension's and userscript's scripts (in a world of their own) can not
    // see that setter. A poll compares one string; browsers slow it down in
    // background tabs.
    this.timer = setInterval(() => this.pull(), 300);
    // An editor in a hidden form measured nothing; measure when it shows.
    let hidden = this.wrapper.offsetWidth === 0;
    this.resizes = new ResizeObserver(() => {
      if (hidden && this.wrapper.offsetWidth > 0) {
        this.restyle();
      }
      hidden = this.wrapper.offsetWidth === 0;
    });
    this.resizes.observe(this.wrapper);
  }

  /** Takes the fonts, sizes and colors from the page again; see pageStyle(). */
  restyle(): void {
    pageStyle(this.wrapper, this.view.dom, this.textarea);
    // The gaps between blocks depend on the page's styles too.
    this.view.dispatch({ effects: clearGaps.of(null) });
  }

  /** Writes a change of the editor to the textarea. */
  private push(changes: ChangeSet, baseLength: number, text: string): void {
    const base = this.lastValue;
    const external = this.textarea.value !== base ? this.textarea.value : null;
    this.lastValue = text;
    this.textarea.value = text;
    notifyChange(this.textarea);
    // A change of Phorge's still to apply moves with the editor's changes made meanwhile.
    this.theirs = this.theirs?.map(changes) ?? null;
    if (external === null) {
      return;
    }
    if (base.length !== baseLength) {
      console.warn("Phizziwig: a change Phorge made to the text could not be taken over");
      return;
    }
    // Phorge changed the textarea since the last sync (e.g. its upload
    // dialog inserted a file): apply that change too instead of losing it.
    const theirs = ChangeSet.of(minimalChange(base, external), base.length).map(changes);
    const queued = this.theirs !== null;
    this.theirs = this.theirs ? this.theirs.compose(theirs.map(this.theirs)) : theirs;
    if (!queued) {
      queueMicrotask(() => {
        const pending = this.theirs;
        this.theirs = null;
        if (pending && !this.destroyed) {
          this.view.dispatch({ changes: pending, userEvent: "input.phabricator" });
        }
      });
    }
  }

  /** Phorge's change of the textarea that push() takes over after the editor's own change. */
  private theirs: ChangeSet | null = null;

  /** Copies changes Phorge made to the textarea into the editor. */
  pull(): void {
    if (!this.textarea.isConnected) {
      this.destroy(true);
      return;
    }
    if (this.view.state.facet(EditorView.editable) === locked(this.textarea)) {
      this.view.dispatch({ effects: this.editable.reconfigure(EditorView.editable.of(!locked(this.textarea))) });
    }
    const value = this.textarea.value;
    if (value === this.lastValue) {
      return;
    }
    const old = this.view.state.doc.toString();
    // Inserted text (a quote, an upload) is where the user continues; an
    // emptied form after posting a comment is not a reason to take the focus,
    // nor a search or dialog of the editor that has it.
    const focus = (this.view.hasFocus || value.length > old.length) && !keepsFocus();
    this.lastValue = value;
    this.view.dispatch({
      changes: minimalChange(old, value),
      selection: EditorSelection.single(
        Math.min(this.textarea.selectionStart, value.length),
        Math.min(this.textarea.selectionEnd, value.length),
      ),
      scrollIntoView: focus,
      userEvent: "input.phabricator",
    });
    if (focus) {
      this.view.focus();
    }
  }

  /** A note shown while blocks cannot be rendered, with a retry link. */
  private createStatus(): HTMLElement {
    const status = document.createElement("div");
    status.className = "rme-status";
    status.hidden = true;
    status.setAttribute("role", "status");
    const text = document.createElement("span");
    const retry = document.createElement("a");
    retry.href = "#";
    retry.textContent = "Retry";
    retry.addEventListener("mousedown", (event) => event.preventDefault());
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      this.renderer.retryNow();
    });
    status.append(text, " ", retry);
    this.wrapper.append(status);
    return status;
  }

  /** While the text is not shown as it will be, e.g. for tests and screen readers. */
  private setBusy(part: "rendering" | "measuring", busy: boolean): void {
    this.busy[part] = busy;
    this.wrapper?.setAttribute("aria-busy", String(this.busy.rendering || this.busy.measuring));
  }

  private showStatus(): void {
    const failures = this.renderer.failures;
    this.status.hidden = failures === 0;
    this.status.firstElementChild!.textContent = `Preview unavailable for ${failures} ${
      failures === 1 ? "block" : "blocks"
    }, shown as text.`;
  }

  destroy(detached = false): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    editors.delete(this);
    clearInterval(this.timer);
    this.resizes.disconnect();
    this.renderer.destroy();
    this.bar.removeEventListener("mousedown", this.onBarMouseDown);
    this.bar.removeEventListener("click", this.onBarClick);
    window.removeEventListener("click", this.onWindowClick, true);
    this.view.destroy();
    this.wrapper.remove();
    this.removeButtons();
    this.panelBox.remove();
    this.root.classList.remove("rme-active");
    // The textarea's own focus() again.
    delete (this.textarea as { focus?: unknown }).focus;
    this.onDestroy(detached);
  }
}

/** Whether a textarea can not be edited now. */
const locked = (textarea: HTMLTextAreaElement) => textarea.disabled || textarea.readOnly;

/** Adds the editor and its toggle button to a remarkup control. */
export function enhance(textarea: HTMLTextAreaElement): void {
  if (textarea.dataset.rmeEnhanced) {
    return;
  }
  const root = textarea.closest<HTMLElement>(CONTROL);
  const bar = root?.querySelector(TOOLBAR);
  if (!root || !bar || locked(textarea) || root.classList.contains("disabled-control")) {
    return;
  }
  textarea.dataset.rmeEnhanced = "1";

  let editor: LiveEditor | null = null;
  const toggle = toolbarButton({
    title:
      __TARGET__ === "phorge"
        ? `Phizziwig: edit the text while it looks like the preview; for good in Settings → Phlair (${__BUILD__})`
        : `Phizziwig: edit the text while it looks like the preview (${__BUILD__})`,
    icon: "fa-magic",
    className: "remarkup-assist-right rme-toggle rme-own",
    run: () => {
      const enabled = !editor;
      enabledChoice.set(enabled ? "1" : "0");
      update(enabled);
      if (editor) {
        editor.view.focus();
      } else {
        textarea.focus();
      }
    },
  });
  const update = (enabled: boolean) => {
    if (enabled && !editor) {
      editor = new LiveEditor(textarea, root, (detached) => {
        editor = null;
        toggle.classList.remove("preview-active");
        toggle.setAttribute("aria-pressed", "false");
        if (detached) {
          // Phorge removed the form; if it puts it back, start anew.
          toggle.remove();
          delete textarea.dataset.rmeEnhanced;
        }
      });
    } else if (!enabled && editor) {
      editor.destroy();
    }
    toggle.classList.toggle("preview-active", enabled);
    // On or off, also for screen readers.
    toggle.setAttribute("aria-pressed", String(enabled));
  };
  bar.append(toggle);
  update(enabledChoice.get() === "1");
}
