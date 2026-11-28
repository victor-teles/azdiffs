# Plan 005: Show a pull request's changed files as a fast, navigable diff with existing comments

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plan 002 is DONE: the client in
> `packages/azure-devops`, the session module (Azure CLI sign-in), the mirrored pull request route,
> and the Playwright mock helper exist. Reconcile routine drift.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (Azure DevOps has no patch endpoint; several response details need live confirmation)
- **Depends on**: `.factory/plans/002-azure-devops-connection.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

This is the core of the product: open an Azure DevOps pull request and read the
whole change comfortably. The inspirations (DiffsHub, Million Review, pulls.review)
all pair a file tree with one long virtualized diff surface, mark files as viewed,
and stay fast on pull requests with hundreds of files. Azure DevOps makes this
harder than GitHub because it offers no unified diff: the app must fetch both
versions of each changed file and compute the diff itself. This plan delivers the
read-only review surface, including existing comment threads shown in place.

## Current state

After Plans 001–002:

- `packages/azure-devops` exports `createAzureDevOpsClient`, `AzureDevOpsError`,
  `getPullRequest`, `getAuthenticatedUser`, `parsePullRequestUrl`, and
  `scripts/live-check.ts`. Responses are schema-validated at the boundary and
  mapped to the package's own types.
- The product is the `azdiffs` CLI (`apps/cli`, Node) serving the static interface
  (`apps/web`: Vite, React, TanStack Router and Query) on `http://127.0.0.1:4747`.
  The page calls Azure DevOps directly with an Entra token the CLI obtains from `az`.
- `apps/web` has `features/session/` (token holder, sign-in states,
  `useCurrentUser(organization)`), `lib/azure-devops.ts` (client for an
  organization), `lib/diffs/worker-pool.tsx`, a dev fixture route proving `CodeView`,
  and the route `/{org}/{project}/_git/{repo}/pullrequest/{id}` rendering a minimal header.
- `apps/web/e2e/support/mock-azure-devops.ts` fakes Azure DevOps from JSON fixtures.

### Azure DevOps facts (Microsoft Learn, REST 7.1)

All paths are under
`https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}`.
`repositoryId` comes from `getPullRequest(...).repository.id`.

**Iterations** — each push to the source branch creates one.
`GET /pullRequests/{pullRequestId}/iterations?api-version=7.1`
Fields: `id` (1-based), `createdDate`, `author`, `description`, `reason`
(`push | forcePush | create | rebase | retarget | resolveConflicts | unknown`),
`sourceRefCommit.commitId`, `targetRefCommit.commitId`, `commonRefCommit.commitId`.

**Changed files of an iteration**
`GET /pullRequests/{pullRequestId}/iterations/{iterationId}/changes?$top=&$skip=&$compareTo=&api-version=7.1`
- `$top` default 100, **max 2000**. The response carries `nextSkip` and `nextTop`; page until `nextSkip` is 0 or absent.
- `$compareTo` default `0` = compare against the common commit of source and
  target (the full pull request diff). A positive value compares against that earlier iteration.
- `changeEntries[]`: `changeTrackingId`, `changeId`, `changeType`, `originalPath`
  (for renames), and `item { path, objectId, originalObjectId }`.
  The docs' schema types `item` as a string but the service returns the object.
  The samples show `originalObjectId` only when `$compareTo` is set; **do not rely on it being present**.
- `changeType` is a comma-separated flag set from: `add`, `edit`, `rename`,
  `delete`, `undelete`, `encoding`, `branch`, `merge`, `lock`, `rollback`,
  `sourceRename`, `targetRename`, `property`, `none`. Example: `"edit, rename"`.
- Entries can describe folders; ignore entries whose item is a folder (`isFolder` or no blob `objectId`).

**File content** — there is no patch or unified-diff endpoint; "Diffs – Get" returns only changed paths.
- By blob id (content-addressed, cache forever):
  `GET /blobs/{sha1}?$format=octetstream&api-version=7.1` (`$format` values: `json | zip | text | octetstream`).
- By path at a commit (fallback when no blob id is known):
  `GET /items?path={path}&versionDescriptor.version={commitId}&versionDescriptor.versionType=commit&$format=octetStream&api-version=7.1`
  (confirm the exact `$format`/`Accept` combination that returns raw bytes with the live check).
