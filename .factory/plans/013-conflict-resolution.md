# Plan 013: Resolve a pull request's merge conflicts in azdiffs, without touching the source branch

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm plans 005–009 are in place:
> `apps/web/src/features/pr-merge/merge-actions.ts` (the `mergeStatus === 'conflicts'` branch
> says "Resolve the conflicts … in the source branch"), `pr-merge/strategies.ts`
> (`allowedMergeStrategies`), `pr-merge/components/merge-controls.tsx` (completion polling),
> `pr-review/suggestions.ts` (`readTextFile`, `writeTextFile`, `toBase64`),
> `packages/azure-devops/src/content.ts` (`getBlobBytes`), the `g o / g f / g c` tab shortcuts in
> `features/pull-request/pull-request-layout.tsx`, and `packages/azure-devops/scripts/live-check.ts`.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: HIGH (a resolution decides what lands in the target branch, often a shared
  deployment branch, when the pull request completes)
- **Depends on**: 005 (diff rendering), 007 (Overview, Merge section), 008 (completion dialog,
  merge types, polling), 009 (text file helpers, write error handling)
- **Category**: direction
- **Planned at**: 2026-11-28 (no commits on `main`)

## Why this matters

Teams that deploy from a shared branch (the owner's case: feature branches merge into `dev`,
which is also an environment) often hit conflicts that belong to that branch only. Resolving
them in the feature branch would pull `dev`'s state into the feature, which then leaks into
`main` later. The Microsoft DevLabs "Pull Request Merge Conflict" extension
(`ms-devlabs.conflicts-tab`) solves this by resolving conflicts *on the pull request*: the
resolution goes into the merge into the target, and the feature branch stays as it was. Today
azdiffs shows "Conflicts with {target}" and offers only Abandon. This plan makes the pull request
completable from azdiffs, the same way the extension does it.

## Decisions already made

| Decision | Choice | By |
|---|---|---|
| Where a resolution goes | Into the pull request's merge (the target branch on completion), never pushed to the source branch | Owner, 2026-11-28 (describes the extension's behavior they rely on) |
| Mechanism | Azure DevOps' Pull Request Conflicts REST API, as the extension does; no client-side merge commit and no push | Planning (a push would have to go to the source or the target branch, both wrong here) |
| First version's conflict types | Content conflicts (`editEdit`, `addAdd`) with full editing; pick-one conflicts (`deleteEdit`, `editDelete`) with two buttons; every other type listed read-only with "Resolve in Azure DevOps or locally" | Planning |
| Labels | Branch names ("Use scratch/feature", "Use scratch/dev") with one-letter chips, never "ours/theirs" or "source/target" alone | Planning |
| UX bar | Easy to resolve and as polished as the rest of azdiffs: the principles under Product behavior and the mock `.factory/design/mocks/013-conflicts.html` | Owner, 2026-11-28 (bar); planning (principles, mock) |

## Azure DevOps facts

Established 2026-11-28. The Microsoft Learn REST pages for this API
(`/rest/api/azure/devops/git/pull-request-conflicts/*`) answered 404, so routes and types come from
Microsoft's own typed client, `azure-devops-extension-api@4.250.0`, `Git/GitClient.js` and
`Git/Git.d.ts`, and from live calls against skox00.

**Routes** (route template for all four:
`{project}/_apis/git/repositories/{repositoryId}/pullRequests/{pullRequestId}/conflicts/{conflictId}`,
client api-version `7.2-preview.1`):

| Call | Method | Notes |
|---|---|---|
| List | `GET …/conflicts` | `$skip`, `$top`, `includeObsolete`, `excludeResolved`, `onlyResolved` |
| Get | `GET …/conflicts/{conflictId}` | |
| Update one | `PATCH …/conflicts/{conflictId}` | body: a `GitConflict`; returns the conflict |
| Update many | `PATCH …/conflicts` | body: `GitConflict[]`; returns `GitConflictUpdateResult[]` (`conflictId`, `updateStatus`, `customMessage`, `updatedConflict`) |

Live on skox00 (PAT, PR 32, which has no conflicts): `GET …/conflicts` answered `200
{"count":0,"value":[]}` with `api-version` `7.1`, `7.1-preview.1` and `7.2-preview.1`;
`GET …/conflicts/1` answered 404; the CORS preflight for `PATCH` from
`http://127.0.0.1:4747` with `authorization,content-type` answered `access-control-allow-origin: *`
and allows `PATCH`. azdiffs sends `7.1-preview.1`.

