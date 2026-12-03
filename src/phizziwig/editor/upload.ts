// File upload by pasting or dropping, like Phorge's own textarea. A panel
// below the text shows the uploads running and the ones that failed; the
// form is sent only when they are done.

import { EditorView, type Panel, showPanel, ViewPlugin } from "@codemirror/view";
import { parseHtml } from "../html";
import { addAttachedFile, notifyChange, submitForm, type UploadedFile, uploadFile } from "../phorge";
import { hostTextarea } from "./host";

/** An upload running, with the share done of a chunked one. */
interface Running {
  name: string;
  done: number | null;
}

/** The uploads of a textarea: they go on when its editor is turned off. */
class Uploads {
  readonly running = new Set<Running>();
  readonly failed: string[] = [];
  /** A submit of the form waits for the uploads. */
  waiting = false;
  /** A submit that waited and was not sent, as an upload failed: sends it anyway. */
  unsent: (() => void) | null = null;
  /** The panels of the editors showing them. */
  readonly panels = new Set<() => void>();
  private idle: (() => void)[] = [];

  changed(): void {
    if (!this.running.size) {
      this.idle.splice(0).forEach((resolve) => resolve());
    }
    this.panels.forEach((show) => show());
  }

  /** Until no upload runs. */
  done(): Promise<void> {
    return this.running.size ? new Promise((resolve) => this.idle.push(resolve)) : Promise.resolve();
  }
}

const uploadsOf = new WeakMap<HTMLTextAreaElement, Uploads>();

function uploads(textarea: HTMLTextAreaElement): Uploads {
  let found = uploadsOf.get(textarea);
  if (!found) {
    uploadsOf.set(textarea, (found = new Uploads()));
    // Before Phorge's own handlers (Javelin listens on the document).
    window.addEventListener("submit", holdSubmit, true);
  }
  return found;
}

/**
 * Runs an upload of a textarea: shown in its panel, and its form waits for
 * it. A failure is shown with `failure` (or not, without), then thrown.
 */
async function track<T>(
  textarea: HTMLTextAreaElement | null,
  name: string,
  run: (progress: (done: number) => void) => Promise<T>,
  failure?: (error: unknown) => string,
): Promise<T> {
  if (!textarea) {
    return run(() => {});
  }
  const state = uploads(textarea);
  const upload: Running = { name, done: null };
  state.running.add(upload);
  state.changed();
  try {
    return await run((done) => {
      upload.done = done;
      state.changed();
    });
  } catch (error) {
    if (failure) {
      state.failed.push(failure(error));
    }
    throw error;
  } finally {
    state.running.delete(upload);
    state.changed();
  }
}

/** Sends the forms of textareas once their uploads are done, unless one fails or it is cancelled. */
async function sendWhenUploaded(textareas: HTMLTextAreaElement[], send: () => void): Promise<void> {
  const states = textareas.map(uploads);
  const failures = states.map((state) => state.failed.length);
  states.forEach((state) => {
    state.waiting = true;
    state.changed();
  });
  // Also a task later: right after an upload ends, its placeholder is
  // replaced and the next file of the same paste or drop starts.
  do {
    await Promise.all(states.map((state) => state.done()));
    await new Promise((resolve) => setTimeout(resolve));
  } while (states.some((state) => state.running.size));
  const wanted = states.every((state) => state.waiting);
  const sendNow = wanted && states.every((state, i) => state.failed.length === failures[i]);
  // Not sent as an upload failed (not as "Don't send" was chosen): said, with a way to send it anyway.
  const unsent = wanted && !sendNow ? () => states.forEach((state) => (state.unsent = null)) : null;
  states.forEach((state) => {
    state.waiting = false;
    state.unsent = unsent && (() => (unsent(), send()));
    state.changed();
  });
  if (sendNow) {
    send();
  }
}