- The old side of a change is `originalObjectId` when present; otherwise the item at
  `originalPath ?? path` in the comparison base commit (the iteration's
  `commonRefCommit` for `$compareTo=0`, or the earlier iteration's `sourceRefCommit`).
- No size limit is documented. Files up to 100 MB can exist.

**Comment threads**
`GET /pullRequests/{pullRequestId}/threads?$iteration=&$baseIteration=&api-version=7.1`
- With `$iteration` (right side) and `$baseIteration` (left side) the service
  returns thread positions tracked to that comparison. Pass the iteration being
  displayed; confirm with the live check what to send for the default
  compare-to-base view.
- Thread: `id`, `status` (`active | pending | fixed | wontFix | closed | byDesign | unknown`, absent on system threads),
  `isDeleted`, `publishedDate`, `lastUpdatedDate`, `comments[]`, `properties`,
  `threadContext`, `pullRequestThreadContext`.
- `threadContext`: `filePath`, and optionally `leftFileStart`, `leftFileEnd`,
  `rightFileStart`, `rightFileEnd`, each `{ line, offset }`; `line` is 1-based.
  Right = new version, left = old version. A thread with `filePath` and no positions is a file-level comment.
  A thread with no `threadContext` is a pull-request-level discussion (shown in Plan 007, not here).
- `pullRequestThreadContext`: `changeTrackingId`, `iterationContext { firstComparingIteration, secondComparingIteration }`, `trackingCriteria`.
- Comment: `id`, `parentCommentId`, `author { id, displayName, uniqueName }`,
  `content` (Markdown), `commentType` (`text | codeChange | system`),
  `publishedDate`, `lastUpdatedDate`, `isDeleted`, `usersLiked[]`.
- Threads whose first comment is `commentType: system` are activity records (votes, pushes, policy updates). Do not render them inline.

### Diff engine facts (from the `@pierre/diffs@1.7.2` type definitions)

```ts
import { parseDiffFromFile } from '@pierre/diffs'
import { CodeView, type CodeViewHandle } from '@pierre/diffs/react'

parseDiffFromFile(oldFile: FileContents | null, newFile: FileContents | null, options?): FileDiffMetadata
// FileContents = { name: string; contents: string; lang?: string; cacheKey?: string }
// FileDiffMetadata: { name, prevName?, type: 'change' | 'rename-pure' | 'rename-changed' | 'new' | 'deleted',
//                     hunks, isPartial, additionLines, deletionLines, cacheKey?, ... }
// Built from full contents, isPartial is false, so collapsed context can be expanded with no extra requests.

type CodeViewItem<A> = {
  id: string; type: 'diff'; fileDiff: FileDiffMetadata
  annotations?: DiffLineAnnotation<A>[]   // { side: 'additions' | 'deletions'; lineNumber: number; metadata: A }
  version?: number                        // bump when replacing an item's fileDiff or annotations
  collapsed?: boolean
}
```

- `lineNumber: 0` renders a file-level annotation above the first hunk.
- `<CodeView items options ref containerRef renderAnnotation renderHeaderPrefix renderHeaderFilenameSuffix renderHeaderMetadata renderCustomHeader onScroll selectedLines onSelectedLinesChange />`
  - `renderAnnotation(annotation, fileDiff, item) => ReactNode`
  - header render props receive the `CodeViewItem`.
- `CodeViewHandle`: `scrollTo(target)`, `updateItem(item)`, `addItems`, `getItem(id)`,
  `openSearch()`, `closeSearch()`, `navigateSearch('next' | 'previous')`.
  `scrollTo` targets: `{ type: 'item', id, align? }` and `{ type: 'line', id, lineNumber, side?, align? }`.
- Options (`CodeViewReactOptions`): `diffStyle: 'split' | 'unified'`,
  `overflow: 'scroll' | 'wrap'`, `theme`, `themeType: 'system' | 'light' | 'dark'`,
  `lineDiffType: 'word-alt' | 'word' | 'char' | 'none'`,
  `hunkSeparators: 'simple' | 'metadata' | 'line-info' | 'line-info-basic'`,
  `expandUnchanged`, `collapsedContextThreshold`, `stickyHeaders`,
  `diffIndicators: 'classic' | 'bars' | 'none'`, `tokenizeMaxLineLength`,
  `enableLineSelection`, `lineHoverHighlight`, `searchOptions`,
  `parseDiffOptions: { preferredDiffLib: 'jsdiff' | '@pierre/patches' }` (WebAssembly backend).
- CodeView binds Cmd/Ctrl+F to its own in-diff search unless `searchOptions.disableShortcuts` is set.

`@pierre/trees@1.0.0`: `import { FileTree, useFileTree, useFileTreeSelection, useFileTreeSearch } from '@pierre/trees/react'`;
`const { model } = useFileTree({ paths, initialExpansion: 'open', search: true, flattenEmptyDirectories: true })`;
`<FileTree model={model} style={{ height }} />`. The model has `setGitStatus(entries)`,
`scrollToPath(path, { focus })`, `getSelectedPaths()`, `resetPaths(paths)`, `setSearch(value)`.
It renders in a shadow root and keys everything by path string.

For any prop or shape not listed here, read the installed `.d.ts` files under
`node_modules/@pierre/diffs/dist` and `node_modules/@pierre/trees/dist`, and the docs at https://diffs.com/docs .

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Live check (uses the operator's `az login`) | `AZDO_PR_URL=… bun run --filter @azdiffs/azure-devops live-check` | redacted report, exit 0 |

## Product behavior

Route layout: `/{org}/{project}/_git/{repo}/pullrequest/{id}` becomes a layout with
a persistent pull request header and a **Files** tab at `…/pullrequest/{id}/files`.
The index redirects to `files` until Plan 007 adds an overview. Apply the same to the
project-less short route.

**Header**: title, `!id`, status, author, `source → target`, a "Viewed n / m" counter,
and "Open in Azure DevOps".

**Left panel — file tree**
- All changed files as a tree, directories flattened when they have a single child.
- Change marker per file: added, modified, deleted, renamed.
- Filter box. Selecting a file scrolls the diff to it. Scrolling the diff moves the tree's current-file highlight.
- Viewed files are visually de-emphasized. The panel is resizable and collapsible; width persists.

**Main panel — one virtualized diff of all files**
- Each file has a sticky header: path (old path → new path for renames), change
  marker, `+n −m` once computed, a **Viewed** checkbox, copy-path, and collapse.
- Toolbar: split/unified, wrap/scroll, "changes since" selector (see Iterations), a
  comments filter (all / active only / hidden). Choices persist per browser.
- Files load progressively. A file whose content has not arrived shows its header
  with a loading state, in its final position, so order and scroll never jump.
- Not rendered as a diff, with a clear reason in the file body:
  binary files; files over 1 MB on either side or with a line longer than 20,000
  characters ("Large file" with a **Load diff** button); files that failed to load (**Retry**).
- Collapsed by default with a "Generated file" note and one click to expand:
  lockfiles (`bun.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`,
  `Cargo.lock`, `packages.lock.json`, `*.lock`), `*.min.js`, `*.min.css`, `*.snap`,
  `*.designer.cs`, `*.g.cs`, and anything under `dist/` or `node_modules/`. Keep the list in one module.

**Iterations ("changes since")**
- Default: all changes (latest iteration vs. base).
- Options: "since update k" for each earlier iteration, labelled with its date and
  author. Selecting one reloads the file list with `$compareTo=k`. The choice lives
  in the URL search params so it is shareable.

**Viewed**
- Stored locally only (Azure DevOps exposes no public API for viewed state). Key:
  organization + repository id + pull request id + path → the file's `objectId` at
  the time it was marked. A file counts as viewed only while its current `objectId`
  matches, so a file that changes in a later push becomes un-viewed by itself.
- Marking a file viewed collapses it and moves focus to the next unviewed file.

**Existing comments (read-only in this plan)**
- File threads appear under the line they refer to: `rightFileEnd.line` on the
  additions side, or `leftFileEnd.line` on the deletions side when only left positions exist.
- Several threads on the same side and line render in one annotation, oldest first.
- File-level threads render above the first hunk (`lineNumber: 0`).
- If a thread's line is not present in the rendered diff (verify how CodeView treats
  an annotation inside collapsed context), it must still be reachable: list it in the
  file-level annotation as "Comment on line n" with its content.
- Each thread shows author, relative time, Markdown body, replies, and a status chip.
  Resolved threads (`fixed`, `closed`, `wontFix`, `byDesign`) start collapsed to one line.
  Deleted threads and deleted comments are hidden. System threads are excluded.
- Markdown is rendered without raw HTML. Links open in a new tab with `rel="noreferrer noopener"`.
  Images that point at Azure DevOps need authentication and are shown as links.

**Keyboard**

| Key | Action |
|---|---|
| `j` / `k` | next / previous file |
| `n` / `p` | next / previous comment thread |
| `v` | toggle viewed on the current file |
| `x` | collapse / expand the current file |
| `s` | split / unified |
| `w` | wrap / scroll |
| `t` | focus the file filter |
| `Cmd/Ctrl+F` | search inside the diff (CodeView's built-in search) |
| `?` | shortcut help |

Shortcuts are ignored while typing in an input. `@tanstack/react-hotkeys` is the
preferred way to register them if it is stable at execution time; otherwise one
small keydown module.

**States**: loading skeleton for the file list; empty ("No file changes in this
comparison"); pull request with no iterations (`supportsIterations: false`) shows a
clear unsupported message; partial failure per file; if the Azure CLI session
ends mid-review, the sign-in state from Plan 002 appears and, after **Try again**
succeeds, the view resumes without losing scroll position.

## Implementation rules relevant to this plan

- **Pipeline ownership**: one module turns Azure DevOps data into diff items. Suggested shape:

  ```
  packages/azure-devops/src/
    iterations.ts      listIterations, listIterationChanges (pages internally, returns files only)
    content.ts         getBlobBytes, getItemBytesAtCommit
    threads.ts         listThreads
  apps/web/src/features/pr-files/
    change-set.ts      ChangeSet = { baseCommit, targetCommit, files: ChangedFile[] }  (pure)
    file-content.ts    bytes → { kind: 'text', text } | { kind: 'binary' } | { kind: 'too-large' }  (pure)
    diff-items.ts      ChangedFile + contents + threads → CodeViewItem  (pure)
    thread-anchors.ts  thread → { path, side, lineNumber } | 'pull-request' | 'system'  (pure)
    content-queue.ts   prioritized, concurrency-limited loader
    viewed-store.ts
    generated-files.ts
    components/…
  ```
- `ChangedFile` is the app's own type: `{ path, originalPath?, change: 'added' | 'modified' | 'deleted' | 'renamed', objectId?, originalObjectId?, changeTrackingId }`.
  Map the flag-set `changeType` to it in one place (`"edit, rename"` → `renamed`).
- **Content loading**: at most 6 concurrent requests. Queue in tree order;
  selecting or scrolling to a file moves it to the front. Blob responses are cached
  by `objectId` with `staleTime: Infinity`. For pull requests with more than 1,000
  changed files, auto-load the first 300 and load the rest on demand.
- **Decoding**: detect UTF-16 by byte-order mark and decode accordingly (common in
  repositories from Windows toolchains); otherwise UTF-8. A NUL byte in the first
  8 KB means binary.
- **Placeholders**: an item for a not-yet-loaded file is built from two empty
  `FileContents` so the header renders; when content arrives, replace the item and
  increase `version`. Verify this renders acceptably; if an empty diff misbehaves,
  render a one-line placeholder file instead. Order must stay stable either way.
- Set `fileDiff.cacheKey` (or the `FileContents.cacheKey`s) from the two object ids
  so the worker pool's highlight cache is effective.
- Diff computation must not freeze the page. Measure on a 150-file fixture; if
  building items blocks the main thread for more than ~50 ms at a time, compute in
  small batches between frames, try `preferredDiffLib: '@pierre/patches'`, or move
  `parseDiffFromFile` into a dedicated worker.
- Server state in TanStack Query; view state (diff style, wrap, panel width,
  comment filter) in a small persisted store; iteration selection in URL search params.
  Threads refetch on window focus and every 60 s while the tab is visible.
- Pure modules take values and return values. No fetch, storage, or React inside
  `change-set`, `file-content`, `diff-items`, `thread-anchors`.
- Never use `dangerouslySetInnerHTML` for Azure DevOps content. The Markdown
  component lives at `apps/web/src/components/markdown.tsx` and disallows raw HTML;
  Plans 006 and 007 reuse it.
- Accessibility: every control is keyboard reachable with a visible focus ring;
  the viewed checkbox is a real checkbox with a label naming the file; status is
  never conveyed by color alone.

## Scope

**In scope**:
- `packages/azure-devops/src/{iterations,content,threads}.ts`, schemas, tests, and `scripts/live-check.ts` additions
- `apps/web/src/features/pr-files/**`
- `apps/web/src/components/markdown.tsx` and small shared presentational pieces it needs
- Pull request layout route, `files` route, redirects, for both URL forms
- `apps/web/e2e/**` fixtures and specs
- `apps/web/package.json` (add `@pierre/trees`, a Markdown renderer, optionally `@tanstack/react-hotkeys`)
- `.factory/plans/README.md` (status row)

**Out of scope**:
- Creating, replying to, resolving comments; voting (Plan 006).
- Overview, description, discussion, commits, reviewers, checks (Plan 007).
- Per-commit diffs (Plan 007). Editing files. Syntax themes picker. AI features.
- Persisting blob content across sessions (IndexedDB / Cache Storage).

## Git workflow

- Branch `factory/005-pull-request-diff-viewer` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push or open a pull request unless instructed.

## Steps

### Step 1: Extend the client and the live check

Add `listIterations`, `listIterationChanges`, `getBlobBytes`, `getItemBytesAtCommit`,
`listThreads`. Extend `live-check.ts` to print, for the pull request in `AZDO_PR_URL`:

1. Whether `item.originalObjectId` is present with `$compareTo=0`, and with `$compareTo=1` when a second iteration exists.
2. The exact request that returns raw bytes for a blob and for an item at a commit, and the response content type.
3. Which `changeType` strings occur.
4. Thread positions with no iteration parameters versus with `$iteration` set, for one file thread.
5. Whether a thread created in the Azure DevOps web UI on the default (all changes) view reports `firstComparingIteration == secondComparingIteration`.
6. The `offset` values the Azure DevOps web UI writes for a whole-line comment (start and end), compared with the commented line's length. Plan 006 writes threads using this convention.

Record the answers in Maintenance notes of this plan file. If credentials are
unavailable (`az` missing or not logged in), implement to the documented behavior
with the `originalObjectId` fallback, and report the live check as NOT RUN.

### Step 2: Pure pipeline

Implement `change-set.ts`, `file-content.ts`, `thread-anchors.ts`, `diff-items.ts`,
`generated-files.ts`, `viewed-store.ts` with table-driven unit tests (see Test plan).

### Step 3: Loading and state

Queries for pull request, iterations, change set, threads; the content queue; the
persisted view-state store. Wire `unauthorized` errors to the sign-in states from Plan 002.

### Step 4: UI

Layout route with header and tab strip; file tree panel; `CodeView` with header
slots and thread annotations; toolbar; keyboard shortcuts; all states listed under
"Product behavior".

### Step 5: Browser tests and a manual pass

Fixtures: (a) a small pull request with one added, one modified, one deleted, one
renamed-and-edited, one binary, and one lockfile, two iterations, and threads of
each kind (line, multi-line, left-side, file-level, resolved, system,
pull-request-level, deleted); (b) a generated 150-file pull request for the
performance check.

With `az login` done, run `bun run start -- <a real pull request URL of 50+ files>`
and compare file list, renames, and three comment positions against the Azure
DevOps web UI. Report it as NOT RUN if `az` is missing or not logged in.

## Test plan

Unit:
- `change-set`: flag-set `changeType` mapping; folders skipped; rename keeps both paths; paging concatenation.
- `file-content`: UTF-8, UTF-8 with BOM, UTF-16 LE/BE, binary detection, size and long-line limits, empty file.
- `thread-anchors`: right-side, left-side only, multi-line (anchors at end line), file-level, pull-request-level, system, deleted.
- `diff-items`: added (old `null`), deleted (new `null`), renamed with and without edits, placeholder → loaded bumps `version`, threads on the same line grouped oldest first, off-diff thread falls back to file-level.
- `viewed-store`: viewed only while `objectId` matches; survives reload; isolated per pull request.
- `generated-files`: each pattern, and a near-miss for each (for example `unlock.ts`).
- Client functions: fixture → domain types; changes paging stops on `nextSkip` 0/absent.

Browser:
- Small fixture: tree lists six files with correct markers; diff shows them in tree order; renamed file shows old → new path; binary and lockfile behave as specified.
- Clicking a tree file scrolls it into view; scrolling updates the tree highlight.
- Split/unified and wrap persist across reload.
- Viewed: check a file → counter updates, file collapses, state survives reload; load the second-iteration fixture where that file's `objectId` changed → it is un-viewed.
- "Since update 1" reloads with `$compareTo=1` (assert the mocked request) and the URL carries the selection.
- Threads: line thread under the right line and side; resolved thread collapsed; system and pull-request-level threads absent; Markdown `<script>` in a comment is rendered as text.
- Keyboard: `j`, `k`, `v`, `s` work; typing `j` in the filter box does not navigate.
- 150-file fixture: first file content visible within 2 s of navigation on the mocked network; never more than 6 Azure DevOps content requests in flight; scrolling to the last file renders it.
- A failed blob request shows Retry for that file only, and Retry recovers.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] `/{org}/{project}/_git/{repo}/pullrequest/{id}/files` shows the tree and the full diff for a mocked pull request, in both URL forms
- [ ] Existing file comments appear under the correct line and side; nothing can be written yet
- [ ] Viewed state, diff style, wrap, panel width persist; iteration selection is in the URL
- [ ] A 150-file pull request stays responsive and respects the 6-request concurrency limit
- [ ] No `dangerouslySetInnerHTML` in `apps/web/src` (`grep -rn dangerouslySetInnerHTML apps/web/src` → none)
- [ ] Live check answers recorded in Maintenance notes, or reported NOT RUN
- [ ] `.factory/plans/README.md` row for 005 updated

## STOP conditions

Pause and report when:

- The live check shows file content cannot be fetched as raw bytes from the
  browser for ordinary text files by either endpoint.
- `CodeView` cannot keep a stable item order while items are replaced
  progressively, and the one-line placeholder alternative also fails.
- Thread positions from the service cannot be mapped to lines of the fetched file
  contents in a way that matches the Azure DevOps web UI on real data.

Renamed props, different defaults, or missing optional fields are routine: adapt.

## Maintenance notes

- Live check answers (fill in during execution): `originalObjectId` presence; raw
  bytes request shape; observed `changeType` values; thread tracking parameters;
  iteration context of UI-created threads; offset convention of UI-created threads.
- Plan 006 adds comment creation on top of `thread-anchors.ts` and the annotation
  component; keep both free of read-only assumptions.
- Plan 007 reuses the pipeline for single-commit diffs through `ChangeSet`; keep it
  independent of pull request iterations.
- Line counts (`+n −m`) are computed client-side from loaded diffs; Azure DevOps
  provides none. Totals are therefore partial until all files load; label them so.
- Reviewer focus: the content queue's cancellation when navigating away; that
  thread Markdown cannot inject markup; that viewed state keys include the repository id.
- Deferred: cross-session blob cache, syntax theme picker, file grouping by kind
  (docs / code / tests / dependencies) as pulls.review does, image diffs.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (web 67, package 120, CLI 218), `build`,
`e2e` (33, including the 10 in `e2e/files.spec.ts`), `pack:check` all exit 0;
`grep -rn dangerouslySetInnerHTML apps/web/src` finds nothing. Published `apps/cli/dist`:
4.8 MB on disk (87 web assets); the npm tarball is 0.93 MB (5.0 MB unpacked, 94 files).

**Live check: NOT RUN** (no real Azure DevOps call was made by the executor). The answers
below are to be filled from:
`AZDO_PAT=<token> AZDO_ONLY=diff AZDO_PR_URL=<pull request URL> bun run --filter @azdiffs/azure-devops live-check`
(without `AZDO_PAT` it uses `az login`; without `AZDO_ONLY=diff` it also reruns Q1–Q5). It
prints sections D0–D6 and an "Answers" block: D1 `originalObjectId`/`objectId` presence
counts for `$compareTo=0` and `=1`; D2 status, content type and byte count of seven blob/item
request variants plus the old side read by path at the merge base, and the blob CORS preflight;
D3 the `changeType` strings seen; D4 per file thread `L start..end R start..end` (line:offset)
with no parameters, with `$iteration=N`, and with `$baseIteration=0` added; D5 each file
thread's `firstComparingIteration`/`secondComparingIteration`; D6 start/end offsets next to the
lengths of the commented lines. It prints no file contents, paths or names, and never the token.
Dry-run against a fake `fetch` (PAT mode): exit 0, the PAT appears nowhere in the output, and the
only host that received a credential was dev.azure.com.
**Manual comparison with a real 50+ file pull request: NOT RUN.**

- **Live check answers (coordinator, 2026-11-27, skox00/teste PR 32 via PAT; 1 iteration, 4 files: 3 add, 1 edit, 1 UI-created line thread):**
  - D1: with `$compareTo=0`, `item.originalObjectId` was present on the edited file (1/1) and absent on adds; `objectId` on all 4. `$compareTo=1` not testable (one iteration).
  - D2: every blob and item variant returned 200 `application/octet-stream` with identical byte counts (`$format=text` also returns octet-stream). Blob CORS preflight 200, `allow-origin *`. Reading the old side of an added file by path at the common commit returned 200 with 0 bytes, not 404, so never infer "file absent" from that call; use the change type.
  - D3: `changeType` values seen: `add`, `edit`. No renames.
  - D4: thread positions were identical with no parameters, with `$iteration=1`, and with `$baseIteration=0` (single iteration, so tracking across iterations is still untested).
  - D5: a thread created in the web UI on the default view has `firstComparingIteration == secondComparingIteration == 1` → confirms `{ N, N }` for the all-changes view.
  - D6: a whole-line comment created in the web UI is stored as start `{ line 9, offset 1 }`, end `{ line 9, offset 1 }` (line length 26). **End offset is 1, not line length + 1.** Range and left-side UI conventions were not observed (only one UI line thread existed).
- Previous note (kept for reference): until the answers above, the code followed the documented
  behavior: an old side without `originalObjectId` is read with
  `items?path=…&versionDescriptor.version={base commit}&versionDescriptor.versionType=commit&$format=octetStream&download=false`
  (base = the iteration's `commonRefCommit` for all changes, the earlier update's
  `sourceRefCommit` for "since update k"); blobs with `blobs/{id}?$format=octetstream` and
  `Accept: application/octet-stream`; threads with `$iteration=N` (plus `$baseIteration=k` for
  "since update k").

**Adaptations**

- Published size: the diff engine imports every Shiki grammar and theme, a second highlighter
  (`@pierre/highlights`) and the WebAssembly regex engine. A Vite plugin in
  `apps/web/vite.config.ts` (`shippedHighlighting`) points `shiki/langs` at
  `src/lib/diffs/grammars.ts` (about 50 common languages, each a lazy chunk; the worker gets an
  empty map because languages arrive pre-resolved) and stubs the theme catalogs,
  `@pierre/highlights` and `shiki/wasm`, all only for imports from `@pierre/diffs`.
  `pierre-dark`/`pierre-light` are registered with `registerCustomTheme` in
  `lib/diffs/worker-pool.tsx`. Files in other languages render as plain text
  (`highlightLanguage` in `lib/diffs/languages.ts`). New direct dependencies for this:
  `@shikijs/langs`, `@pierre/theme`. The e2e build went from ~17 MB to 4.2 MB.
- Third-party notices: `apps/cli/THIRD_PARTY_NOTICES.md` (in the tarball via `files`) lists the
  110 packages bundled into `dist/` with their license and NOTICE files (Apache-2.0 for
  `@pierre/diffs`, `trees`, `theme`, `theming`, `patches`; BSD-3-Clause for `diff`; ISC for
  `@ungap/structured-clone`; MIT for the rest). It was generated from the web build's module
  graph; regenerate it when dependencies change. `pack:check` verifies it is packed and names
  the `@pierre` packages.
- The worker pool provider moved from the fixture page to the pull request layout
  (`PullRequestLayout`), so it lives as long as a pull request is open. `/dev/diff` keeps its own.
- `@tanstack/react-hotkeys` is 0.27 (0.x), so shortcuts are one small module
  (`features/pr-files/keyboard.ts`): plain keys only, ignored in inputs (checked on
  `composedPath()[0]`, so shadow-DOM inputs count). Cmd/Ctrl+F is bound on the window and calls
  `CodeView.openSearch()`; the engine's own binding is off (`searchOptions.disableShortcuts`).
- Markdown: `react-markdown` + `remark-gfm`. Raw HTML is turned into literal text (a tiny remark
  plugin), so `<script>` shows as text; links keep only http(s)/mailto/# and open with
  `target=_blank rel="noreferrer noopener"`; every image becomes a link (the page's CSP allows no
  remote images, and Azure DevOps images need authentication).
- The file tree uses `@pierre/trees`' default sort (directories first, natural case-insensitive
  names); `compareTreePaths` in `change-set.ts` reproduces it so the diff order matches. Viewed
  rows are dimmed and get a check mark through a `<style>` placed in the tree's open shadow root.
  The tree follows the diff by selecting the current file (programmatic selections are ignored
  in `onSelectionChange`).
- CodeView's root is the scroll container and needs `overflow: auto` (class `overflow-auto`);
  without it the whole page scrolls and `onScroll` never fires. A file jumped to (tree, `j`/`k`,
  `n`/`p`, "viewed → next") stays current while its header is on screen, so the last files,
  which cannot reach the top, stay selected.
- CodeView's default file header already shows `-n +m` and a change icon; azdiffs adds a text
  marker (A/M/D/R with a label) in `renderHeaderPrefix`, a "Generated file" chip in
  `renderHeaderFilenameSuffix`, and thread count, copy path, Viewed checkbox and collapse in
  `renderHeaderMetadata`.
- Placeholders: an item built from two empty `FileContents` renders its header in place, and a
  `lineNumber: 0` annotation on it renders (used for the loading, binary, large and failed notes).
  Order stays stable while items are replaced; each change bumps the item's `version`.
- **How CodeView treats annotations in collapsed context**: an annotation is rendered only on a
  line that is rendered (inside a hunk, or in a gap no larger than `collapsedContextThreshold`,
  set to 1). `isLineRendered` in `diff-items.ts` decides this from the hunks; threads on other
  lines are listed in the file-level annotation as "Comment on line n, outside the lines shown"
  (verified in e2e by slot names `annotation-{side}-{line}`). A thread stays in that list even
  if the reviewer expands the context around its line (no duplicate rendering).
- Diff computation runs in 8 ms slices between tasks (`use-diff-items.ts`). On the 150-file
  fixture a 5 ms heartbeat saw one main-thread gap of ~55 ms (initial page render) and none
  during diff computation (`PerformanceObserver('longtask')` reports nothing in headless
  Chromium, hence the heartbeat). `@pierre/patches` and a dedicated parse worker were not needed.
- Threads refetch every 60 s while visible and on every return to the tab
  (`refetchOnWindowFocus: 'always'`). A sign-in problem from threads or file contents appears as
  an inline sign-in panel over the diff; Try again retries the failed files and threads without
  unmounting the diff (scroll position kept; covered by e2e with a dedicated server).
- "Total" line counts are labelled partial ("n of m files counted") until every file settled.

**Contracts for Plan 006**

- `features/pr-files/thread-anchors.ts`: `anchorThread(thread) → ThreadAnchor` =
  `{ kind: 'line', path, side: 'additions' | 'deletions', lineNumber /* end line */, startLineNumber }`
  | `{ kind: 'file', path }` | `{ kind: 'pull-request' }` | `{ kind: 'system' }` | `{ kind: 'deleted' }`;
  `DiffSide`; `isResolved(status)`, `visibleComments(thread)`, `compareThreads`, `threadTime`,
  `THREAD_STATUS_LABELS`. Right side = `additions` = `rightFile*`, left = `deletions` = `leftFile*`.
  Paths: `toDisplayPath('/a.ts') → 'a.ts'` and `toRepositoryPath('a.ts') → '/a.ts'` in `change-set.ts`.
- Annotations: `DiffAnnotation` in `diff-items.ts` is a union on `kind` (`'threads'` | `'file'`);
  `AnnotationView` (`components/annotations.tsx`) returns null for kinds it does not know, so a
  `{ kind: 'composer', … }` annotation can be added. Items are built in `use-diff-items.ts`
  (`buildDiffItem` + a per-path signature that bumps `version`); add the composer there (extend
  the signature so its changes bump `version`). `ThreadCard` renders one thread (read-only now).
- Comparison: `FilesWorkspace` (`components/files-view.tsx`) derives
  `comparison: Comparison = { iteration: Iteration /* latest, N */, since: Iteration | null }`
  (`queries.ts`), from `?since=k` (route search, `files-search.ts`). `ChangedFile.changeTrackingId`
  comes from the displayed iteration's changes. Expected `iterationContext`:
  `{ firstComparingIteration: since?.id ?? N, secondComparingIteration: N }`, pending D5.
  Invalidate `filesKeys.threads(scope, N, since?.id ?? 0)` after a write.
- CodeView handle: `handle` (`useRef<CodeViewHandle<DiffAnnotation, undefined>>`) and the scroll
  element `scroller` live in `FilesWorkspace`; `scrollToFile(path)` and `goToThread(±1)` use them.
  Keyboard shortcuts are registered there through `useShortcuts`; `c` is free.
- Queries: `useIterations`, `useChangeSet`, `useThreads` (scope `{ organization, project,
  repositoryId, pullRequestId }`); contents through `useFileContents` (queue of 6, bytes cached
  by `filesKeys.content(scope, 'blob:{id}' | 'item:{commit}:{path}')`, `staleTime: Infinity`).
- e2e: `mockAzureDevOps` serves the Files fixtures (`e2e/fixtures/pull-request-files.ts`,
  repository id `…0c1`, pull requests 1234 and 1500) with `scenario.files.iterations`,
  `scenario.failBlobsOnce`, `scenario.contentDelayMs` and `mock.content.{inFlight,maxInFlight,total}`.
