# Plan 015: The Files tab and commit diffs can hide changes that are only whitespace

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 8a4f00e -- apps/web/src/features/pr-files apps/web/src/i18n/messages/files.tsx apps/web/e2e apps/web/package.json bun.lock`.
> Confirm that `buildFileDiff` in `apps/web/src/features/pr-files/diff-items.ts` still ends
> with `return parseDiffFromFile(oldFile, newFile)`, that `useDiffItems` in
> `use-diff-items.ts` still keeps a `parsed` map keyed by path, that `FilesViewState` in
> `view-state.ts` still has `diffStyle`, `overflow`, `panelWidth`, `panelCollapsed`,
> `commentFilter`, and that `bun.lock` still pins `@pierre/diffs@1.7.2` and `diff@9.0.0`.
> A newer `@pierre/diffs` is routine drift only if the probe in Step 1 still passes.

## Status

- **Priority**: P1 (roadmap A3: a basic option of every diff tool, wanted before the public launch on 2027-01-12)
- **Effort**: M (one pure module, plumbing through one hook, four small UI pieces, three languages, one e2e scenario)
- **Risk**: LOW for data (display only: nothing sent to Azure DevOps changes). MED for review
  quality: a hidden indentation change can change meaning in Python, YAML or a Makefile, so the
  page must always say when changes are hidden.
- **Depends on**: none open. Builds on Plans 005 (diff viewer), 006 (comments), 007 (commit diffs), 009 (suggestions), all DONE.
- **Category**: direction
- **Planned at**: commit `8a4f00e`, 2026-11-29

## Why this matters

A pull request that reformats a file, changes its indentation, or converts line endings shows
hundreds of changed lines in azdiffs today, and the real change is lost among them. A file
converted from LF to CRLF shows every line as changed. Every diff tool the reviewer has used
before can hide such changes, so its absence is one of the first things a new user reports.
After this plan the reviewer presses one key and sees only the lines whose content changed,
while every comment, suggestion and line number still refers to the real file.

## Decisions already made (planning, 2026-11-29; the owner approved the feature in outline)

- **View options gets a "Whitespace" choice: Show (default) or Hide.** It has a single-key
  shortcut, it is listed in the `?` help, and it is remembered the same way as the layout and
  the long-lines choice (this browser, every pull request).
- **Hide ignores changes that are only whitespace**: leading whitespace, trailing whitespace,
  and the amount of whitespace inside a line.
- **It applies to the Files tab and to commit diffs.**
- **A file whose changes are all whitespace stays in the tree.** Its card shows one line that
  says so, with a way to show the changes.
- **Comments stay on the right lines.** A thread on a hidden line must still be reachable.
  New comments, suggestions and Apply suggestion always use the real file content and the
  real line numbers.
- **The option never changes what is sent** to Azure DevOps or to the AI summary.

## Decisions made in planning (2026-11-29; each is one place in the code, so the owner can change it)

1. **The rule.** Two lines are the same when they are equal after this normalisation: remove
   the line break, trim both ends, replace every run of whitespace (JavaScript `\s`) with one
   space. This is `git diff -b` plus ignoring leading whitespace. It is **not** `git diff -w`
   (what GitHub's "Hide whitespace" uses), which removes all whitespace: with this rule
   `a=b` → `a = b` and `foo( 1 )` → `foo(1)` still show as changes, and so does `a b` → `ab`.
   The rule lives in one function, `normalizeLine`. Changing it to `-w` is one line.
   What Azure DevOps itself hides was not checked.
2. **Blank lines.** An added or removed blank line still shows (as in `git diff -w` and on
   GitHub). A blank line that only gains or loses spaces is hidden.
3. **Line endings.** A change from LF to CRLF (or back) is hidden. A final line break that
   was only added or removed is hidden too. `git diff -w` shows the second one; here a line
   break counts as whitespace.
4. **A line with a real change shows all of its changes**, whitespace included, in the
   word-level highlight. Hide only removes lines that have no other change.
5. **Threads on a hidden line** use the mechanism that already exists for lines outside the
   shown hunks: when the line is not rendered, the thread is listed at the top of its file
   with the note "Comment on line N, outside the lines shown". No new code path.
6. **Line counts follow the option** where the diff is shown: the file card's `+n −m`, the
   tree, and the top bar. The Overview's `+a −d` always counts every change, so totals are
   **not remembered** while any counted file has whitespace hidden.
7. **An indicator while Hide is on** (beyond the contract above; remove it if the owner
   objects): a "Whitespace hidden" pill in the review top bar that turns the option off when
   pressed. Reason: the choice is remembered across pull requests, and silently hiding an
   indentation change during a review is the one way this feature can do harm.
8. **"Show changes" on a whitespace-only file** shows that one file's whitespace changes. It
   lasts until the option is toggled or the comparison changes.
9. **Shortcut: `i`** (ignore whitespace). Free in the Files view (`j k n p c v x s w t ?`
   and the `g` sequences are taken) and in the Conflicts tab (`j k n p c 1 2 3 space e o g ?`).

## Product contract (after this plan)

- **View options** (Files tab and commit diffs): a row "Whitespace" with a two-choice
  segmented control, **Show** | **Hide**, below "Long lines". Default Show.
- **`i`** toggles it outside text fields. The `?` dialog lists
  `i` — "Show / hide whitespace changes".
- **Hide on**:
  - Lines that differ only by the rule above are not changes. They appear as ordinary
    unchanged lines when they are next to a real change, and are folded into the
    "N unmodified lines" separators otherwise.
  - The top bar shows a pill "Whitespace hidden". Pressing it sets the option to Show.
  - A text file with both versions whose changes are all whitespace keeps its card and its
    tree row. The card body shows "Only whitespace changed in this file." and a small
    button "Show changes".
  - `+n −m` on cards, in the tree and in the top bar count the lines shown as changed.
- **Unchanged by the option**: added files, deleted files, binary files, files not loaded
  yet, the file list, the order of files, Viewed marks, the comment filter, the
  "Since update N" comparison, the Overview, the Conflicts tab, the AI summary.
- **Comments**: the gutter `+`, drag selection and `c` open a comment box on the real line
  numbers of the real file. "Suggest change" pre-fills the real text of those lines,
  indentation included. Apply suggestion is not touched.
- **Persistence**: `localStorage` key `azdiffs:files-view` (the existing one) gains
  `"whitespace": "show" | "hide"`. Anything else stored there reads as Show.
- **No refetch**: toggling recomputes diffs from file contents already in memory. It sends
  no request to Azure DevOps.

### New user-visible strings (English; add Brazilian Portuguese and Spanish the same way)

All in `apps/web/src/i18n/messages/files.tsx`. `Translation<typeof en>` makes a missing key
a type error in `ptBR` and `es`.

| Key | English | Suggested pt-BR | Suggested es |
| --- | --- | --- | --- |
| `viewOptions.whitespace` | `Whitespace` | `Espaços` | `Espacios` |
| `viewOptions.showWhitespace` | `Show` | `Mostrar` | `Mostrar` |
| `viewOptions.hideWhitespace` | `Hide` | `Ocultar` | `Ocultar` |
| `shortcuts.whitespace` | `Show / hide whitespace changes` | `Mostrar / ocultar alterações só de espaços em branco` | `Mostrar / ocultar cambios solo de espacios en blanco` |
| `toolbar.whitespaceHidden` | `Whitespace hidden` | `Espaços ocultos` | `Espacios ocultos` |
| `toolbar.whitespaceHiddenTitle` | `Changes that are only whitespace are hidden. Show them (i)` | `Alterações só de espaços em branco estão ocultas. Mostrar (i)` | `Los cambios solo de espacios en blanco están ocultos. Mostrar (i)` |
| `annotations.whitespaceOnly` | `Only whitespace changed in this file.` | `Só espaços em branco mudaram neste arquivo.` | `Solo cambiaron espacios en blanco en este archivo.` |
| `annotations.showWhitespace` | `Show changes` | `Mostrar alterações` | `Mostrar cambios` |

The View options label column is `5.5rem` wide at 12px, which is why the pt-BR and es labels
are the short forms. Check that they fit on one line.

## Current state

- `apps/web/src/features/pr-files/diff-items.ts` — pure. `buildFileDiff(file, oldSide, newSide, baseCommit)`
  makes two `FileContents` (`{ name, contents, cacheKey, lang }`) and ends with
  `return parseDiffFromFile(oldFile, newFile)` (line 149). `diffStats` sums
  `hunk.additionLines` / `hunk.deletionLines`. `isLineRendered(fileDiff, side, lineNumber)`
  is true inside a hunk or in a gap of at most `COLLAPSED_CONTEXT_THRESHOLD` (1) line.
  `lineTextOf(fileDiff, side, lineNumber)` reads `fileDiff.additionLines` /
  `deletionLines`. `buildDiffItem` puts a thread under its line when `isLineRendered`, and
  otherwise into `offDiff` of the file annotation (`lineNumber: 0`). `FileNotice` is the
  union `loading | not-loaded | binary | too-large | error`.
- `apps/web/src/features/pr-files/use-diff-items.ts` — `useDiffItems({ changeSet, sides, threads, filter, collapsed, priority, composers })`.
  A `parsed` ref maps path → `{ id, old, new, fileDiff, error }`. An effect computes missing
  or stale diffs in 8 ms slices, on-screen paths first; a diff is stale when
  `done.old !== state.old || done.new !== state.new`. The memo builds one `DiffItem` and one
  `FileSummary { file, notice, stats, threadCount }` per file; the item is rebuilt when its
  `signature` (which starts with the parsed `id` and the notice) changes.
- `apps/web/src/features/pr-files/view-state.ts` — `FilesViewState`, `DEFAULTS`,
  `parseViewState(raw)` (keeps only well-formed values), `updateViewState(patch)`,
  `useViewState()`. Storage key `azdiffs:files-view`. No test file exists for it.
- `apps/web/src/features/pr-files/components/view-options.tsx` — the popover. Rows are
  `<Row label>` with a `Segmented<T>` from `components/ui/controls.tsx`. The "Changes" and
  "Comments" rows are hidden when `readOnly` (a commit diff). The new row is shown in both.
- `apps/web/src/features/pr-files/components/files-view.tsx` — `FilesWorkspace` serves the
  pull request **and** commit diffs (`apps/web/src/features/pr-commits/components/commit-diff-view.tsx`
  renders `<FilesWorkspace source={{ kind: 'commit', … }} />`), so one change covers both.
  Relevant places: `useViewState()` (line 231); `lineText` callback built on `lineTextOf`
  (line 253), given to the review controller and to suggestions; `useDiffItems(…)` call
  (line 310); `useShortcuts({ … s, w, t, '?' })` (line 558); `totals` memo and the
  `rememberTotals` effect (lines 633–652); `renderAnnotation` with
  `actions={{ retry, loadLarge, load }}` (line 767); top bar `tools` with `ViewedProgress`,
  the search button and `<ViewOptions …>` (lines 844–870).
- `apps/web/src/features/pr-files/components/annotations.tsx` — `FileActions { retry, loadLarge, load }`
  and `Notice`, a `switch (notice.kind)`. The `too-large` case is the model: a muted 12px
  line plus a `SMALL_BUTTON`.
- `apps/web/src/features/pr-files/keyboard.ts` — `SHORTCUTS` (the `?` list; "keep in step
  with the handlers in files-view.tsx") and `useShortcuts`.
- `apps/web/src/features/pr-files/diff-totals-cache.ts` — `rememberTotals` /
  `rememberedTotals`: the Overview reads the pull request's `+a −d` from here.
- `apps/web/src/features/pr-summary/collect.ts` — the AI summary builds its own patches with
  `createTwoFilesPatch` from `diff`. It does not call `buildFileDiff`. Do not touch it.
- `apps/web/src/features/pr-review/` — anchors, suggestions and Apply suggestion take line
  numbers from the selection and text from `lineText` or from Azure DevOps. None of them
  reads hunks. Do not touch them.
- File contents are decoded as they are (`file-content.ts`): CRLF is kept in the text.

### What the diff library does (checked on 2026-11-29 by running `@pierre/diffs@1.7.2` and `diff@9.0.0`)

| Fact | Evidence |
| --- | --- |
| `parseDiffFromFile(old, new, options)` passes `options` to jsdiff's `createTwoFilesPatch`, then calls `processFile(patch, { oldFile, newFile, cacheKey })` | `dist/utils/parseDiffFromFile.js` |
| The library's own `ignoreWhitespace: true` compares lines with `String.trim` only. `foo(1,  2)` → `foo(1, 2)` still shows as a change, so it does not meet the rule decided above | probe: one extra changed line remained |
| With `ignoreWhitespace`, the diff's `cacheKey` is the same as the normal diff's (`ck1:["diff",old,new]`). The worker pool caches by that key | probe |
| `processFile` is exported from `@pierre/diffs` and typed (`ProcessFileOptions { oldFile, newFile, cacheKey, throwOnError, … }`) | `dist/index.d.ts`, `dist/utils/parsePatchFiles.d.ts` |
| When both files are given, `additionLines` / `deletionLines` come from the real file contents, split after each `\n`. The patch gives only hunk positions | `dist/utils/parsePatchFiles.js` lines 86–87; probe: line 3 kept its real tab, spaces and `\r\n` |
| A patch made from normalised text plus the real files gives hunks for real changes only, with real line numbers | probe: LF→CRLF + reindent + one real edit in 26 lines → one hunk, one changed line (plain diff: 26 changed lines) |
| A patch with no hunks gives a diff with `hunks: []` and `type: 'change'` (`'rename-pure'` when the names differ). It does not throw | probe |
| `diff` is already a dependency of `apps/web` (`"diff": "^9.0.0"`; used in `pr-conflicts` and `pr-summary`) | `apps/web/package.json` |

**Not checked**: which version's text the library draws in the *old* column for an unchanged
line whose two versions differ in whitespace, and what exactly the worker pool caches under
the diff's `cacheKey`. The plan is safe either way (see Step 1 and the limits below).

### Design rules that apply (from `.factory/design/DESIGN.md`)

- "Use tokens, not literal colors." "13px for dense UI … Metadata, counts, hints: 12px, `muted`."
- "**Segmented**: a WAI-ARIA radio group (arrow keys, one tab stop)."
- "**IconButton / IconLink**: always `aria-label` + `title`." "Status … written out next to any color."
- "pills full" (`rounded-full`). "Inside virtualized components (tree, diff) change colors only, never sizes."
- "`SMALL_BUTTON` (dense rows)", height 28px.

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install (the worktree may have no `node_modules`) | `bun install` | exit 0, `bun.lock` unchanged |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint + format | `bun run lint` (fix with `bun run lint:fix`) | exit 0 |
| Unit tests | `bun run test` | all pass |
| Unit tests, this feature | `cd apps/web && bun test src/features/pr-files` | all pass |
| Browser install (once) | `bunx playwright install chromium` | exit 0 |
| Browser tests | `bun run e2e` | all pass (builds the e2e bundle first) |
| Package check | `bun run pack:check` | passes |

## Implementation rules relevant to this plan

- **One owner of the rule.** `normalizeLine(line: string): string` =
  `line.trim().replace(/\s+/g, ' ')`. Nothing else decides what "only whitespace" means.
- **Line count must not change.** `normalizeForDiff(text)` splits on `\n`, drops the empty
  last piece when the text ends with `\n`, normalises each line (this also removes a `\r`
  before the `\n`), joins with `\n` and always ends with `\n`. `''` stays `''`. The library
  splits the real text after each `\n` too, so line N of the normalised text is line N of
  the real file. This equality is what keeps comments on the right lines; test it.
- **Never show or send normalised text.** It is used only to compute hunk positions. The
  `FileContents` given to the library hold the real text.
- **Target shape** (new file `apps/web/src/features/pr-files/whitespace.ts`, pure):

  ```ts
  import { type FileContents, type FileDiffMetadata, processFile } from '@pierre/diffs'
  import { createTwoFilesPatch } from 'diff'

  export function normalizeLine(line: string): string
  export function normalizeForDiff(text: string): string

  /** The diff of two text versions with whitespace-only line changes left out of the hunks. */
  export function whitespaceHiddenDiff(oldFile: FileContents, newFile: FileContents): FileDiffMetadata {
    const patch = createTwoFilesPatch(
      oldFile.name, newFile.name,
      normalizeForDiff(oldFile.contents), normalizeForDiff(newFile.contents),
    )
    const fileDiff = processFile(patch, {
      oldFile, newFile, throwOnError: true,
      cacheKey: `azd-ws:${JSON.stringify([oldFile.cacheKey, newFile.cacheKey])}`,
    })
    if (fileDiff === undefined) throw new Error('whitespaceHiddenDiff: no diff')
    if (newFile.lang !== undefined) fileDiff.lang = newFile.lang   // parseDiffFromFile does this
    return fileDiff
  }
  ```

  The cache key must differ from the normal diff's key: two diffs of the same files with
  different hunks must never share a worker-pool entry.
- **`buildFileDiff`** gains a fifth parameter `options: { hideWhitespace?: boolean } = {}`.
  When it is true **and both versions are text**, it returns `whitespaceHiddenDiff(oldFile, newFile)`.
  Added and deleted files, and every existing caller, keep `parseDiffFromFile`.
- **`useDiffItems`** gains `hideWhitespace: boolean` and
  `showWhitespaceFor: ReadonlySet<string>` (paths revealed by "Show changes"). A file is
  computed hidden when `hideWhitespace && !showWhitespaceFor.has(path)`.
  - `Parsed` records the mode it was computed in (`hidden: boolean`) and
    `whitespaceOnly: boolean` (hidden, both versions text, zero hunks, and the two real
    texts differ; a pure rename with identical text is not whitespace-only).
  - The effect also recomputes a file whose recorded mode is not the wanted one. Add both
    new inputs to its dependencies.
  - **While a recompute is pending, keep showing the diff already computed** (the other
    mode). Do not fall back to the "Loading file…" placeholder: the page must not flash or
    lose its scroll position for 150 files.
  - `FileSummary` gains `whitespaceHidden: boolean`: the mode of the diff its `stats` came
    from.
  - When the shown diff is `whitespaceOnly` and there is no other notice, the notice is the
    new `{ kind: 'whitespace-only' }`. Keep the real `fileDiff` for that item (not a
    placeholder), so `lineTextOf` still returns real text for replies and suggestions on its
    threads.
- **Totals.** Extract the sum in `files-view.tsx` (`totals` memo) into a pure, exported
  `sumTotals(summaries)` in `use-diff-items.ts` that also returns
  `whitespaceHidden: boolean` (true when any summary has it). The `rememberTotals` effect
  returns early when it is true. This also covers the moment after switching to Show, when
  some shown diffs are still the hidden ones.
- **View state.** `FilesViewState.whitespace: 'show' | 'hide'`, default `'show'`,
  `parseViewState`: `record.whitespace === 'hide' ? 'hide' : 'show'`. Export the type as
  `Whitespace`.
- **Revealed files** are component state in `FilesWorkspace` (a `Set<string>`), cleared when
  the change set changes (as `overrides` is, line 287) and when `view.whitespace` changes.
  `FileActions` gains `showWhitespace(): void`.
- **UI.** The View options row and the top-bar pill follow the design rules above. The pill
  is a `<button type="button">` with visible text (not an icon), `title` =
  `toolbar.whitespaceHiddenTitle`, `data-testid="whitespace-hidden"`, placed in the top bar
  `tools` before the search button, shown only when `view.whitespace === 'hide'` and the
  change set has files. The notice has `data-testid="whitespace-only"`.
- **Shortcut.** Add `i` to `useShortcuts` in `files-view.tsx` and one entry to `SHORTCUTS`
  in `keyboard.ts`, after `w`. Do not add it to `CONFLICT_SHORTCUTS`.
- Follow the file's existing style: comments explain why, messages come from `useT()`,
  no literal colors, Biome formatting (`bun run lint:fix`).

## Scope

**In scope**:
- `apps/web/src/features/pr-files/whitespace.ts` (create) and `whitespace.test.ts` (create).
- `apps/web/src/features/pr-files/diff-items.ts` (`buildFileDiff` option, `FileNotice` kind).
- `apps/web/src/features/pr-files/use-diff-items.ts` (mode, `whitespaceOnly`, `FileSummary.whitespaceHidden`, `sumTotals`).
- `apps/web/src/features/pr-files/pipeline.test.ts` (new cases in `describe('diff-items')`).
- `apps/web/src/features/pr-files/view-state.ts` and `view-state.test.ts` (create).
- `apps/web/src/features/pr-files/keyboard.ts`.
- `apps/web/src/features/pr-files/components/view-options.tsx`, `files-view.tsx`, `annotations.tsx`.
- `apps/web/src/i18n/messages/files.tsx` (en, ptBR, es).
- `apps/web/e2e/fixtures/pull-request-files.ts`, `apps/web/e2e/support/mock-azure-devops.ts`
  (only what the new scenario needs), `apps/web/e2e/whitespace.spec.ts` (create).
- `docs/reviewing.md`, `README.md` (the "Diff." bullet only).
- `.factory/plans/README.md` (this plan's row).

**Out of scope** (do not touch):
- `apps/web/src/features/pr-summary/**` — the AI summary must keep sending the real diff.
- `apps/web/src/features/pr-review/**` and `packages/azure-devops/**` — comments,
  suggestions and Apply suggestion must not learn about this option.
- `apps/web/src/features/pr-conflicts/**` — it has its own whitespace rules for "Fill safe choices".
- `apps/web/src/features/pr-files/use-file-contents.ts`, `content-queue.ts` — no fetch changes.
- The README keyboard table: it lists a selection of keys (`t`, `?`, the tabs), not `s` or
  `w`, so `i` does not go there. The `?` dialog is the full list.
- A per-pull-request or per-file stored choice, a `?w=1` URL parameter, hiding added or
  removed blank lines, and a `-w` mode. Each is a later change if users ask.
- Upgrading `@pierre/diffs` or `diff`.

## Git workflow

- Work on the current branch unless the operator names another. Recent commit subjects are
  imperative sentences without a prefix, for example "Add Copilot summaries and polish
  review navigation".
- Commit only if the operator asked. Do not push and do not open a pull request unless told to.

## Steps

### Step 1: The pure module and the probe

Create `whitespace.ts` as shaped above and `whitespace.test.ts`. The tests in the test plan
are the probe that the library still behaves as recorded: real line text kept, real line
numbers, zero hunks for a whitespace-only change.

**Evidence**: `cd apps/web && bun test src/features/pr-files/whitespace.test.ts` → all pass.
If "real line text kept" or "line numbers equal" fails, stop (see STOP conditions).

### Step 2: The diff pipeline

`buildFileDiff` option; `FileNotice` gains `{ kind: 'whitespace-only' }`; `useDiffItems`
gains the two inputs, the recorded mode, `whitespaceOnly`, `FileSummary.whitespaceHidden`
and `sumTotals`. Add the `whitespace-only` case to `Notice` in `annotations.tsx` (its
`switch` has one `case` per notice kind and no default; model the new one on `too-large`)
with the `showWhitespace` action.

**Evidence**: `bun run typecheck` → exit 0; the new `pipeline.test.ts` cases pass.

### Step 3: State, controls and wiring

`view-state.ts`; the "Whitespace" row in `view-options.tsx` (props `whitespace`,
`onWhitespaceChange`, shown also when `readOnly`); in `files-view.tsx`: pass
`hideWhitespace` and `showWhitespaceFor` to `useDiffItems`, the revealed-files state, the
`i` shortcut, the pill, `sumTotals` and the `rememberTotals` guard, the `showWhitespace`
action. `keyboard.ts`: the `SHORTCUTS` entry. `files.tsx`: the eight strings in three
languages.

**Evidence**: `bun run dev`, open a pull request, press `i`: the pill appears, the View
options row shows Hide selected, `?` lists the key. Or go straight to Step 4's e2e.

### Step 4: Browser tests

Add a whitespace scenario and `e2e/whitespace.spec.ts` (see the test plan). Recommended
fixture: a flag on the existing small pull request, `FilesScenario.whitespace?: boolean`
(set in a test with `azureDevOps.scenario.files.whitespace = true`, as
`azureDevOps.scenario.files.iterations = 3` is set in `files.spec.ts:279`). The small pull
request already supports threads and comment writes (`azureDevOps.writes`), which a new
pull request id would not (the 150-file one, id 1500, answers `threads` with an empty list).
With the flag off, every existing fixture byte stays the same.

### Step 5: Documentation and gates

- `docs/reviewing.md`: a short section "Hiding whitespace changes" before "Writing comments
  and suggestions". Say: where the option is and its key; the rule in one sentence with one
  example that is hidden (reindented line, trailing spaces, CRLF) and one that is not
  (`a=b` → `a = b`, an added blank line); that an indentation change can change meaning in
  Python or YAML and the pill shows that changes are hidden; that comments and suggestions
  use the real lines; that counts follow the option and the Overview does not; that the
  choice is remembered by the browser.
- `README.md`, "Diff." bullet: add "an option to hide whitespace changes".
- Run every gate in "Commands you will need". Update the plan row.

## Test plan

**`whitespace.test.ts`** (new; structure as `pipeline.test.ts`: `bun:test`, hand-written
fixtures, no real code or names):

- `normalizeLine`: leading spaces and tabs; trailing spaces; inner runs (`a   b` = `a b` =
  `a\tb`); `a b` ≠ `ab`; `a=b` ≠ `a = b`; a line of spaces = an empty line; `\r` at the end.
- `normalizeForDiff` keeps the line count: for texts with and without a final line break,
  with CRLF, with a lone `\n`, and for `''`, the number of lines equals the length of the
  library's `additionLines` for the same real text.
- `whitespaceHiddenDiff`:
  - **indentation-only change** of one line in a 40-line file → `hunks` is empty.
  - **trailing whitespace** added to one line → empty.
  - **inner amount** (`foo(1,  2)` → `foo(1, 2)`) → empty.
  - **mixed real and whitespace change on one line** (`  return a` → `    return b`) → one
    hunk, one addition and one deletion, on the real line number.
  - **real change plus whitespace-only changes elsewhere** → only the real line is in a
    change block; `diffStats` is `{ additions: 1, deletions: 1 }`.
  - **CRLF versus LF**: the new version is the old one with `\r\n` → empty hunks (and the
    same pair through `buildFileDiff` without the option changes every line: this is the
    case the feature exists for).
  - **final line break removed only** → empty.
  - **added blank line** → one addition.
  - **real text kept**: `lineTextOf(diff, 'additions', n)` returns the real line with its
    tab or spaces; `diff.additionLines.length` equals the real line count.
  - **cache key** differs from `buildFileDiff(…)`'s for the same two files, and is defined.
  - **rename with only whitespace changes** → `type` is `'rename-pure'`, `prevName` is the old path.
- `pipeline.test.ts`, in `describe('diff-items')` (reuse its `text`, `lines`, `modified`,
  `thread`, `fileContext`, `at` helpers; model on "threads on the same line group oldest
  first; off-diff threads fall back to the file"):
  - `buildFileDiff(…, { hideWhitespace: true })` on an added file and on a deleted file
    equals the result without the option.
  - **thread on a hidden line**: line 30 changes only its indentation, line 10 really
    changes, a thread sits on line 30 of the new version. Without the option it is a
    `threads` annotation on line 30. With it, `isLineRendered(…, 30)` is false and
    `buildDiffItem` lists the thread in the file annotation's `offDiff` with
    `lineNumber: 30`. A thread on line 10 stays on line 10 in both.
  - `sumTotals`: sums additions and deletions, skips `stats: null`, and reports
    `whitespaceHidden` true when one summary has it.
- `view-state.test.ts` (new): `parseViewState` reads `"whitespace":"hide"`; missing, `"show"`
  and any other value give `'show'`; the other fields are unchanged by the new key.

**`e2e/whitespace.spec.ts`** (new; copy the helpers `fileItem`, `viewOptions`, `openSmall`
and the `test.use({ viewport })` line from `e2e/files.spec.ts`; the scenario makes the
small pull request contain (a) `src/client/retry.ts` with its existing real change plus
whitespace-only changes far from it — one reindented line, one with trailing spaces — and
an existing thread on one of those lines, and (b) one more modified text file whose change
is all whitespace: reindented and converted to CRLF):

1. Default Show: the reindented line is drawn as changed; no pill.
2. View options → Whitespace → Hide: the reindented line is no longer drawn as changed, the
   real change still is, the pill "Whitespace hidden" is visible, the card's `+n −m` drops
   to the real change. `azureDevOps.requests` has the same number of `blobs` and `items`
   requests as before the click.
3. The whitespace-only file: tree row still there; card shows "Only whitespace changed in
   this file." and "Show changes"; pressing it draws the changes for that file only.
4. The thread on the hidden line is at the top of `retry.ts`
   (`[slot="annotation-additions-0"]`) with its text visible.
5. **Comment line numbers with the option on**: with Hide, comment on a line of `retry.ts`
   below the hidden lines (hover the line and press the gutter `+`; copy the helper at
   `e2e/review.spec.ts:31-50`). The body of
   the `POST …/threads` write (`azureDevOps.writes`) has `rightFileStart.line` equal to the
   real line number, the same value the test gets with Show.
6. `i` toggles (pill appears and goes); typing `i` in the file filter does not.
7. Reload: Hide is still selected (model on "layout, wrapping and the tree width persist
   across a reload", including `problems.allow(ABORTED_BY_RELOAD)`).
8. A commit diff (`${PR_PATH}/commits/${COMMITS.newest}`, opened as in
   `e2e/overview.spec.ts:449-472`) has the Whitespace row in View options, and `i` shows
   the pill there. The commit fixtures have their own contents, so this test checks the
   controls only; the unit tests cover the diff.
9. `expect(problems.list).toEqual([])` at the end of each test, as the other specs do.

Gates: `bun run typecheck && bun run lint && bun run test && bun run e2e && bun run pack:check`.

## Done criteria

- [ ] With Hide, a file converted from LF to CRLF with one real edit shows one changed line;
      with Show it shows every line (unit test and e2e).
- [ ] `i`, the View options row and the top-bar pill all change the same stored value, and
      it survives a reload (e2e).
- [ ] A whitespace-only file keeps its card and tree row, says "Only whitespace changed in
      this file.", and "Show changes" reveals it (e2e).
- [ ] A thread on a hidden line is visible at the top of its file (unit test and e2e).
- [ ] A comment written with Hide on carries the real line number in the request to Azure
      DevOps (e2e, step 5).
- [ ] Toggling sends no content request (e2e, step 2).
- [ ] `git diff --stat 8a4f00e -- apps/web/src/features/pr-summary apps/web/src/features/pr-review packages/azure-devops`
      prints nothing: what is sent to Azure DevOps and to the AI summary is untouched.
- [ ] `ptBR` and `es` have all eight strings; `bun run typecheck` exits 0.
- [ ] `bun run lint`, `bun run test`, `bun run e2e`, `bun run pack:check` exit 0. Run the
      new spec three times in a row (`cd apps/web && bunx playwright test e2e/whitespace.spec.ts --repeat-each 3`
      after `bun run e2e` built the bundle) → all pass.
- [ ] `docs/reviewing.md` and the README bullet describe the option.
- [ ] No file outside "In scope" is modified (`git status --short`).
- [ ] Plan row updated in `.factory/plans/README.md`.

## STOP conditions

- **The library no longer keeps real text or real line numbers** when `processFile` gets a
  patch made from other text (Step 1 fails after an upgrade or a lockfile change). Do not
  ship a mode that draws normalised text or shifted line numbers. The fallback is the
  library's own option with separate cache keys
  (`parseDiffFromFile({ …oldFile, cacheKey: old + ':ws' }, { …newFile, cacheKey: new + ':ws' }, { ignoreWhitespace: true })`).
  It hides leading and trailing whitespace only, which is less than the contract above, so
  report it and wait for the owner before shipping it.
- **A comment written with Hide on reaches Azure DevOps with a different line** than with
  Show (e2e step 5). Never ship that; report what differs.
- **The file annotation does not render on a diff with zero hunks**, so the whitespace-only
  line cannot be shown, and swapping in `placeholderFileDiff(file)` for that item makes
  `lineText` return null for its threads (suggestions in replies would lose the line's
  text). Report both observations before choosing.
- **The fix needs a change in `pr-review`, `pr-summary` or `packages/azure-devops`.** That
  breaks the "never changes what is sent" contract; report first.

A changed excerpt, a renamed helper or a failing test of your own is a reason to adapt and
recheck, not to stop.

## Maintenance notes

- **Known limits, on purpose**: whitespace inside string literals is hidden like any other
  (`"a  b"` → `"a b"`); indentation changes in Python, YAML and Makefiles are hidden; an
  unchanged line shown next to a real change may draw one version's whitespace in both
  columns of the split view (not checked which; the real text of each side is still what
  comments and suggestions use). The pill and the docs are the mitigation.
- **Changing the rule** (for example to `git diff -w`, as GitHub does): edit `normalizeLine`
  and its tests. Nothing else knows the rule.
- **Upgrading `@pierre/diffs`**: `whitespace.test.ts` is the guard. If a later version
  offers an option that ignores inner whitespace and gives the diff its own cache key,
  `whitespaceHiddenDiff` can become a call to it.
- **Since my last review / file groups / pending comments** (roadmap A4, C1, A2) read
  `FileSummary` and annotations. They get this option for free as long as they keep taking
  line numbers from the selection and text from `lineTextOf`, never from hunks.
- **Toggling on a large pull request** recomputes only files whose two versions are already
  loaded, in the existing 8 ms slices, visible files first. If it ever feels slow, cache
  both modes per file in `parsed`; do not move the work to a fetch.
- **Reviewers of this change** should check three things: the `rememberTotals` guard (the
  Overview must never show whitespace-hidden totals), that no path in `pr-review` or
  `pr-summary` changed, and the e2e assertion on the comment's line number.