/** A form submitted while its uploads run is sent when they are done; the text would have their placeholders. */
function holdSubmit(event: Event): void {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) {
    return;
  }
  const busy = Array.from(form.querySelectorAll("textarea")).filter((t) => uploadsOf.get(t)?.running.size);
  if (!busy.length) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  const submitter = (event as SubmitEvent).submitter;
  void sendWhenUploaded(busy, () => {
    try {
      form.requestSubmit(submitter);
    } catch {
      // Not a submit button of the form.
      form.requestSubmit();
    }
  });
}

/** Ctrl/Cmd+Enter in the editor: submits the form, once its uploads are done. */
export function submitWhenUploaded(textarea: HTMLTextAreaElement): boolean {
  if (uploadsOf.get(textarea)?.running.size) {
    void sendWhenUploaded([textarea], () => submitForm(textarea));
  } else {
    submitForm(textarea);
  }
  return true;
}

/** The panel below the text: the uploads running, and the failed ones. */
export const uploadPanel = showPanel.of((view): Panel => {
  const dom = document.createElement("div");
  dom.className = "rme-upload-status";
  dom.setAttribute("role", "status");
  const textarea = view.state.facet(hostTextarea);
  const state = textarea ? uploads(textarea) : null;
  const link = (text: string, run: () => void) => {
    const a = document.createElement("a");
    a.href = "#";
    a.textContent = text;
    a.addEventListener("mousedown", (event) => event.preventDefault());
    a.addEventListener("click", (event) => {
      event.preventDefault();
      run();
      state!.changed();
    });
    return a;
  };
  const show = () => {
    dom.replaceChildren();
    if (!state) {
      dom.hidden = true;
      return;
    }
    if (state.running.size) {
      const line = document.createElement("div");
      const names = [...state.running].map((u) =>
        u.done === null ? u.name : `${u.name} (${Math.round(u.done * 100)}%)`,
      );
      line.append(`Uploading ${names.join(", ")}…`);
      if (state.waiting) {
        line.append(
          " The form is sent when done. ",
          link("Don't send", () => (state.waiting = false)),
        );
      }
      dom.append(line);
    }
    if (state.unsent) {
      const send = state.unsent;
      const line = document.createElement("div");
      line.className = "rme-status-error";
      line.append(
        "Not sent: an upload failed. ",
        link("Send anyway", send),
        " · ",
        link("Don't send", () => (state.unsent = null)),
      );
      dom.append(line);
    }
    for (const [i, failure] of state.failed.entries()) {
      const line = document.createElement("div");
      line.className = "rme-status-error";
      line.append(
        `${failure} `,
        link("Dismiss", () => state.failed.splice(i, 1)),
      );
      dom.append(line);
    }
    dom.hidden = !dom.firstChild;
  };
  show();
  return {
    dom,
    mount: () => state?.panels.add(show),
    destroy: () => state?.panels.delete(show),
  };
});

/** What the placeholders of uploads that ended outside the text became, for a redo that brings them back. */
const ended = new Map<string, string>();

/**
 * Replaces the placeholder of an upload; where its replacement ends in the
 * editor, if there. When the editor was turned off meanwhile, the
 * placeholder is in the textarea (or in a new editor that follows the
 * textarea).
 */
function replacePlaceholder(
  view: EditorView,
  textarea: HTMLTextAreaElement,
  placeholder: string,
  text: string,
): number | null {
  if (view.dom.isConnected) {
    const at = view.state.doc.toString().indexOf(placeholder);
    if (at < 0) {
      // Undone (or deleted) while it uploaded.
      ended.set(placeholder, text);
      return null;
    }
    const replaced = view.state.update({
      changes: { from: at, to: at + placeholder.length, insert: text },
      userEvent: "input.upload",
    });
    view.dispatch(replaced);
    // Mapped: quote markers around it may have been tidied (tidyQuotes).
    return replaced.changes.mapPos(at + placeholder.length, 1);
  }
  const at = textarea.value.indexOf(placeholder);
  if (at >= 0) {
    textarea.value = textarea.value.slice(0, at) + text + textarea.value.slice(at + placeholder.length);
    notifyChange(textarea);
  }
  return null;
}

/** Numbers the placeholders. */
let placeholders = 0;

