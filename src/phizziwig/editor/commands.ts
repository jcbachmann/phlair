// Keyboard commands and the table toolbar.

import { ChangeSet, type ChangeSpec, EditorSelection, EditorState, Prec, type Text } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin } from "@codemirror/view";
import { insertNewlineAndIndent } from "@codemirror/commands";
import {
  type CellPos,
  deleteColumn,
  deleteRow,
  type Edit,
  formatTable,
  insertColumn,
  insertRow,
  isEmptyRow,
  locate,
  moveColumn,
  moveRow,
  nextCell,
  offsetOf,
  parseTable,
  previousCell,
  type Table,
  toggleHeader,
} from "../table";
import { CONTROL, TOOLBAR } from "../phorge";
import { LIST_ITEM, outerQuote, QUOTE_LINE, quoteDepth, quoteMarkers, tidyQuoteMarkers } from "../syntax";
import { toolbarButton } from "../toolbar";
import { hostTextarea } from "./host";
import { focusField } from "./focus";
import {
  blockAtCursor,
  blockAtLine,
  clicked,
  innerBlockAtCursor,
  itemTextFrom,
  lineStart,
  previewField,
  quotePrefix,
} from "./livePreview";
import { insertBlock } from "./formatting";
import { lineMarkers, lineOf, markersOf, offsetInBlock, offsetWithMarkers, rangeLines, withMarkers } from "./lines";
import { openLineAbove, switchTableMode, tableModeField } from "./tableEditor";
import { focusCell, focusedCell, focusedCellSource, runOnFocusedCell } from "./tableEditor";

/** The table the cursor is in, as text: also one in a quote, whose lines keep the quote's markers. */
interface TableContext {
  /** Where its source is: from the start of its first line (with a quote's markers) to the end of its last. */
  from: number;
  to: number;
  /** The markers of each of its lines in a quote; "" outside quotes. */
  markers: string[];
  table: Table;
  at: CellPos;
}

function tableAt(state: EditorState): TableContext | null {
  const block = innerBlockAtCursor(state);
  if (block?.kind !== "table") {
    return null;
  }
  const { doc } = state;
  const text = block.lines.map((line) => line.text).join("\n");
  return {
    from: doc.line(block.lines[0].number).from,
    to: block.lines[block.lines.length - 1].to,
    markers: lineMarkers(doc, block),
    table: parseTable(text),
    at: locate(text, offsetInBlock(doc, block, state.selection.main.head)),
  };
}

/** Writes a table's new text into its source; the cursor goes to the edit's cell. */
function applyTableEdit(view: EditorView, context: TableContext, edit: Edit | null): boolean {
  if (!edit) {
    return true;
  }
  const { text } = formatTable(edit.table);
  const anchor = context.from + offsetWithMarkers(text, context.markers, offsetOf(edit.table, edit.cursor));
  const row = edit.table.rows[edit.cursor.row];
  const cell = edit.selectCell && !row.separator ? (row.cells[edit.cursor.col] ?? "") : "";
  view.dispatch({
    changes: { from: context.from, to: context.to, insert: withMarkers(text, context.markers) },
    selection: EditorSelection.single(anchor, anchor + cell.length),
    scrollIntoView: true,
    userEvent: "input.table",
  });
  return true;
}

/** Wraps a table operation as a command for the focused cell or the table source. */
function tableCommand(operation: (table: Table, at: CellPos) => Edit | null) {
  return (view: EditorView): boolean => {
    if (runOnFocusedCell(view, operation)) {
      return true;
    }
    const context = tableAt(view.state);
    if (!context) {
      return false;
    }
    return applyTableEdit(view, context, operation(context.table, context.at));
  };
}

const tableCommands = {
  nextCell: tableCommand(nextCell),
  previousCell: tableCommand(previousCell),
  rowAbove: tableCommand((t, at) => insertRow(t, at, false)),
  rowBelow: tableCommand((t, at) => insertRow(t, at, true)),
  columnLeft: tableCommand((t, at) => insertColumn(t, at, false)),
  columnRight: tableCommand((t, at) => insertColumn(t, at, true)),
  deleteRow: tableCommand(deleteRow),
  deleteColumn: tableCommand(deleteColumn),
  moveRowUp: tableCommand((t, at) => moveRow(t, at, -1)),
  moveRowDown: tableCommand((t, at) => moveRow(t, at, 1)),
  moveColumnLeft: tableCommand((t, at) => moveColumn(t, at, -1)),
  moveColumnRight: tableCommand((t, at) => moveColumn(t, at, 1)),
  toggleHeader: tableCommand(toggleHeader),
  format: tableCommand((table, at) => ({ table, cursor: at })),
};

