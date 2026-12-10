# Phlair – notes for agents and maintainers

Read `README.md`, `docs/DEVELOPMENT.md`, `docs/PHORGE.md` and `docs/PACKAGING.md` first; this file only adds what they
do not say.

## This repository is public

Everything committed here is public on GitHub, also after it is changed again (the history keeps it): code, tests,
fixtures, docs, screenshots, commit messages, branch names and the texts of pull requests. **Nothing of the
organizations that use Phlair goes into any of them:**

- no names of customers, projects, products, people or teams, and no project or order numbers;
- no hosts, URLs or paths of an organization: its Phorge, its SharePoint or OneDrive (tenant, sites, libraries,
  folders, files, sharing IDs), its file shares and computers;
- no numbers of its tasks, revisions or tickets (`T…`, `D…`), and nothing of their content;
- no text copied from its tasks, wiki pages, mails or chats, and no screenshots of its pages.

Reports and feedback often contain such data: a pasted table of a project, a path, a link, a task's quick links.
Reproduce the case with invented data that keeps what matters (the same markup, the same kind of characters):
`contoso.sharepoint.com`, Contoso, Acme, `example.com`, `C:\Users\me\…`, the dev instance's users (admin, alice) and its
seeded tasks (T1, T2). Describe the case in general terms in commit messages and tests ("a project tag with
underscores lost them"), never by quoting the report or naming where it came from. Before every commit, read
`git diff --cached` and the message with this in mind.

Notes about one organization's instance (its deployment, accounts, wiki pages) belong in its own places, e.g. an
uncommitted `CLAUDE.local.md` next to this file (ignored by git), never here.

## What Phlair is

A collection of Phorge tools in one repository, MIT licensed (`LICENSE`); commits use the identity in this
repository's git config:

- **Phizziwig** (`src/phizziwig/`): live-preview remarkup editor. Older names still show in code and history: the
  editor was called "Phlair" until 2026-11-02, the repository `phabricator-remarkup-editor` until 2026-10-29.
- **Phuture** (`src/phuture/`): snoozes items of every Phorge list until a day; a rewrite of an older hand-written
  snooze plugin.

Deployment: as a Phorge library (`phorge/`, through `load-libraries`, no patch). The browser extension and the
userscript are for development and for trying a version before it is deployed (turn the tool off in
_Settings → Phlair_, see `docs/PHORGE.md`).

## Decisions (confirmed by the maintainer) and why

- **Live preview, not a real WYSIWYG** (e.g. ProseMirror): converting HTML back to remarkup would rewrite the text the
  user did not touch. The stored text is always exactly what was typed.
- **Phorge only**, no Phabricator. Ported code stays credited to Phabricator (Apache-2.0 headers, `licenses/`).
- **PHP 8.4 only**, the version production runs (Debian 13); the dev instance and CI run it too.
- **Firefox ≥ 140** (ESR; needed for `data_collection_permissions`), Chrome ≥ 120.
- **Pasted table cells** turn `|` into `¦` (a `|` would split the cell), except in links `[[ url | name ]]`
  (`cellPipes()` in `table.ts`, also for spreadsheet cells).
- **Headings** the editor writes (buttons, paste, Markdown) get only leading `=`, never closing ones.
- **List items** the editor writes are indented by two spaces (` -`, ` #`, ` - [ ]`): `# x` at the start of a
  line is a header in remarkup, so all list kinds follow the same pattern.
- **Enter in the marker of a list item** (e.g. at the start of its line) makes an empty line above the item, as in
  Obsidian; at the start of its text, an empty item above, also in the first item (until 2026-11-25 the first item
  made room above the list instead; the maintainer asked for the item).
- **Ctrl+K without a link text writes a task as its card** (`{T12}`); other targets stay references, and a URL in
  brackets (`[[ https://… ]]`, also when the text of a link is cleared; a bare URL that is only confirmed stays bare):
  no "." or ")" after it is taken into it, and it is not converted as a pasted URL of Phorge is (a paste becomes
  `[[ wiki/page/ ]]` or `{T12}`, `Ctrl+Z` gives the URL).
- **Markdown habits** convert automatically (`*x*` → `//x//`, Markdown links stay, Phorge renders them); never in
  remarkup that only Phorge has, nor in project tags, mentions and wiki links (`markdownPaste.ts`).
- **Phorge's Preview (eye) button stays visible**: the maintainer uses it to check the real rendering.
- **Defaults:** both tools off in Phorge (installing changes nothing until someone turns a tool on); both on in the
  extension (its options page turns them off); the userscript runs all tools.
- **Phuture storage is the browser's** (localStorage of the Phorge site) for now; server storage through the library
  may come later (one more backend behind `snoozes.ts`, with a one-time import of the browser's snoozes). Snoozed items
  wake up only on their day, not on new activity. Snoozes hide items on every list, workboards included. The data of
  the older snooze plugin is not taken over; exports of Phuture itself import (keys must be paths of the site).
- **Images of a paste download three at a time, within Phorge's outbound limit** (60 per hour per user); past it, the
  rest keep their links. No cap, no waiting for the limit.
- **The textarea is polled every 300 ms**: Phorge sets its value without an event, which the browser builds can not
  intercept (comment in `attach.ts`).
- **No own icon for Phlair** (Phizziwig's wand stays), **no separate folder for dev builds**.
- **Nothing instance-specific in the sources:** builds take `PHLAIR_HOSTS`, `PHLAIR_GECKO_ID`, `PHLAIR_UPDATE_URL` and
  `PHLAIR_FEEDBACK_PROJECT` from the environment (`docs/PACKAGING.md`).
- **Prefer the simplest robust design and native mechanisms** (Phorge's settings, Javelin behaviors, Celerity, the
  browser's date picker, the extension's options page) over own machinery. The maintainer asks for "best practices,
  good standard, keep things simple" and checks it: e.g. state of event handlers per editor in a `ViewPlugin`, not
  in module-level variables; typed checks (`instanceof HTMLTableCellElement`, type guards) instead of tag-name regexes
  and casts.
- **Checkboxes in rendered text** (`checkboxes.ts`): a save is refused unless the source has the boxes shown with the
  same item texts (rendered by `remarkup.process`; relative wiki links made absolute first, the call knows no page).
  The normal save (5 s after the last click) reads the source fresh. Leaving the page (hidden, closed, reloaded) saves
  in **one** keepalive request with the source read and checked at the first click: a fresh read on leaving was tried
  before and lost saves (phones freeze hidden pages, a closed tab cancels the reads). Saves of one text run one after
  another, and new clicks read only after a running save. A text over 64 KiB, which browsers do not send with
  keepalive, goes as a normal request (it finishes while the page is hidden, not once it is closed). Accepted risks:
  an edit of someone else in the seconds between the first click and leaving is overwritten (the timeline keeps it);
  clicks made before their source is read, or while an earlier save runs, are lost if the page is closed then: the
  browser asks before leaving, but pauses the page's scripts while it asks, so only staying saves them (a server-side
  toggle in the library would remove this). Boxes are clickable only where the viewer may edit: their own comments,
  and texts whose edit action Phorge enables for them.
- **Lists look exactly like the render, also while editing** (asked for more than once; last fixed 2026-11-25):
  bullets, numbers and checkboxes where the page draws them beside their text, items as far apart as on the page, in
  Chromium and Firefox, also in lists nested in checklist items and in quotes. The test "lists, highlighted and
  monospaced text look like in Phorge's preview" (`e2e/editor.spec.ts`) is the reference: it compares the pixels of
  each marker, the space between items and the marker colors with Phorge's preview. Every change to lists, quotes or
  the padding of lines must keep it passing; a new place where lists can appear gets a list in its text. Sizes come
  from the page (`pageStyle()`), not from constants.
- **Documentation is part of every change** that users or administrators notice, in the same step, not later: the
  feature lists (`docs/PHIZZIWIG.md`, `docs/PHUTURE.md`), `README.md` where it names the change, `docs/PHORGE.md` for
  the library (settings, config options), `phorge/onedriphe/README.md` for OneDriphe, and the screenshots. Before
  calling a task done, check which of them it touches, and the pages of the instance it is deployed to (see its own
  notes).

## Development traps

- **`dev/phorge/seed.php` and `entrypoint.sh` are copied into the image**: after changing them,
  `docker compose up -d --build` in `dev/phorge` **of the main checkout** (the compose project is always `phorge`, and
  its mounts are relative: run from a worktree, the shared container would mount that worktree). The seed runs on
  every container start and only adds what is missing.
- **After changing the library's PHP, reload Apache** (`docker compose exec phorge apachectl -k graceful`): PHP's
  caches keep old code. Phorge also caches user settings that differ from the code's default, so a changed default
  looks wrong until the reload.
- **Phorge logs deprecation notices on PHP 8.4** (Diviner, the image rule), e.g. while the fixture scripts run: its
  own code, not ours.
- **The dev database is shared by all tests**, which run in parallel. Test data must be unique per test, and must not
  reuse titles the tests search for (e.g. the seed's T1 "Calibrate the detector"; `npm run screenshots` once broke
  search tests that way). Conduit calls retry deadlocks (`e2e/helpers.ts`), which MariaDB may report as a lost
  savepoint.
- **`e2e/firefox-extension.mjs` uses Playwright's Firefox**: with a system Firefox 159, the window of a WebDriver
  BiDi session had no focus, so the editor never got it.
- **Dev builds overwrite release builds in `dist/`** (`npm run e2e` makes one first). Rebuild with `PHLAIR_HOSTS` before
  packaging.
- **`npm run lint:extension` needs a build with `PHLAIR_GECKO_ID`** (AMO requires the ID).
- **The library's Celerity map can not `@requires` Phorge's own resources** (e.g. `javelin-behavior`): a library's
  map resolves only its own symbols, and Phorge answers 500 for the page.
- **The dev instance stores files on disk** (`storage.local-disk.path`, volume `files`), so files over 4 MB upload in
  chunks as in production; the database's storage engine takes 1 MB at most.
- **The dev instance serves files from a domain of their own** (`security.alternate-file-domain`
  `http://files.localhost:8098/`, `FILES_URL` in `e2e/env.ts`), as production instances usually do. Phorge then serves
  images, stylesheets and scripts from there, and its CSP allows images and styles only from there: stylesheets are
  cross-origin (their rules can not be read), and test images must come from `FILES_URL`.
- **The dev instance allows outbound requests except to link-local addresses**: its `security.outbound-blacklist` is
  `["169.254.0.0/16"]` (a test checks the refusal), so the E2E tests can serve images from the host; production keeps
  Phorge's default. The browser builds refuse private hosts only when Phorge itself is not on one (`privateHosts.ts`),
  so the tests on `phorge.localhost` still fetch from `127.0.0.1`.
- **Synthetic drop events skip the browser's rule** that a drop only happens where `dragover` was taken. Tests
  dispatch `dragover` first and drop only if it was taken; a real file drag is possible in Chromium through CDP
  `Input.dispatchDragEvent` (Chromium drops files on editable text even when `dragover` was not taken). Firefox can
  get stuck after a drag: it then shows no types while dragging (`dataTransfer.types` empty) and fires no `drop`
  anywhere; a restart of Firefox fixed it, so check that first before changing the drop code.
- **The dev containers do not start by themselves after a reboot**: `docker compose up -d` in `dev/phorge` (Phorge
  answers 500 for a few seconds). A run interrupted in `e2e/phorge.spec.ts` can leave alice's settings changed (e.g.
  Phuture on), which fails its first test until the spec's Phuture test runs once (its `finally` resets them).
- **Agent sessions in a worktree** may be refused shell commands their guard can not verify (heredocs, `git -C`,
  several git steps in one command): write scripts to the scratchpad and run them, use the Edit tool, run git steps one
  by one. Files of the main checkout can only be edited after leaving the worktree.
- **Edits in two dispatches** (the text as typed or pasted, then what it becomes, so undo gives the plain text): the
  first one goes through `tidyQuotes`, which may rewrite quote markers and move the text. Take the second step's
  positions from the first transaction (`const tr = state.update(spec); view.dispatch(tr); tr.changes.mapPos(…)`),
  never from before it: a paste deleted text after it that way.
- **Event paths and `closest()` leave the editor**: `event.composedPath()` goes on to the page, and Differential lays
  out its page in a table (`TABLE.phui-formation-view`). The table widget took a page cell for "the clicked cell" and
  emptied the page. Only accept elements of the editor's own DOM.
- **Blocks inside quotes** (`editor/lines.ts`): Phorge renders a quote's text as blocks again, and the editor does
  too (lists, headers, notes, rules, code blocks, tables). Code that works on a block uses `TextBlock`s and
  `BlockLine`s (text after the quote's markers): `blockAtLine`, `innerBlockAtCursor` (`blockAtCursor` finds the
  quote), `quotePrefix`, `itemTextFrom`, `lineStart`; text written back gets each line's markers (`lineMarkers`,
  `withMarkers`). New lines in a quote get `quoteMarkers(depth)`, never a reply's `>>!`.