/**
 * A placeholder that keeps the place of a file while it uploads: not one the
 * text has already (e.g. left over from an upload a page before), on one
 * line and without "|" (it may go in a table cell).
 */
export function uploadPlaceholder(view: EditorView, name: string): string {
  const text = view.state.doc.toString();
  const shown = name.replace(/[\s|]+/g, " ").trim() || "file";
  let placeholder: string;
  do {
    placeholder = `{Uploading ${shown} ${++placeholders}…}`;
  } while (text.includes(placeholder));
  return placeholder;
}

/**
 * Uploads a file for a placeholder in the text and puts the file's reference
 * in its place, or `fallback` when the file can not be had or uploaded.
 */
export async function uploadInPlace(
  view: EditorView,
  placeholder: string,
  file: () => Promise<Blob | UploadedFile>,
  name: string,
  fallback: string,
  /** Options of the embed, e.g. ", size=full". */
  options = "",
  /**
   * Whether a failure is shown (and a form waiting for it not sent): for an
   * image without a link to keep (pasted files, inline images). Images of
   * other sites that can not be had keep their link, no failure to show.
   */
  report = false,
): Promise<void> {
  const textarea = view.state.facet(hostTextarea);
  let replacement = fallback;
  const failure = (error: unknown) => `Uploading ${name} failed (${error instanceof Error ? error.message : error}).`;
  try {
    const uploaded = await track(
      textarea,
      name,
      async (progress) => {
        const blob = await file();
        // A file the server stored already, or the image to upload.
        return blob instanceof Blob
          ? uploadFile(
              blob instanceof File
                ? blob
                : new File([blob], `${name}.${blob.type.split("/")[1]?.replace(/\W.*$/, "") || "png"}`, {
                    type: blob.type,
                  }),
              progress,
            )
          : blob;
      },
      report ? failure : undefined,
    );
    if (textarea && !uploaded.existing) {
      addAttachedFile(textarea, uploaded.phid);
    }
    replacement = `{F${uploaded.id}${options}}`;
  } catch (error) {
    console.warn("Phizziwig: an image could not be uploaded", error);
  }
  if (textarea) {
    replacePlaceholder(view, textarea, placeholder, replacement);
  }
}

/**
 * Uploads files one after the other. Each first gets a placeholder, which
 * `insert` puts in the text (with where the reference of the file before it
 * ended up, if it is in the text), then its reference replaces it.
 */
export async function uploadFiles(
  view: EditorView,
  files: File[],
  insert: (placeholder: string, after: number | null) => void,
): Promise<void> {
  const textarea = view.state.facet(hostTextarea);
  let after: number | null = null;
  for (const file of files) {
    // The placeholder keeps the place while the upload runs.
    const placeholder = uploadPlaceholder(view, file.name);
    if (view.dom.isConnected) {
      insert(placeholder, after);
    } else {
      // Turned off during an earlier upload: add the file at the end.
      textarea!.value += `\n\n${placeholder}`;
      notifyChange(textarea!);
    }
    let replacement = "";
    try {
      const uploaded = await track(
        textarea,
        file.name,
        (progress) => uploadFile(file, progress),
        (error) =>
          `Uploading ${file.name} failed (${error instanceof Error ? error.message : error}); it is not in the text.`,
      );
      if (textarea) {
        addAttachedFile(textarea, uploaded.phid);
      }
      replacement = `{F${uploaded.id}}`;
    } catch (error) {
      console.warn("Phizziwig: upload failed", error);
    }
    after = textarea ? replacePlaceholder(view, textarea, placeholder, replacement) : null;
  }
}

/** A character of a word, as Phorge's rules see it ("\w" with Unicode). */
const WORD = /[\p{L}\p{N}_]/u;

/**
 * A file's placeholder (later its reference) to insert between two
 * characters, with a space where it would touch a word: Phorge embeds
 * "{F12}" only between non-word characters ("x{F12}" is "x{", a reference
 * to F12 and "}").
 */
export function separated(before: string, placeholder: string, after: string): string {
  return (WORD.test(before) ? " " : "") + placeholder + (WORD.test(after) ? " " : "");
}