/**
 * Inserts a table with a header row and empty rows, as a block of its own.
 * In table mode it opens as a table with its first header cell selected.
 */
export function insertTable(view: EditorView, columns: number, rows: number): boolean {
  const table: Table = {
    indent: "",
    trailingPipe: true,
    rows: [
      { cells: Array.from({ length: columns }, (_, i) => `Column ${i + 1}`), separator: false },
      { cells: new Array(columns).fill("---"), separator: true },
      ...Array.from({ length: rows }, () => ({ cells: new Array(columns).fill(""), separator: false })),
    ],
  };
  const text = formatTable(table).text;
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  if (quotePrefix(state, line.number)) {
    // In a quote, in the quote, as its text: tables in quotes are edited there.
    return insertBlock(view, text, [2, 2 + "Column 1".length]);
  }
  const empty = !line.text.trim();
  const from = empty ? line.from : line.to;
  const before = empty ? "" : "\n\n";
  const next = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
  // A blank line after the table, where the cursor goes.
  const after = next && !next.text.trim() ? "\n" : "\n\n";
  const start = from + before.length;
  const asTable = state.field(tableModeField) === "table";
  view.dispatch({
    changes: { from, to: empty ? line.to : from, insert: before + text + after },
    selection: asTable
      ? { anchor: start + text.length + 1 }
      : EditorSelection.range(start + 2, start + 2 + "Column 1".length),
    userEvent: "input.table",
    scrollIntoView: true,
  });
  if (asTable) {
    focusCell(view, start, 0, 0, "all");
  }
  return true;
}

/**
 * Enter in a table adds a row; in an empty last row it leaves the table, and
 * before the table's first "|" it makes a new line above it.
 */
function tableEnter(view: EditorView): boolean {
  const context = tableAt(view.state);
  if (!context) {
    return false;
  }
  const { from, to, markers, table, at } = context;
  const marker = markersOf(markers, 0);
  if (view.state.selection.main.head <= from + marker.length + table.indent.length) {
    // Before the first "|": a new line above the table, to type on.
    openLineAbove(view, from, marker);
    return true;
  }
  if (at.row === table.rows.length - 1 && isEmptyRow(table.rows[at.row]) && table.rows.length > 1) {
    const rows = table.rows.slice(0, -1);
    // A blank line and a new one after the table; in a quote, in the quote.
    const marker = markersOf(markers, Infinity);
    const text = `${withMarkers(formatTable({ ...table, rows }).text, markers)}\n${marker.trimEnd()}\n${marker}`;
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      scrollIntoView: true,
      userEvent: "input.table",
    });
    return true;
  }
  return applyTableEdit(view, context, insertRow(table, at, true));
}

/**
 * Enter continues lists and quotes, also lists in quotes; on an empty item it
 * ends them (a list in a quote, not the quote). At the start of the text of a
 * block's first line (a quote or header, whose marker shows rendered), it
 * makes room above the block, without a marker. At the start of an item's
 * text, also of the first one, it makes an empty item above; in the marker of
 * a list item (e.g. at the start of its line), an empty line above the item.
 */