- **Firefox draws bullets in a font of its own**, which makes each bulleted item 0.5px taller than its line height.
  Forcing the text font onto `::marker` hides that but draws a smaller bullet, 3px nearer the text. Instead the marker
  in the editor has `line-height: 0` (else it sits lower than the page's), and the line gets the measured extra height
  (`--rme-ul-marker-*`). Not in every font: Lato adds none, Liberation Sans 0.5px; the list test runs in both, with the
  font set before the page's scripts run (set later, the editor measures again after a moment, and checks made
  meanwhile pass or fail by chance).
- **Nested lists' margins:** Phorge's checklist items have `margin-left: -20px; padding-left: 22px`.
  `div.phabricator-remarkup :first-child` removes the top margin of a nested list only where it is the first element
  of its item: it stays after a checklist item's hidden input and after markup or a line break in the item's text (a
  reference that renders as text does not count: the item's own rendering tells, `rendersBeforeNested()`). Nested
  lists keep their bottom margin also at the end of a quote (their rule beats `blockquote *:last-child`); outside
  quotes it merges into the outer list's margin.
- **Quote text is italic** (Phorge's `blockquote`), and an italic space is narrower: sizes that include a space (the
  checklist item's indent) are measured in a quote too (`--rme-quote-check-indent`).
- **Overlays:** the editor is a stacking context (`isolation: isolate`), else browsers paint its resize grip and edge
  above Phorge's image lightbox (z-index 12). Firefox paints it but `elementFromPoint` does not report it, so only
  Chromium can test it.
- **Touch:** on touch screens the browser places the cursor, not CodeMirror; Firefox puts it before a non-editable
  widget on a line without text (an empty checklist item). Playwright's Firefox has touch events only with the
  preference `dom.w3c_touch_events.enabled`, and `launchOptions` work only at the top of a spec file: `e2e/touch.spec.ts`.
- **Playwright's `Control+Shift+z` reaches CodeMirror as undo** (the key is sent as "z"): use `Control+y` for redo.
  Chromium's `keyboard.insertText` over a selection lost the line breaks of the text; start a new page with
  `startWith` instead.
- **Unit tests with a real CodeMirror** in jsdom need `Range.prototype.getClientRects`/`getBoundingClientRect` stubs
  (see `test/two-steps.test.ts`).
- **Firefox asks in a dialog of the browser which app opens an unknown scheme** (`onedriphe:`, `ms-word:`), and that
  dialog takes the mouse from the page: Playwright's clicks then reach nothing, while scripts in the page still run
  (Chromium ignores such links). Tests catch such links in the capture phase (`preventDefault`) and check their href
  (`features.spec.ts`, SharePoint links).
- **Database config wins over `local.json`**, and an administrator's choices in _Config_ are in the database. Tests
  that change an option set it with `bin/config set --database` and put back what was there, in a `finally` around
  everything, also around checks that a value is refused: a run with the validation broken saved its invalid value
  and later runs restored that (`databaseConfig`, `setDatabaseConfig` in `phorge.spec.ts`).
- **Trying things out by hand as `admin` breaks the userscript tests**: they run as admin, and with a tool on for
  admin (Phizziwig, Phuture) the installed library takes their pages. Try things as alice, or set admin's tools back
  to Off/Default afterwards.

## Before calling a change done

Every item, also for a change that looks small; say which were skipped and why.

1. **Tests** cover the change, and each new piece of logic was broken on purpose and caught (see below).
2. **Look at it.** Tests check behavior, not looks: a settings box once passed its E2E test with its text and button
   stuck to the box's edges. Take screenshots on the dev instance of every page and state the change touches, in
   Chromium and Firefox, at desktop and phone width (Phorge's phone layout differs: header buttons show only their
   icon), and compare them with Phorge's own pages around it: alignment, padding, wording, what a user sees first. Use
   Phorge's components (`PHUIObjectBoxView` with buttons in its header, `PHUIPropertyListView`, `PHUIButtonView`,
   the editor's toolbar buttons) rather than own markup, and Phorge's behavior (e.g. its buttons open in the same
   tab). Show the screenshots to the maintainer with the result, and ask when unsure about a look.
3. **Documentation** that users or administrators read (see Decisions).
4. **Review**: subagents for larger changes (see below); for every change, `git diff --cached` and the message read
   for data of organizations (see "This repository is public").

## Testing practice

- Every test must be able to catch a real bug. New logic is checked by breaking it on purpose ("mutation checks",
  small scripts in the agent's scratchpad that change one line, run the tests, and restore it); add a test when a
  change survives.
- The E2E tests do not use `bypassCSP`: Phorge's Content-Security-Policy is part of what the tools must cope with
  (the userscript is injected with `page.evaluate(script)`, with a `GM.xmlHttpRequest` shim).
- No fixed sleeps: `expect.poll`, Playwright's clock (`page.clock`), `settled()` or `frames()` (`e2e/helpers.ts`, for
  checks that something does not happen); fake timers in unit tests. Phuture's midnight tests run in Europe/Berlin
  and America/New_York.
- `settled()` waits for the editor's `aria-busy`, which covers the renderings and the measurement of the space between
  blocks. A change of the page's styles (also a font loading for content a test adds) makes the editor measure again,
  from no space: call `settled()` again after changing the page (it was flaky without, 1 run in 40).
- **Pixel checks measure from what the browser drew, not from element boxes**: glyphs and images are drawn on whole
  pixels, so two places with the same layout at different fractions of a pixel differ by a pixel in each (the list
  test failed that way after a font update, with the layout equal to 0.001px). `markers()` in `e2e/editor.spec.ts`
  takes each marker from the drawn first letter.
- A mutation made with `sed` may silently not apply (Prettier wraps lines differently): count the changed line with
  `grep -c` before running the tests, else a passing test proves nothing.
- Reproduce a reported bug in a throwaway `e2e/zz-*.spec.ts` (delete it afterwards) before fixing it, with invented
  data (see "This repository is public"); for a hang, Chromium's CDP `Debugger.pause` shows the stack. A click needs
  the target in the window (`scrollIntoViewIfNeeded`): `page.mouse.click` outside it does nothing.
- The full E2E run (`npm run e2e`, both browsers and the extension run) takes about 4–5 minutes; the Dark Reader test
  can fail under load in Firefox (it passed on rerun every time).
- The test fixtures (`test/fixtures/`) come from the PHP engine of the dev instance: `node scripts/generate-*.mjs`
  after changing a corpus or Phorge's version.
- Reviews by several subagents in parallel (changes, data loss, security, UX/quality) find real bugs; check each
  finding in the code before fixing it.