/** Uploads files into the text at a position, like Phorge's textarea. */
function upload(view: EditorView, files: File[], pos: number): Promise<void> {
  return uploadFiles(view, files, (placeholder, after) => {
    pos = after ?? pos;
    const doc = view.state.doc;
    const before = doc.sliceString(Math.max(0, pos - 1), pos);
    const next = doc.sliceString(pos, pos + 3);
    // Next to another file (e.g. dropped on its image), in a paragraph of its own.
    const text =
      before === "}"
        ? `\n\n${placeholder}`
        : /^\{F\d/.test(next)
          ? `${placeholder}\n\n`
          : separated(before, placeholder, next.charAt(0));
    view.dispatch({ changes: { from: pos, insert: text }, userEvent: "input.upload" });
  });
}

/** Uploads files dropped at a point of the editor, at the nearest place in the text. */
function dropFiles(view: EditorView, event: DragEvent, files: File[]): void {
  event.preventDefault();
  if (!view.state.facet(EditorView.editable)) {
    return;
  }
  const point = { x: event.clientX, y: event.clientY };
  let pos = view.posAtCoords(point) ?? view.posAtCoords(point, false);
  // Not into a word: after it.
  const doc = view.state.doc;
  const inWord = (at: number) => WORD.test(doc.sliceString(at - 1, at)) && WORD.test(doc.sliceString(at, at + 1));
  while (inWord(pos)) {
    pos++;
  }
  void upload(view, files, pos);
}

/** Whether pasted data has text besides its files, in its HTML. */
export function hasText(data: DataTransfer): boolean {
  const html = data.getData("text/html");
  return !!html && /\S/.test(parseHtml(html).textContent ?? "");
}

/**
 * Placeholders of ended uploads that a redo brought back get what the upload
 * became, as a step of their own after the redo (inside it, the further
 * redos would be off by the difference in length), which undo takes back
 * like the replacement of any upload.
 */
const redoneUploads = EditorView.updateListener.of((update) => {
  if (!ended.size || !update.transactions.some((tr) => tr.isUserEvent("redo"))) {
    return;
  }
  setTimeout(() => {
    const text = update.view.state.doc.toString();
    const changes = [];
    for (const [placeholder, insert] of ended) {
      const from = text.indexOf(placeholder);
      if (from >= 0) {
        changes.push({ from, to: from + placeholder.length, insert });
        ended.delete(placeholder);
      }
    }
    if (changes.length) {
      update.view.dispatch({ changes, userEvent: "input.upload" });
    }
  });
});

const fileHandlers = EditorView.domEventHandlers({
  paste(event, view) {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (!files.length || !view.state.facet(hostTextarea) || hasText(event.clipboardData!)) {
      // Text with images (an email): see pasting.ts.
      return false;
    }
    event.preventDefault();
    void upload(view, files, view.state.selection.main.head);
    return true;
  },
  drop(event, view) {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!files.length || !view.state.facet(hostTextarea)) {
      return false;
    }
    dropFiles(view, event, files);
    return true;
  },
});

/**
 * Files dragged anywhere on the editor are dropped into it: also on what it
 * shows rendered (images, blocks), which CodeMirror leaves to the browser,
 * and that would open the file in place of the page. What handled the drop
 * already (the text, a table) is left alone.
 */
export const fileDropTarget = ViewPlugin.define((view) => {
  // As Phorge's drop targets do: take the drag, as a copy ("or Chrome refuses
  // to drop files from the download shelf").
  const dragover = (event: DragEvent) => {
    if (!event.defaultPrevented && view.state.facet(hostTextarea) && event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };
  const drop = (event: DragEvent) => {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!event.defaultPrevented && view.state.facet(hostTextarea) && files.length) {
      dropFiles(view, event, files);
    }
  };
  view.dom.addEventListener("dragover", dragover);
  view.dom.addEventListener("drop", drop);
  return {
    destroy() {
      view.dom.removeEventListener("dragover", dragover);
      view.dom.removeEventListener("drop", drop);
    },
  };
});

export const fileUpload = [fileHandlers, redoneUploads];