function continueMarkup(view: EditorView): boolean {
  const { state } = view;
  const range = state.selection.main;
  if (!range.empty) {
    return false;
  }
  const line = state.doc.lineAt(range.head);
  const block = blockAtCursor(state);
  const inner = blockAtLine(state, line.number);
  const own = inner && lineOf(inner, line.number);
  const item = inner?.kind === "list" && own ? LIST_ITEM.exec(own.text) : null;
  const quote = block?.kind === "quote" ? QUOTE_LINE.exec(line.text) : null;
  const header = block?.kind === "header" ? /^(=+|#+)\s*/.exec(line.text) : null;
  // Where the text starts after the markers.
  const marker = item ? line.length - item[5].length : quote ? quote[1].length : header ? header[0].length : null;
  if (item && range.head < line.from + marker!) {
    // In the marker of a list item: an empty line above the item (in a
    // quote, a line of the quote), as in Obsidian; the cursor goes to the
    // start of the item's text.
    const insert = `${quote ? quote[1].trimEnd() : ""}\n`;
    view.dispatch({
      changes: { from: line.from, insert },
      selection: { anchor: line.from + insert.length + marker! },
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  }
  if (
    marker !== null &&
    !item &&
    block &&
    line.from === block.from &&
    range.head <= line.from + marker &&
    marker < line.length
  ) {
    view.dispatch({
      changes: { from: line.from, insert: "\n" },
      selection: { anchor: range.head + 1 },
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  }
  if (!item && !quote) {
    return false;
  }
  const head = range.head;
  const markers = quote ? quote[1] : "";
  const content = item ? item[5] : quote![2];
  if (!item && quoteDepth(markers) > 1 && content.trim() === "" && head === line.to) {
    // An empty line of a nested quote ends that quote: the line continues the one around it.
    const insert = outerQuote(markers);
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
      selection: { anchor: line.from + insert.length },
      userEvent: "delete",
    });
    return true;
  }
  if (content.trim() === "" && head === line.to) {
    // An empty item ends the list or quote: its line stays, empty (in a
    // quote, a line of the quote), with the cursor on it. At the end of the
    // text (of the quote), the cursor goes to a new line after it, so what is
    // typed next is not part of the last item.
    const depth = quoteDepth(markers);
    const insert =
      item && quote
        ? line.to >= block!.contentTo
          ? `${">".repeat(depth)}\n${quoteMarkers(depth)}`
          : quoteMarkers(depth)
        : line.number === state.doc.lines
          ? "\n"
          : "";
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
      selection: { anchor: line.from + insert.length },
      userEvent: "delete",
    });
    return true;
  }
  // A reply's header (">>! In T1, @alice wrote:") continues as its quote.
  let prefix = quote ? quoteMarkers(quoteDepth(markers)) : "";
  const changes: ChangeSpec[] = [];
  if (item) {
    const number = /^(\d+)([.)])$/.exec(item[2]);
    const next = number ? `${Number(number[1]) + 1}${number[2]}` : item[2];
    // At the start of the item's text, the text goes on to the new line with
    // its checkbox, checked or not; the empty item left above gets an empty one.
    const box = item[4] ?? "";
    const atText = head === line.from + marker!;
    prefix += item[1] + next + item[3] + (box && (atText ? box : "[ ] "));
    if (atText && /^\[[xX]\]/.test(box)) {
      changes.push({ from: head - box.length, to: head - box.length + 3, insert: "[ ]" });
    }
  }
  changes.push({ from: head, insert: "\n" + prefix });
  view.dispatch({
    changes,
    selection: { anchor: head + 1 + prefix.length },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

/**
 * Backspace at the start of the text of a quote line, whose marker does not
 * show: removes the marker ("> ") instead of its space, which would seem to
 * do nothing, like Enter on an empty quote line does. In a nested quote, the
 * marker of its level ("> > " → "> ").
 */
function removeQuoteMarker(view: EditorView): boolean {
  const { state } = view;
  const range = state.selection.main;
  if (!range.empty) {
    return false;
  }
  const line = state.doc.lineAt(range.head);
  const quote = blockAtCursor(state)?.kind === "quote" ? QUOTE_LINE.exec(line.text) : null;
  const marker = quote ? quote[1].length : 0;
  if (!marker || range.head !== line.from + marker) {
    return false;
  }
  const insert = outerQuote(quote![1]);
  view.dispatch({
    changes: { from: line.from, to: range.head, insert },
    selection: { anchor: line.from + insert.length },
    userEvent: "delete.backward",
  });
  return true;
}

/**
 * Writes the markers of the quotes being edited as Phorge quotes (">> text",
 * see tidyQuoteMarkers), so the text reads well without the editor too:
 * after typing, deleting, pasting and formatting, in the quotes that changed.
 * Not on undo, not while composing (an input method's text is not final), and
 * not where Phorge changes the text. The cursor stays at the text: a space
 * written before it goes before the cursor.
 */
export const tidyQuotes = EditorState.transactionFilter.of((tr) => {
  if (
    !tr.docChanged ||
    !(tr.isUserEvent("input") || tr.isUserEvent("delete")) ||
    tr.isUserEvent("input.type.compose") ||
    tr.isUserEvent("input.phabricator")
  ) {
    return tr;
  }
  const doc = tr.newDoc;
  const changed: [number, number][] = [];
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => changed.push([fromB, toB]));
  // Cheap first: every line of a quote starts with ">".
  if (!changed.some(([from, to]) => quoteLineIn(doc, from, to))) {
    return tr;
  }
  const blocks = tr.state.field(previewField, false)?.blocks ?? [];
  const cursorLine = doc.lineAt(tr.state.selection.main.head).number;
  const changes: { from: number; to?: number; insert?: string }[] = [];
  for (const block of blocks) {
    if (block.kind !== "quote" || !changed.some(([from, to]) => from <= block.contentTo && to >= block.from)) {
      continue;
    }
    for (let n = doc.lineAt(block.from).number; n <= doc.lineAt(block.contentTo).number; n++) {
      const line = doc.line(n);
      const [, markers, text] = QUOTE_LINE.exec(line.text)!;
      const tidy = tidyQuoteMarkers(markers, text, n === cursorLine);
      if (tidy !== markers) {
        // Only what differs, so the cursor stays where it is relative to the text.
        let start = 0;
        while (start < tidy.length && tidy[start] === markers[start]) {
          start++;
        }
        let end = 0;
        while (
          end < tidy.length - start &&
          end < markers.length - start &&
          tidy[tidy.length - 1 - end] === markers[markers.length - 1 - end]
        ) {
          end++;
        }
        changes.push({
          from: line.from + start,
          to: line.from + markers.length - end,
          insert: tidy.slice(start, tidy.length - end),
        });
      }
    }
  }
  if (!changes.length) {
    return tr;
  }
  const tidying = ChangeSet.of(changes, doc.length);
  return [tr, { changes: tidying, selection: tr.newSelection.map(tidying, 1), sequential: true }];
});

function quoteLineIn(doc: Text, from: number, to: number): boolean {
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    if (doc.line(n).text.startsWith(">")) {
      return true;
    }
  }
  return false;
}

/** A marker repeated for nesting, like "--" in "-- item", by its list item match. */
const repeatedMarker = (item: RegExpExecArray): boolean => /^(-{2,}|\*{2,}|#{2,})$/.test(item[2]);

/**
 * Tab and Shift+Tab indent and outdent list items, also in quotes: by two
 * spaces, or in a list nested by repeating markers ("- item", "-- nested"),
 * by one marker.
 */
function indentListItem(view: EditorView, outdent: boolean): boolean {
  const { state } = view;
  const changes = [];
  let inList = false;
  for (const range of state.selection.ranges) {
    // The list of each cursor.
    const list = blockAtLine(state, state.doc.lineAt(range.head).number);
    if (list?.kind !== "list") {
      continue;
    }
    inList = true;
    const repeated = list.lines.some((line) => {
      const item = LIST_ITEM.exec(line.text);
      return !!item && repeatedMarker(item);
    });
    // Not further out than the list's first item: "# item" at the start of a line is a header.
    const least = /^ */.exec(list.lines[0].text)![0].length;
    const [first, last] = rangeLines(state.doc, range);
    for (let n = first; n <= last; n++) {
      const line = lineOf(list, n);
      const item = line && LIST_ITEM.exec(line.text);
      if (!line || !item) {
        continue;
      }
      if (repeated && /^([-*]+|#+)$/.test(item[2])) {
        const at = line.from + item[1].length;
        if (!outdent) {
          changes.push({ from: at, insert: item[2][0] });
        } else if (item[2].length > 1) {
          changes.push({ from: at, to: at + 1 });
        }
      } else if (!outdent) {
        changes.push({ from: line.from, insert: "  " });
      } else {
        const spaces = Math.min(2, /^ */.exec(line.text)![0].length - least);
        if (spaces > 0) {
          changes.push({ from: line.from, to: line.from + spaces });
        }
      }
    }
  }
  if (!inList) {
    return false;
  }
  // Two cursors on one line change it once.
  const seen = new Set<string>();
  const unique = changes.filter((change) => {
    const key = `${change.from}:${change.to ?? ""}`;
    return !seen.has(key) && !!seen.add(key);
  });
  view.dispatch({ changes: unique, userEvent: outdent ? "delete.dedent" : "input.indent" });
  return true;
}

/**
 * Home and End go to the start or end of the visual row of a wrapped line,
 * and when pressed there again, to the start or end of the whole line. In a
 * list item, Home goes to the start of its text first, after the marker and
 * checkbox, and from there to the start of the line.
 */
function lineBoundary(forward: boolean, extend: boolean) {
  return (view: EditorView): boolean => {
    const { state } = view;
    const selection = EditorSelection.create(
      state.selection.ranges.map((range) => {
        const line = state.doc.lineAt(range.head);
        const text = forward ? null : itemTextFrom(state, line);
        // At the end of a wrapped row, the cursor keeps belonging to that row (its assoc).
        let target = view.moveToLineBoundary(range, forward, true);
        // Outside of hidden markers, like a click.
        const outside = clicked(view, target.head);
        if (outside !== target.head) {
          target = EditorSelection.cursor(outside, target.assoc);
        }
        if (text !== null && target.head < text) {
          // The first row of the item: its text starts after the marker.
          target = EditorSelection.cursor(text);
        }
        if (target.head === range.head) {
          // In a quote, after its markers: before them, typing would end the quote.
          const start = lineStart(state, line);
          target = EditorSelection.cursor(
            forward ? line.to : text !== null && target.head !== text ? text : target.head > start ? start : line.from,
          );
        }
        return extend ? EditorSelection.range(range.anchor, target.head) : target;
      }),
      view.state.selection.mainIndex,
    );
    view.dispatch({ selection, scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

export const markupKeymap = Prec.high(
  keymap.of([
    { key: "Tab", run: tableCommands.nextCell },
    { key: "Shift-Tab", run: tableCommands.previousCell },
    { key: "Tab", run: (view) => indentListItem(view, false) },
    { key: "Backspace", run: removeQuoteMarker },
    { key: "Shift-Tab", run: (view) => indentListItem(view, true) },
    { key: "Enter", run: tableEnter },
    { key: "Enter", run: continueMarkup },
    { key: "Shift-Enter", run: insertNewlineAndIndent },
    { key: "Home", run: lineBoundary(false, false), shift: lineBoundary(false, true) },
    { key: "End", run: lineBoundary(true, false), shift: lineBoundary(true, true) },
    { key: "Alt-ArrowUp", run: tableCommands.moveRowUp },
    { key: "Alt-ArrowDown", run: tableCommands.moveRowDown },
    { key: "Alt-Shift-ArrowLeft", run: tableCommands.moveColumnLeft },
    { key: "Alt-Shift-ArrowRight", run: tableCommands.moveColumnRight },
    { key: "Alt-F10", run: (view) => focusTableBar(view) },
  ]),
);

/** Moves the keyboard's focus to the bar of the table the cursor is in (Alt+F10, like other editors' toolbars). */
export function focusTableBar(view: EditorView): boolean {
  return view.plugin(tableBar)?.focus() ?? false;
}

// 16×16 icons: a bar is a row or column of the table, "+" inserts, "×" deletes.
const ICONS = {
  rowAbove: '<rect x="2" y="10" width="12" height="4" rx="1"/><path d="M8 2v6M5 5h6"/>',
  rowBelow: '<rect x="2" y="2" width="12" height="4" rx="1"/><path d="M8 8v6M5 11h6"/>',
  columnLeft: '<rect x="10" y="2" width="4" height="12" rx="1"/><path d="M5 5v6M2 8h6"/>',
  columnRight: '<rect x="2" y="2" width="4" height="12" rx="1"/><path d="M11 5v6M8 8h6"/>',
  deleteRow: '<rect x="1.5" y="6" width="8" height="4" rx="1"/><path d="M11.5 6l3 4M14.5 6l-3 4"/>',
  deleteColumn: '<rect x="6" y="1.5" width="4" height="8" rx="1"/><path d="M6 11.5l4 3M10 11.5l-4 3"/>',
  header:
    '<rect x="2" y="2" width="12" height="12" rx="1"/><path d="M2 4h12" stroke-width="4"/><path d="M2 10h12M8 6v8"/>',
  align: '<path d="M2 2v12M8 2v12M14 2v12M3.5 5.5h3M9.5 5.5h3M3.5 10.5h2M9.5 10.5h3"/>',
};

/**
 * Switches between editing tables as tables and as text, keeping the place:
 * the focused cell becomes the cursor in the text, and the other way round.
 */
function toggleTableMode(view: EditorView): boolean {
  const mode = view.state.field(tableModeField);
  if (mode !== "text") {
    const cell = focusedCellSource(view);
    // The editor would take the selection in the cell as its cursor on focus.
    window.getSelection()?.removeAllRanges();
    view.focus();
    view.dispatch({
      effects: switchTableMode("text"),
      selection: cell ? { anchor: cell.pos } : undefined,
      scrollIntoView: true,
    });
    return true;
  }
  const context = tableAt(view.state);
  if (!context) {
    view.dispatch({ effects: switchTableMode("table") });
    return true;
  }
  const { from, to, table, at } = context;
  // With the cursor outside of it, the table shows as a table (in a quote too).
  const { doc } = view.state;
  const outside = from > 0 ? from - 1 : Math.min(doc.length, to + 1);
  view.dispatch({ effects: switchTableMode("table"), selection: { anchor: outside } });
  const row = table.rows[at.row]?.separator ? Math.max(0, at.row - 1) : at.row;
  focusCell(view, from, row, at.col, "end");
  return true;
}

const TABLE_BUTTONS: [keyof typeof ICONS, string, (view: EditorView) => boolean][] = [
  ["rowAbove", "Insert a row above", tableCommands.rowAbove],
  ["rowBelow", "Insert a row below (Enter)", tableCommands.rowBelow],
  ["columnLeft", "Insert a column on the left", tableCommands.columnLeft],
  ["columnRight", "Insert a column on the right", tableCommands.columnRight],
  ["deleteRow", "Delete this row", tableCommands.deleteRow],
  ["deleteColumn", "Delete this column", tableCommands.deleteColumn],
  ["header", "Make the first row a header, or a normal row", tableCommands.toggleHeader],
  ["align", "Align the columns (also on Tab). Alt+↑/↓ moves rows, Alt+Shift+←/→ columns", tableCommands.format],
];

/**
 * The table buttons, in a bar above the table while the cursor is in it (in a
 * cell or in its source). On a tall table the bar stays in view, below
 * Phorge's toolbar.
 */
export const tableBar = ViewPlugin.fromClass(
  class {
    readonly bar: HTMLElement;
    readonly modeButton: HTMLAnchorElement;
    /** Where the focus was before it came to the bar by keyboard: it goes back there. */
    private back: HTMLElement | null = null;
    private readonly onScroll = () => this.place();

    constructor(readonly view: EditorView) {
      this.bar = document.createElement("div");
      this.bar.className = "rme-table-bar";
      this.bar.hidden = true;
      this.bar.setAttribute("role", "toolbar");
      this.bar.setAttribute("aria-label", "Table");
      // "rme-own": these buttons handle table cells themselves.
      this.modeButton = toolbarButton({
        title: "Edit the table as text",
        // Not "fa-code": that is Phorge's code block button.
        icon: "fa-file-text-o",
        className: "rme-own",
        run: () => toggleTableMode(view),
      });
      const separator = document.createElement("span");
      separator.className = "remarkup-assist-separator";
      this.bar.append(this.modeButton, separator);
      for (const [icon, title, run] of TABLE_BUTTONS) {
        const svg = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${ICONS[icon]}</svg>`;
        this.bar.append(toolbarButton({ title, icon: svg, className: "rme-own", run: () => run(view) }));
      }
      this.bar.addEventListener("keydown", (event) => this.onKeyDown(event));
      view.dom.append(this.bar);
      // Focus moving into or out of table cells does not update the editor.
      view.dom.addEventListener("focusin", this.onScroll);
      view.dom.addEventListener("focusout", this.onScroll);
      window.addEventListener("scroll", this.onScroll, true);
      window.addEventListener("resize", this.onScroll);
    }

    update() {
      this.place();
    }

    private buttons(): HTMLElement[] {
      return Array.from(this.bar.querySelectorAll<HTMLElement>(".remarkup-assist-button"));
    }

    /** Moves the focus to the bar's first button, if the bar shows; it remembers where the focus was. */
    focus(): boolean {
      if (this.bar.hidden) {
        return false;
      }
      this.back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const buttons = this.buttons();
      buttons.forEach((button, i) => (button.tabIndex = i ? -1 : 0));
      buttons[0]?.focus();
      return true;
    }

    /** The focus back where it was (the cell or the text), so the buttons act there. */
    private leave(): void {
      const back = this.back;
      this.back = null;
      this.buttons().forEach((button) => (button.tabIndex = -1));
      (back?.isConnected ? back : this.view.contentDOM).focus();
    }

    /** The arrow keys, Home and End move between the buttons; Enter or Space presses one; Escape and Tab go back. */
    private onKeyDown(event: KeyboardEvent): void {
      const buttons = this.buttons();
      const at = buttons.indexOf(document.activeElement as HTMLElement);
      if (at < 0) {
        return;
      }
      const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
      if (next !== undefined) {
        buttons[(next + buttons.length) % buttons.length].focus();
      } else if (event.key === "Enter" || event.key === " ") {
        this.leave();
        buttons[at].click();
      } else if (event.key === "Escape" || event.key === "Tab") {
        this.leave();
      } else {
        return;
      }
      event.preventDefault();
      // Not Phorge's Escape, which leaves its fullscreen editor.
      event.stopPropagation();
    }

    /** The table the cursor is in: its box on the screen, or null. */
    private tableBox(): { top: number; bottom: number; left: number; right: number } | null {
      const view = this.view;
      // Also while the keyboard is in the bar: the cell it came from.
      const cell =
        focusedCell(view) ??
        (this.bar.contains(document.activeElement) ? (this.back?.closest<HTMLElement>("td, th") ?? null) : null);
      if (cell) {
        return cell.closest(".rme-table-editor")!.querySelector("table")!.getBoundingClientRect();
      }
      const table = view.state.field(focusField) ? tableAt(view.state) : null;
      if (!table) {
        return null;
      }
      // The source lines: as wide as their longest line.
      let right = 0;
      const { doc } = view.state;
      for (let n = doc.lineAt(table.from).number; n <= doc.lineAt(table.to).number; n++) {
        const line = doc.line(n);
        // A wrapped line takes the whole width.
        const wrapped = view.lineBlockAt(line.from).height > view.defaultLineHeight * 1.5;
        right = wrapped
          ? view.contentDOM.getBoundingClientRect().right
          : Math.max(right, view.coordsAtPos(line.to)?.right ?? 0);
        if (wrapped) {
          break;
        }
      }
      // In a quote, from where its text starts.
      const top = view.coordsAtPos(table.from + table.markers[0].length);
      const bottom = view.coordsAtPos(table.to);
      return top && bottom ? { top: top.top, bottom: bottom.bottom, left: top.left, right } : null;
    }

    place() {
      const mode = this.view.state.field(tableModeField);
      const asTable = mode !== "text";
      this.modeButton.firstElementChild!.classList.toggle("fa-file-text-o", asTable);
      this.modeButton.firstElementChild!.classList.toggle("fa-table", !asTable);
      this.modeButton.setAttribute("aria-label", asTable ? "Edit the table as text" : "Edit the table as a table");
      this.view.requestMeasure({
        key: this,
        read: () => {
          const table = this.tableBox();
          if (!table) {
            return null;
          }
          const height = this.bar.offsetHeight || 30;
          const width = this.bar.offsetWidth || 300;
          // Below Phorge's toolbar, which sticks to the top of the window.
          const textarea = this.view.state.facet(hostTextarea);
          const toolbar = textarea?.closest(CONTROL)?.querySelector(TOOLBAR)?.getBoundingClientRect();
          const base = this.view.dom.getBoundingClientRect();
          const content = this.view.contentDOM.getBoundingClientRect();
          // Beside the table where there is room, else above it, else below it;
          // a table taller than the window has it below Phorge's toolbar.
          const minTop = Math.max(toolbar?.bottom ?? 0, content.top) + 4;
          const beside = table.right + 8 + width <= content.right;
          let top: number;
          if (beside) {
            top = Math.min(Math.max(table.top, minTop), table.bottom - height);
          } else if (table.top - height - 4 >= minTop) {
            top = table.top - height - 4;
          } else if (table.bottom + 4 + height <= window.innerHeight) {
            top = table.bottom + 4;
          } else {
            top = Math.min(minTop, table.bottom - height);
          }
          const left = beside ? table.right + 8 : table.left;
          // Out of view: the table is not on the screen.
          const visible = table.bottom > 0 && table.top < window.innerHeight;
          return visible ? { top: top - base.top, left: left - base.left } : null;
        },
        write: (place) => {
          this.bar.hidden = !place;
          if (place) {
            this.bar.style.top = `${place.top}px`;
            this.bar.style.left = `${place.left}px`;
          }
        },
      });
    }

    destroy() {
      this.bar.remove();
      window.removeEventListener("scroll", this.onScroll, true);
      window.removeEventListener("resize", this.onScroll);
    }
  },
);