**Scratch pull request with conflicts** (created 2026-11-28, on the owner's request):
https://skox00.visualstudio.com/moockin/_git/teste/pullrequest/33, from `scratch/feature`
(`e7f0a11`) into `scratch/dev` (`11121a5`), both from `scratch/base` (`50d3fec`). `main` was
not touched; the local clone is `~/Documents/Projects/teste`. `mergeStatus` is `conflicts`,
`lastMergeCommit` is absent. Its conflicts list answered `200` with six conflicts, read live:

| id | path | `conflictType` | What the branches did |
|---|---|---|---|
| 1 | `/notes/a.txt` | `rename1to2` | renamed to `notes/feature-notes.txt` and `notes/dev-notes.txt` (Git calls it rename/rename) |
| 2 | `/app.config` | `editEdit` | two conflicting regions (lines 2–3 and 5–6, adjacent edits included) plus one clean edit (line 9) |
| 3 | `/windows.txt` | `editEdit` | CRLF file, the same line changed on both sides |
| 4 | `/legacy.txt` | `editDelete` | edited in feature, deleted in dev |
| 5 | `/old-notes.txt` | `deleteEdit` | deleted in feature, edited in dev |
| 6 | `/CHANGELOG.md` | `addAdd` | added on both sides with different text |

What the live answer shows:
- **L1 answered:** enums are camelCase strings (`"editEdit"`, `"rename1to2"`).
- An unresolved conflict has **no** `resolutionStatus`, `resolutionError`, `resolvedBy` or
  `resolvedDate` keys at all, and `resolution` is `{}`. Parse missing as `unresolved` / `none`.
- Every blob ref has `"size": 0`, so size is meaningless there. The 8 MB limit is checked on the
  fetched bytes (blob `efcd39f…` read back as 188 bytes through `getBlobBytes`'s route).
- The blob fields per type match the typed client exactly (`addAdd` has no `baseBlob`,
  `editDelete` only `sourceBlob`, `deleteEdit` only `targetBlob`). `mergeOrigin` is `{}`.
- The conflict's `mergeSourceCommit` / `mergeTargetCommit` equal the pull request's
  `lastMergeSourceCommit` / `lastMergeTargetCommit`, so the guard below can compare them directly.
- `excludeResolved=true` and `$top` are honored.

**`GitConflict`** (every type): `conflictId`, `conflictPath`, `conflictType`, `mergeBaseCommit`,
`mergeSourceCommit`, `mergeTargetCommit` (commit refs), `mergeOrigin`, `resolutionStatus`
(`unresolved | partiallyResolved | resolved`), `resolutionError` (`none | mergeContentNotFound |
pathInUse | invalidPath | unknownAction | unknownMergeType | otherError`), `resolvedBy`,
`resolvedDate`, `url`. Per type:

| `conflictType` | Blobs | `resolution` |
|---|---|---|
| `editEdit` | `baseBlob`, `sourceBlob`, `targetBlob` | merge content |
| `addAdd` | `sourceBlob`, `targetBlob` | merge content |
| `renameRename` | `baseBlob`, `sourceBlob`, `targetBlob`, `originalPath` | merge content |
| `deleteEdit` | `baseBlob`, `targetBlob` | pick one |
| `editDelete` | `baseBlob`, `sourceBlob` | pick one |
| `renameDelete`, `deleteRename` | base + one side, `sourceNewPath`/`targetNewPath` | pick one |
| `rename1to2` | three blobs, `sourceNewPath`, `targetNewPath` | merge content + `action` (`keepSourcePath | keepTargetPath | keepBothFiles`) |
| `addRename`, `renameAdd`, `rename2to1`, `directoryFile`, `fileDirectory` | various | path conflict: `action` (`keepSourceRenameTarget | keepSourceDeleteTarget | keepTargetRenameSource | keepTargetDeleteSource`), `renamePath` |
| `directoryChild`, `none` | — | — |

Resolutions:
- Merge content: `mergeType` (`undecided | takeSourceContent | takeTargetContent | autoMerged |
  userMerged`), `userMergedBlob` (a blob ref), `userMergedContent` (typed `number[]`, the file's
  bytes).
- Pick one: `action` (`undecided | pickSourceAction | pickTargetAction`).

There is no public REST API to create a blob, so a user's own merge travels as
`userMergedContent`.

**Not confirmed. The live check answers these (L1–L7):**
- L1. Answered above: camelCase strings. Still accept numbers at the boundary, and send names.
- L2. How `userMergedContent` must be encoded: a base64 string (how .NET serializes `byte[]`) or a
  JSON array of numbers (the typed client). Try base64, then the array; record which one works.
- L3. Whether the PATCH body needs `conflictType` (or `$type`) next to `conflictId` and
  `resolution`, and whether it must also send `resolutionStatus: "resolved"`.
- L4. Whether the pull request re-merges on its own after the last conflict is resolved
  (`mergeStatus` goes `queued` → `succeeded`, `lastMergeCommit` changes), or something must ask for a
  new merge. Do not guess an undocumented "re-queue" call; see STOP conditions.
- L5. That the file at the new `lastMergeCommit` equals the resolution byte for byte, and that the
  source branch head did not move.
- L6. Which merge types complete with resolutions: merge (no fast-forward) and squash are
  expected to work. Rebase and semi-linear rebuild the source commits and probably cannot use a
  resolution.
- L7. What a new push to the source (or target) branch does to saved resolutions: do they carry
  over, or turn obsolete (`includeObsolete`)?

The extension's Marketplace page lists these known limits: files over 8 MB can only take one
side whole, only files with detected conflicts can be edited, and directory/file conflicts are not
supported. According to a third-party write-up (Telefonica Tech), the extension posts a comment on
the pull request for each resolution. That is the extension's own doing, not the API's.

## Product behavior

The bar is set by the owner (2026-11-28): resolving must be easy and the UI must be as good as the
rest of azdiffs. The reference is the mock at `.factory/design/mocks/013-conflicts.html` (open it
in a browser; it uses the real scenario from PR 33). The principles below are requirements, not
suggestions. Each one has a test in the test plan.

### UX principles

1. **Speak branches, not Git.** Never show "ours/theirs", "incoming/current", or "source/target"
   alone. Name the branches (`scratch/feature`, `scratch/dev`) and add their role where it helps
   ("this pull request", "target"). Each branch has a one-letter chip: the first letter of its last
   path segment, upper case (`F`, `D`). If both letters match, use `S` and `T`.
2. **The two sides are equals.** Red and green mean removed and added in azdiffs, so they are never
   used for the sides. Two new tokens, `side-source` and `side-target` (a blue and a violet, each
   with a 10% tint for rows and a 28% tint for word highlights), always go with the letter chip,
   so color never carries meaning alone.
3. **Show intent, not just text.** Each side's lines highlight, word by word, what that branch
   changed from the common ancestor. **Show original** (`o`) adds the ancestor's lines, dimmed and
   struck through, so "what did each branch mean to do" is answerable without leaving the page.
4. **Always show the outcome.** Every conflict has a live **Result** pane, titled "what {target}
   gets". Each result line carries the chip of the branch it came from (or a pencil glyph if it
   was edited by hand).
5. **Decide the smallest thing, fast.** Decisions are made per conflict region, not per file, one
   keypress each. After a decision, focus moves to the next undecided region, then to the next
   file. Scrolling follows focus, which never jumps backwards.
6. **Help honestly.** Git flags adjacent edits as conflicts even when each side changed different
   lines (PR 33's `app.config` lines 2–3). When no line was changed by both sides, offer
   **Combine changes** (`c`) as the first, recommended choice: it applies each side's own line
   edits on top of the ancestor. When it cannot apply, say why in words ("Both changed line 5"),
   with no greyed-out mystery.
7. **Mixed cases without typing.** Every changed line on each side has a checkbox (`space` toggles
   the focused line). Ticking lines builds the result in file order. This covers "dev's `api_url`
   but feature's `retries`" without opening an editor.
8. **Editing is the escape hatch, not the path.** **Edit result** (`e`) turns that region's result
   into a mono editor prefilled with the current result. **Edit file** opens the whole merged file,
   with Git-style markers for undecided regions. Marking a file resolved is refused while a marker
   line (`<<<<<<< `, `=======`, `>>>>>>> `) remains, and the refusal names the line.
9. **Nothing is lost.** Choices are saved as a draft in the browser, keyed by pull request,
   conflict id and the two merge commits, and survive reloads. `⌘Z`/`Ctrl+Z` undoes the last
   decision (outside an editor). A resolved file can be reopened with **Change**.
10. **One clear commit point per file.** Decisions are local until **Mark resolved** (`⌘↵`), which
    sends one PATCH for that file. It is disabled until every region is decided, and the reason is
    written next to it ("1 conflict left"). **Review what {target} gets** shows the final file as
    a diff against the {target} version, using the existing diff viewer.
11. **A visible finish line.** The top bar shows a ring with "n / m resolved" (the viewed ring's
    component). The file list is grouped: *To resolve*, *Resolved*, *Resolve in Azure DevOps*.
    When everything is resolved, the page shows the finish state with **Complete** right there.
    Nobody has to go back to the Overview to finish.
12. **Keyboard first, consistent with Files.** `j`/`k` move between files and `n`/`p` between
    conflicts. `1`/`2`/`3` choose "Use {source}", "Use {target}" and "Use both". `c` combines,
    `space` picks a line, `e` edits, `o` shows the original, `⌘↵` marks resolved and `⌘Z` undoes.
    `?` lists all of them (a new section in `shortcut-help.tsx`). Every key is also a visible
    button with its `kbd` hint.

### Where conflicts show

- **Merge section** (Overview) and the top bar's Merge button: while `mergeStatus` is
  `conflicts`, the explanation reads "{n} files conflict with {target}.", with a primary
  **Resolve conflicts** button that opens the Conflicts tab. Abandon stays secondary.
  `merge-actions.ts` remains the single owner of this table. Add a `resolve-conflicts` action, and
  update `merge.test.ts` and the state table in the README.
- **Conflicts tab**: in review mode the sidebar's segmented control becomes
  `Files n | Commits n | Conflicts n` (n = unresolved, or a check when none are left). It is shown
  only while the pull request is active and has non-obsolete conflicts. The route is
  `…/pullrequest/{id}/conflicts` in both route families, with shortcut `g x`.
- **Files tab**: a conflicted file's card header gets a "Conflict" pill (word plus icon) that links
  to that file in the Conflicts tab. Only colors may change inside the tree and the diff (DESIGN.md
  rule 5), so the tree shows it through the existing decoration lane.
- **Banner**, at the top of the Conflicts tab and always visible (an info note, not a warning):
  "Your resolutions go into the merge into **{target}** when this pull request completes.
  **{source}** isn't changed, so the same conflict can come back if it merges anywhere else."

### The Conflicts tab, by conflict type

- **Both changed (`editEdit`)**, UTF-8 text up to 8 MB, as in the mock. It is one file card (the
  existing 44px header: name, type pill, "Conflict k of n · r resolved", **Take whole file ▾**,
  **Edit file**, **Mark resolved**). The card contains, in file order:
  - clean stretches, collapsed to "⋯ n lines unchanged", or "✓ Line 9 merged cleanly from dev:
    …" when one side changed it alone (so nothing changes silently);
  - each conflict region: a header ("Lines 5–6 · Both branches changed `api_url`", naming the
    first key or identifier when one can be read, or "Both branches changed these lines"
    otherwise), two columns ({source} left, {target} right) with per-line checkboxes, the choice
    row (Combine changes when possible, Use {source} `1`, Use {target} `2`, Use both `3`, Picked
    lines · n, Edit result `e`), and the Result pane;
  - a decided region collapses to its header ("✓ Lines 2–3 · Combined both changes", **Change**)
    plus its result lines;
  - the focused region has the 2px `accent` focus ring (a full ring, never a one-sided stripe).
- **Use both** puts {source} first. Its menu (`▾`) offers "{target} first".
- **Take whole file ▾**: "Use {source}'s file" and "Use {target}'s file" send `takeSourceContent` /
  `takeTargetContent` with no bytes. The menu says what that means: "Drops dev's other changes to
  this file, including ones that merged cleanly". Choosing a side in every region is **not** the
  same thing (clean merges stay), so that always sends `userMerged`.
- **Added on both (`addAdd`)**: there is no ancestor. The regions come from a two-way line diff,
  highlights show the differences between the two versions, and Combine is never offered. The
  rest is the same.
- **Deleted on one side (`editDelete`, `deleteEdit`)**: two choice cards (a radio group), worded by
  consequence: "Keep the file · {side}'s version" with one line on what {target} ends up with, and
  "Delete the file · as {side} did" with what is lost. An expandable preview shows the surviving
  version. Mark resolved sends `pickSourceAction` / `pickTargetAction`.
- **Not text, or larger than 8 MB**: the same two-card pattern ("Use {source}'s file" / "Use
  {target}'s file", with sizes and the reason editing is unavailable).
- **Any other type**: listed under *Resolve in Azure DevOps*. The card explains it in words
  ("Renamed differently on each side: feature-notes.txt and dev-notes.txt") and links to the pull
  request in Azure DevOps. Nothing can be written from azdiffs.
- **Resolved by someone**: the card shows who resolved it, when, and how ("Kept feature's
  version", "Edited"), the result, and **Change**. On reload, a resolution saved by someone else
  replaces your draft for that file, and a one-line note says so.

### States

- **Loading**: a skeleton of the list and one card, using the slow pulse (off with reduced motion).
  Blobs load per file, prefetching the next file.
- **Empty** (no conflicts, for example right after they were all resolved): the finish state.
- **Merging again**: after the last Mark resolved, the finish card shows "Azure DevOps is merging
  again with your resolutions…". The pull request is polled every 2 s for up to 2 minutes (the
  pattern in `merge-controls.tsx`). On `succeeded` the card reads "All n conflicts resolved", with
  **Complete** (primary) and **Review what {target} gets**. On `conflicts` it says "New conflicts
  appeared" and reloads the list. If it is still `queued` after 2 minutes, it says so and offers
  **Refresh**.
- **New commits pushed** (the guard below): a notice above the list, "New commits were pushed to
  {branch}. Conflicts were recalculated." Drafts are re-applied wherever the region's three
  versions are byte-identical. Otherwise: "Your choices for {file} no longer fit and were kept
  aside", with **Show them** (read-only).
- **Errors**: inline in the card, next to Mark resolved, in words, with the user's choices kept.
- **Narrow windows** (under 900px): the two columns stack ({source} above {target}) and the Result
  pane stays last. Choice buttons wrap and keep their `kbd` hints.

### Completing after a resolution

- When the pull request has any resolved, non-obsolete conflict, the completion dialog offers only
  the merge types that L6 proved, intersected with `allowedMergeStrategies`. Until L6 runs, that
  means merge (no fast-forward) and squash. The dialog explains the restriction in one line ("Rebase
  can't keep conflict resolutions"). If nothing is left, it says why and offers no Complete.

### Guards (every write)

- Before each PATCH, re-read the pull request. If its `lastMergeSourceCommit` or
  `lastMergeTargetCommit` differs from the conflict's `mergeSourceCommit` / `mergeTargetCommit`,
  stop with the "New commits pushed" state above. Nothing is written.
- If the conflict was resolved by someone else since it was loaded, ask before replacing their
  resolution (a dialog that names who and when).
- One PATCH per Mark resolved, never retried, with no optimistic success. If a failure happens
  after the request left, say the resolution may have been saved and reload the list. A double
  click sends one request.
- An `updateStatus` other than `succeeded`, or a `resolutionError` other than `none`, shows the
  service's `customMessage` (as plain text) and keeps the user's choices.
- 403 maps to the existing permission message (with the PAT hint when the method is PAT: the
  token needs Code (Read & write)). Draft, completed and abandoned pull requests offer no writes.

### Accessibility

- Each region is a `group` labelled by its header. Its choices form a WAI-ARIA radio group
  ("Combine changes", "Use scratch/feature", and so on), with "Picked lines" selected
  automatically when checkboxes are used. Line checkboxes are labelled with the branch and the
  line text.
- Progress changes ("Conflict resolved. 2 of 5 files left.") are announced through an
  `aria-live="polite"` region. Auto-advance moves focus to the next region's header, never into an
  editor.
- Origin chips have accessible names ("from scratch/dev"). Word highlights also exist as text for
  screen readers ("changed: dev-").
- All pairs meet 4.5:1, including the new side tokens in both themes, checked and recorded in
  `DESIGN.md`.

## Implementation rules

- Package (`packages/azure-devops/src/conflicts.ts`, exported from `index.ts`):
  `listConflicts(client, { project, repositoryId, pullRequestId })` (pages with `$top`/`$skip`,
  default `includeObsolete=false`), `resolveConflict(client, { …, conflictId, conflictType,
  resolution })`. Parse with valibot at the boundary into a discriminated union `Conflict` by
  `kind` (`content | pickOne | unsupported`) that keeps the raw type name. Accept string or numeric
  enums (L1). Build bodies in one function (`resolveConflictBody`), copying keys one by one like
  `buildCompletionOptions`. Content encoding is one constant chosen by L2.
- Three-way merge (`apps/web/src/features/pr-conflicts/merge3.ts`, pure): `(base, source,
  target lines) → regions` (clean regions, recording which side changed them, and conflict regions
  with base/source/target lines). Plus: `canCombine(region)` and `combine(region)` (line-level:
  each side's own edits when no base line was changed by both; otherwise the reason, naming the
  line), `wordChanges(baseLine, sideLine)` for highlights, `regionLabel(region)` (the first
  `key=`/`key:`/identifier when one can be read), `renderResult(regions, choices)` (choices:
  `combine | source | target | both-source-first | both-target-first | lines(set) | edited(text)`;
  each output line keeps its origin), and `hasMarkers(text)`. Build it on the `diff` package already in
  `apps/web` (line diffs of base→source and base→target), or add `node-diff3` if it is MIT-licensed,
  dependency-free and under 20 kB. Table tests: identical changes on both sides (clean), adjacent
  non-overlapping edits, overlapping edits, add/add without base, empty files, CRLF, no final
  newline.
- Blobs come through `getBlobBytes` (content addresses, cache forever in TanStack Query).
- Feature folder `apps/web/src/features/pr-conflicts/` (queries, merge3, the tab, the file list,
  the hunk view, the editor). The route files mirror the commits tab for both route families.
- Choices live in one reducer per file (`pr-conflicts/choices.ts`, pure: decide, pick line, edit,
  undo stack, next-undecided). It is persisted by a small draft store, like `pr-review/drafts.ts`,
  keyed by `{pullRequestId}:{conflictId}:{mergeSourceCommit}:{mergeTargetCommit}`, and cleared
  after a successful Mark resolved. The UI only renders reducer state and dispatches keys.
- Keyboard handling reuses `useShortcuts` / `isTypingTarget` from `pr-files/keyboard.ts`. The
  shortcut list gets a Conflicts section.
- New tokens `--azd-side-source`, `--azd-side-target` (plus tint variants) in `app.css` for both
  themes, mapped to Tailwind colors and documented in `DESIGN.md`, with the measured contrast.
  Starting values from the mock (dark): `#6cb6ff`, `#d2a8ff`. Pick light values that pass 4.5:1
  on `surface`.
- Never render file content as HTML. The editor is a `<textarea>` (monospace, no wrapping toggle
  needed); the hunk view reuses the diff colors from `.factory/design/DESIGN.md`, and marks
  {source} and {target} rows with text or icons, not color alone.
- No change to how diffs, threads or suggestions work.

## Scope

**In scope**: `.factory/design/mocks/013-conflicts.html` (the reference; keep it in step if the
design changes during the build); `apps/web/src/styles/app.css` (side tokens);
`pr-files/components/shortcut-help.tsx` and `file-header.tsx` (Conflicts section, Conflict pill);
`packages/azure-devops/src/conflicts.ts` + tests + exports;
`packages/azure-devops/scripts/live-check.ts` (two new modes, below);
`apps/web/src/features/pr-conflicts/**`; the route files for the new tab;
`features/pull-request/pull-request-layout.tsx` (tab, count, `g x`); `pr-merge/merge-actions.ts`,
`merge.test.ts`, `components/merge-controls.tsx`, `components/completion-dialog.tsx` (resolve
action, merge-type restriction); `pr-files/keyboard.ts` (`SHORTCUTS` entry); e2e mocks and a
`conflicts.spec.ts`; `.factory/design/DESIGN.md` (component notes); README (feature text, the
completion state table); the index row and dependency note.

**Out of scope**: path conflicts (renames, directory/file) beyond the read-only row; pushing a
resolution to the source branch ("resolve in the feature branch"); local `git` integration; the
per-resolution comment the extension posts; resolving conflicts from the terminal picker; undoing a
resolution unless L3 makes it trivial.

## Commands

| Purpose | Command (repo root) | Expected |
|---|---|---|
| Typecheck / Lint / Unit / Build | `bun run typecheck` · `bun run lint` · `bun run test` · `bun run build` | exit 0 |
| Browser tests | `bun run e2e` | all pass (run twice at the end) |
| Package check | `bun run pack:check` | passes |
| Live read check (safe) | `AZDO_ONLY=conflicts AZDO_PAT=… AZDO_PR_URL=<pull request with conflicts> bun run --filter @azdiffs/azure-devops live-check` | lists conflicts: type (raw wire value, answers L1), path, the three commits, blob ids and sizes; reads each blob and prints its size and whether it is UTF-8. Never prints file contents or the token |
| Live resolve check (NOT to be run by the executor) | `AZDO_ONLY=resolve AZDO_ALLOW_WRITES=1 AZDO_ALLOW_RESOLVE=1 AZDO_PAT=… AZDO_PR_URL=<scratch pull request> bun run --filter @azdiffs/azure-devops live-check` | see below; refuses (exit 2, nothing sent) without both flags |

Resolve mode steps. Each prints its HTTP status and the response shape.
- R0: refuses for an inactive or draft pull request, or unless both the source and the target
  branch start with `scratch/`. The scratch repository is the owner's `teste`, whose name has
  neither `scratch` nor `sandbox`, so the branch prefix is the guard.
- R1: list the conflicts. Refuse unless there is at least one `editEdit`.
- R2: resolve it with `userMerged` content: base64 first, then the number array if base64 is
  refused (L2). Try first without `conflictType` in the body, then with it (L3).
- R3: read the conflict back.
- R4: poll the pull request for up to 2 minutes and print `mergeStatus` and `lastMergeCommit`
  each time (L4).
- R5: read the file at `lastMergeCommit` and compare it to the resolution byte for byte. Read the
  source branch head and compare it to the head before R2 (L5).
- R6 (optional, `AZDO_ALLOW_PUSH=1`): push one commit to the source branch that touches another
  file, then list again with `includeObsolete=true` (L7).

L6 is answered by the owner completing the scratch pull request with each merge type, through
the existing `AZDO_ONLY=complete` mode or by hand.

The scratch pull request is skox00 `moockin/teste` PR 33 (above). Resolving it changes only that
pull request. To start over, abandon it, reset `scratch/dev` and `scratch/feature` to the commits
above with a force push, and open a new pull request.

## Test plan

- Unit (package): request shapes for list (paging, query params), and a single PATCH. Body
  building per resolution kind. Parsing of string and numeric enums, every conflict type (unknown
  types become `unsupported`), `GitConflictUpdateResult` with a failed status. No retry. 403 and
  404 mapping.
- Unit (web): `merge3` table above. `renderResult` with every choice combination. `hasMarkers`.
  `merge-actions` row for conflicts → `resolve-conflicts`. The merge-type restriction (resolved
  conflicts × policy, empty intersection).
- UX (browser, mocked): the PR 33 scenario as the fixture (six conflicts, real file texts from
  `~/Documents/Projects/teste` branches `scratch/*`). For `app.config` lines 2–3, Combine is
  offered first and gives `name=teste-app` + `log_level=debug`; for lines 5–6 it is not offered and
  the reason names line 5. Ticking dev's `api_url` and feature's `retries` builds that result with
  the right chips. Each of `1 2 3 c space e o n p j k ⌘↵ ⌘Z` does what the legend says, and
  focus auto-advances to the next undecided region, then the next file. A reload keeps the draft.
  Undo restores the previous choice. Mark resolved is disabled with its reason until all regions
  are decided. Take whole file sends `takeSourceContent`, while choosing one side in every region
  sends `userMerged`. The grouped list and the ring update after each save. The finish state
  offers Complete. Under 900px the columns stack. No text in the UI says ours/theirs/incoming/current.
- Browser (mocked Azure DevOps, assert request bodies): the Overview shows Resolve conflicts and
  `g x` opens the tab. The banner names both branches. Take {target} on a whole file sends
  `takeTargetContent` and no bytes. Per-hunk choices followed by Save send `userMerged` with the
  expected bytes (CRLF file stays CRLF). Leftover markers block Save. A non-UTF-8 file offers only
  whole-file buttons. A pick-one conflict sends `pickSourceAction`/`pickTargetAction`. An
  unsupported type offers no write. A stale merge commit stops before PATCH. A double click sends
  one PATCH. A failed `updateStatus` shows the message and keeps edits. After the last resolution,
  polling reaches `succeeded` and the Overview offers Complete with only the allowed merge types.
  403 shows the permission message.
- Screenshots (dark and light, 1440px and 800px wide): the Merge section with conflicts; the tab
  matching the mock's main state; a region in Edit result; the pick-one cards; Show original; the
  finish state; the completion dialog's restricted merge types. Save them under the session
  scratchpad `shots-013/` and compare them side by side with the mock.
- Design review: run the `impeccable:impeccable-finish-reviewer` agent against `DESIGN.md`, the
  mock and the screenshots, and fix every material finding before marking done.

## Done criteria

- [ ] All six gates exit 0; full e2e passes twice in a row
- [ ] A pull request with content or pick-one conflicts can be resolved from azdiffs, and then completed from azdiffs
- [ ] Nothing is ever pushed to the source or the target branch by this feature
- [ ] Every write is guarded by the merge-commit check, sent once and never retried
- [ ] The banner explains where resolutions go
- [ ] Every UX principle (1–12) holds, as shown by its test, and the screens match the mock in both themes
- [ ] The finish reviewer's material findings are fixed
- [ ] Live read check run on a pull request with conflicts, or reported NOT RUN; live resolve check reported NOT RUN unless the owner approved it and ran it; L1–L7 answers recorded below
- [ ] `.factory/plans/README.md` row for 013 updated

## STOP conditions

- L4 shows that Azure DevOps does not merge again by itself after a resolution, and the only way
  to trigger it is undocumented. Report what the live check saw and do not ship Save.
- L5 shows the resolution does not reach the merge commit, or the source branch moved.
- The conflicts API refuses browser calls (CORS) with the user's credential. The preflight passed
  on 2026-11-28, but an actual PATCH has not been sent yet.
- Neither L2 encoding is accepted.

## Maintenance notes

- Path conflicts (rename/add, rename/rename to one path, directory/file) are the natural follow-up.
  Their resolution is `action` + `renamePath`, so they need no editor.
- The extension is a DevLabs project with no support commitment. The REST API under it belongs to
  Azure DevOps and is still served as preview (`7.2-preview.1` in the typed client). If Microsoft
  publishes it as stable, drop the `-preview` suffix.

### Executor notes (2026-11-28)

**Verification**: `bun run typecheck`, `lint`, `test` (web 261, package 233, CLI 308,
extension 60), `build`, `pack:check` exit 0. Full `bun run e2e` passed twice in a row (123 passed, 11 opt-in
screenshot tests skipped); `e2e/conflicts.spec.ts` has 14 tests (13 run, 1 opt-in screenshot test) and
`e2e/merge.spec.ts` was updated for the new conflicts row. Screenshots (dark and light; 1440
and 800 px): `AZDIFFS_SHOTS=<dir> bunx playwright test e2e/conflicts.spec.ts -g screenshots`.

**Live**: `AZDO_ONLY=conflicts` ran against skox00 PR 33 with a read-only PAT on 2026-11-28:
the six conflicts parse (`rename1to2` unsupported, two `editEdit` and the `addAdd` as
content, `editDelete`/`deleteEdit` as pick-one), every blob reads as UTF-8, and the
conflicts' merge commits equal the pull request's (the save guard holds). The raw list now
also shows `mergeOrigin: { pullRequestId }` and a `url` on every blob and commit.
`AZDO_ONLY=resolve` (L2–L5) is **NOT RUN**: it saves a resolution and needs the owner's
approval and a Code read & write token. L6 (merge types) and L7 (new pushes) are not run.

**Contracts**

- Package (`conflicts.ts`): `listConflicts`, `resolveConflict` (one PATCH, never retried,
  refuses before sending what azdiffs cannot write, throws on a stored `resolutionError`),
  `resolveConflictBody` (the only body builder; `USER_MERGED_ENCODING = 'base64'` until L2),
  `parseConflict`, the `Conflict` union (`content | pickOne | unsupported`), api-version
  `7.1-preview.1`. Enums are read as names or numbers; missing status keys mean unresolved.
- Web, pure: `pr-conflicts/merge3.ts` (`merge3`, `merge2` for files added on both sides,
  `hunksOf`, `sideLines`, `combine`, `pickedLines`, `wordChanges`, `regionTopic`),
  `choices.ts` (reducer with undo, `fileResult`, `nextUndecided`, `changedRegion`,
  `firstMarkerLine`), `drafts.ts` (localStorage, region decisions keyed by a fingerprint of
  the region's three versions), `save.ts` (`runSave`: guard reads, stale / confirm-replace /
  gone / failed outcomes), `wording.ts` (branch letters and short names, type and
  resolution wording), `queries.ts` (`useConflicts`, `useBlobText`, `conflictProgress`).
- Integration: `links.tsx` (`conflicts` and `files-commits` pages), route files for both
  route forms (`?file=/path`), `g x`, `ReviewTabs` in the review sidebar, `TabCounts.conflicts`,
  `merge-actions.ts` `resolve-conflicts`, `strategiesWithResolutions` and the completion
  dialog's note, `FilesSearch.panel`, the file header's Conflict pill, `CONFLICT_SHORTCUTS`.

**Adaptations**

- "Use both" order: a "{other} first" swap button appears once Use both is chosen, instead
  of a menu chevron that wrapped onto its own line at narrow widths.
- "Picked lines · n" joins the radio group as a checked radio while lines are picked (it is
  reached by ticking lines; clicking it changes nothing), so keyboard and screen readers see
  the block as decided.
- Combine and the side choices tick the matching line checkboxes, so the columns always
  agree with the result.
- Undo moves focus back to the block it changed; keys that would change nothing (`c` where
  Combine cannot apply) do nothing and keep focus.
- The top bar's Merge control is hidden on the Conflicts page (it would point to itself);
  the finish card carries Complete instead. In review mode the top bar hides the repository
  name under 1100 px and keeps the title at least 8rem wide, so the title and "n / m
  resolved" both stay readable at 800 px (also benefits the Files view).
- Design review (impeccable finish reviewer, two passes on current captures): fixed the
  label-in-name of the side choices, per-side checkbox colors, a visible strike on original
  lines, the ring (empty at 0, closed when done), two-line sidebar descriptions, and the
  narrow top bar. Not done: a PRODUCT.md (outside this plan); the mock's top-bar branch chips
  and per-file "1 of 2 left" in the sidebar (the banner and the card header carry both).
- The finish card has Complete (or Set auto-complete) and "Back to the Overview"; "Review
  what {target} gets" lives on each file card (a diff of the result against the target's
  version), where the file's result is known.
- Line numbers in block headers are base lines (target lines for files added on both
  sides); result rows are numbered from the block's start.
- Every active pull request page reads its conflicts once (a small extra request) so the
  sidebar, the Merge section and the completion dialog know about them.

**Added after the build (owner, 2026-11-28): Fill safe choices.** `safe.ts` (`safeChoice`,
`safeFills`) decides a block only by rule: edits on different lines → combine; the same
change differing only in whitespace → the target's; one branch changed only whitespace → the
other branch. A line both branches changed differently, pick-one and rename conflicts are
never filled, and nothing is saved by it. Per file (`Fill safe choices (n)`, one undo reverts
the batch) and for all files (`fill-all.ts`: writes the drafts, then reopens the current file;
those fills are undone per block, not as one batch). Filled blocks carry an `auto` mark
(choices and drafts) shown as "Auto-filled · {reason}" until changed. Tests: `safe.test.ts`
(rules, marks, undo, drafts, fill-all) and two browser tests.

**Seen live (2026-11-28, owner's manual test on PR 33)**: Mark resolved failed with "Could not
reach Azure DevOps". Cause: the token could read but not write. Azure DevOps answered the
PATCH with **401 and no CORS headers** (an empty push with the same token: also 401; reads:
200), so the browser saw a network error. Nothing was saved. Fixes: after a failed save the
conflicts are read again (a resolution that landed counts as saved; otherwise "nothing was
saved"); a 401 or unreadable answer on the write is worded as a refusal that names
Code (Read & write) for PATs; the write uses `keepSessionOnUnauthorized`, so a write refusal
never discards a working sign-in. Browser test with a CORS-less 401 added.

**Added (owner, 2026-11-28): renames with one content.** A `rename1to2` whose source and
target blobs are equal (each branch renamed the file, neither changed it) is now the `rename`
kind: three choice cards (keep the source's name, the target's, or both files) with a warning
that references to the old path may need updating. Body: `resolutionStatus: 'resolved'`,
`resolution: { action: keepSourcePath | keepTargetPath | keepBothFiles, mergeType:
takeSourceContent | takeTargetContent }` (the content follows the kept name; it is the same
either way). Renames whose contents differ, and the other rename and file/folder types, stay
with Azure DevOps.

**Confirmed live (2026-11-28, owner resolving skox00 PR 33 in azdiffs)**: all six conflicts
saved with the bodies azdiffs sends (`userMerged` base64 content, `pickSourceAction`, and the
rename's `keepSourcePath` + `takeSourceContent`, each with `resolutionStatus: 'resolved'`).
Azure DevOps stored the edited content as `userMergedBlob`, then merged again by itself:
`mergeStatus` went from `conflicts` to `succeeded` with a new merge commit (5adeb39). That
commit holds exactly the choices (the merged `app.config`, `legacy.txt` kept, `old-notes.txt`
deleted, only `notes/feature-notes.txt`), and `scratch/feature` and `scratch/dev` did not move.
So L2–L5 are answered; L6 (merge types at completion) and L7 (a new push after resolving) are
still not run.

**Known gaps**: L6 and L7 unconfirmed (see Live). Path conflicts other than the read-only row
(renames, file/folder) are left to Azure DevOps. The Conflicts tab shows one file at a time.
The tree's decoration lane does not mark conflicted files (the file header's pill does).
