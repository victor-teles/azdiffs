# Plan 009: Add Markdown helpers to the comment box, and write, show and apply code suggestions

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` (the repository has no commits; everything is
> untracked). Confirm plans 001–008 and the redesign are in place: `apps/web/src/features/pr-review/components/composer.tsx`,
> `thread-card.tsx`, `apps/web/src/components/markdown.tsx`,
> `apps/web/src/features/pr-files/thread-anchors.ts` (`anchorThread`, `toThreadContext`),
> `packages/azure-devops/src/threads.ts`, and `.factory/design/DESIGN.md` exist.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: HIGH (applying a suggestion commits to the pull request's source branch)
- **Depends on**: `.factory/plans/006-review-actions.md` (composer, threads), the redesign recorded in `.factory/design/DESIGN.md`
- **Category**: direction
- **Planned at**: no commits on `main`, 2026-11-27

## Why this matters

Reviewers write Markdown by hand today and cannot propose a concrete code change. GitHub-style
suggestions are the fastest way to turn a review remark into a fix. Azure DevOps supports them
natively, so azdiffs must speak the same format: a suggestion written in azdiffs must show and
apply in the Azure DevOps web UI, and the reverse. The owner chose the full flow: write, show as
a before/after diff, and let the pull request author apply it from azdiffs.

## Decisions already made (owner, 2026-11-27)

- Suggestions: **write + show + apply** (one commit per applied suggestion). Batch "stage and
  commit all" is out of scope.
- Format: Azure DevOps' own Markdown fenced block with info string `suggestion`.

## Azure DevOps facts (Microsoft Learn; quotes from the review and markdown-guidance pages)

- "Use comments to suggest replacement text for one or more lines in a file." Reviewers put the
  change "within a fenced code block"; the markdown guide's example uses the identifier
  `suggestion`:
  ````
  ```suggestion
  replacement line(s)
  ```
  ````
- "If accepted, your suggested content replaces the line or lines that your comment was added
  to." Multi-line selections are allowed. Only on the new (right) side: "You don't see a light
  bulb icon if you add a comment to the original code (left-hand side)". Mapping to the thread's
  `rightFileStart.line..rightFileEnd.line` is inferred from UI behavior, not documented.
- In the web UI the PR author applies with "Apply changes" (staged) then "Commit all changes". No
  REST API to apply a suggestion is documented; a client must create the commit itself.
- No thread property or commentType marks suggestion comments; it is plain Markdown.
- Pushes - Create (scope `vso.code_write`):
  `POST https://dev.azure.com/{org}/{project}/_apis/git/repositories/{repositoryId}/pushes?api-version=7.1`
  ```json
  {
    "refUpdates": [{ "name": "refs/heads/<source branch>", "oldObjectId": "<current head commit>" }],
    "commits": [{
      "comment": "<commit message>",
      "changes": [{ "changeType": "edit", "item": { "path": "/path/file" },
                    "newContent": { "content": "<base64 of the full new file bytes>", "contentType": "base64encoded" } }]
    }]
  }
  ```
  Response 201 `GitPush`. If `oldObjectId` is not the branch's current head, the push is rejected
  (that is the safety check). The docs' examples mix `rawtext`/`rawText` and
  `base64encoded`/`base64Encoded`; confirm the accepted casing on the live page before shipping.
  Prefer base64 so bytes (encoding, BOM, line endings) are preserved exactly.
- Current head of the source branch:
  `GET https://dev.azure.com/{org}/{project}/_apis/git/repositories/{repositoryId}/refs?filter=heads/<branch without refs/>&api-version=7.1`
  → `value[].objectId` (match the exact `name`, since `filter` is a prefix match).
- Markdown supported in PR comments: headings, bold `**`, italic `*`, strikethrough `~~`, inline
  code and fenced code with a language, block quotes `>`, `-`/`*` and `1.` lists, task lists
  `- [ ]`, tables, links `[text](url)` (bare URLs auto-link), emoji `:smile:`. Mentions:
  `@username` for people, `#123` work items, `!123` pull requests (autocomplete is out of scope).

## Product behavior

### Markdown helpers (every composer: new thread, reply, edit, pull-request-level comment)

- A compact toolbar above the textarea, in the Write tab, matching `.factory/design/DESIGN.md`
  (icon buttons with `aria-label` and a tooltip showing the shortcut):
  Heading, Bold, Italic, Strikethrough | Quote, Inline code, Code block, Link | Bulleted list,
  Numbered list, Task list | **Suggest change** (only where suggestions are allowed, see below).
- Shortcuts while the textarea has focus: Cmd/Ctrl+B bold, Cmd/Ctrl+I italic, Cmd/Ctrl+Shift+X
  strikethrough, Cmd/Ctrl+E inline code, Cmd/Ctrl+K link, Cmd/Ctrl+Shift+8 bulleted list,
  Cmd/Ctrl+Shift+7 numbered list, Cmd/Ctrl+Shift+. quote, Cmd/Ctrl+G suggest change.
  Cmd/Ctrl+K inside a composer must make a link and must **not** open the quick switcher
  (`features/inbox/components/quick-switcher.tsx` listens for Cmd/Ctrl+K); Cmd/Ctrl+Enter and
  Esc keep their current meaning.
- Behavior of a helper: wraps the selection (toggling off when already wrapped), or inserts the
  markers and places the cursor between them; line-based helpers apply to every selected line;
  Link turns the selection into `[selection](url)` with `url` selected; pasting a URL over a
  selection makes a link; Enter inside a list continues it (`- `, `1.` → `2.`, `- [ ] `), and
  Enter on an empty item ends the list.
- Edits must keep the browser's native undo/redo (use `document.execCommand('insertText')` or an
  equivalent that keeps the undo stack; fall back to `setRangeText` only if unavailable). Drafts
  keep being saved as today.

### Writing a suggestion

- Allowed when the composer is for a new thread anchored to **right-side** lines (single line or
  range), or a reply in such a thread. Not offered for left-side lines, file-level, or
  pull-request-level comments, nor on commit diffs (read-only).
- "Suggest change" inserts at the cursor:
  ````
  ```suggestion
  <the current text of the anchored lines, exactly, with original indentation>
  ```
  ````
  with the inner text selected for editing. The lines come from the new-side file contents the
  diff already holds for that file and comparison.

### Showing a suggestion (thread cards, composer preview, Overview discussion where relevant)

- A ```` ```suggestion ```` block renders as a "Suggested change" box: a small unified diff of the
  thread's anchored lines (removed) against the suggestion (added), syntax-styled with the diff
  colors from the design system, plus a "Copy" button for the suggested text.
- When the anchored lines cannot be known (thread not on right-side lines, file not loaded, or the
  thread is outdated), show the suggested text only, labelled "Suggested change", without a diff.
- An empty suggestion block means "delete these lines" and shows only removals.
- Multiple suggestion blocks in one comment render each, but such a comment cannot be applied from
  azdiffs (show "Apply in Azure DevOps" link instead).

### Applying a suggestion

- **Apply suggestion** appears on a suggestion only when all hold: the viewer is the pull request
  author; the pull request is active; the comment has exactly one suggestion block; the thread is
  anchored to right-side lines; the Files view shows all changes at the latest iteration.
  Otherwise the button is absent or disabled with the reason as visible text (for example "Newer
  changes were pushed — refresh to apply").
- Clicking opens a small confirmation (focus-trapped dialog, existing dialog styles) that shows the
  file, the line range, the source branch, an editable commit message (default
  `Apply suggestion from <reviewer display name>` plus a body line `Pull request #<id>, thread <threadId>`),
  and a "Resolve thread" checkbox (checked by default). Confirm label: "Commit suggestion".
- Apply flow (single submit, never retried, no optimistic success):
  1. Read the source branch head commit (refs API).
  2. If the head is not the latest iteration's `sourceRefCommit`, stop: "New commits were pushed
     to <branch>. Refresh to see them, then apply." Nothing is written.
  3. Read the file bytes at that head commit (existing content functions). If the anchored lines
     there do not equal the lines the suggestion was written against (the rendered "removed"
     lines), stop: "The lines changed since this suggestion was made." Nothing is written.
  4. Build the new file: replace lines start..end with the suggestion lines; keep the file's line
     ending style (CRLF/LF, detected from the file), its BOM, and whether it ends with a newline.
     Only UTF-8 (with or without BOM) text files are supported; otherwise stop with a clear
     message.
  5. Push one commit with `oldObjectId` = that head (base64 content).
  6. If "Resolve thread" is checked, set the thread status to `fixed` (existing mutation).
  7. Refresh pull request, iterations and threads. Show "Suggestion committed to <branch>" with
     the short commit id linking to the commit in Azure DevOps.
- A push rejected because the branch moved maps to the step-2 message; 403 maps to the existing
  permission message (with the PAT hint when the method is PAT).

## Implementation rules

- One owner for suggestion parsing (`apps/web/src/features/pr-review/suggestions.ts`, pure):
  extract blocks, build the insert text, compute the before/after for display, and
  `applySuggestion(fileBytes, startLine, endLine, suggestionText) → newBytes` (pure, with
  table tests for LF, CRLF, BOM, trailing newline present/absent, single line, range, deletion,
  last line of file).
- One owner for Markdown editing transforms (`apps/web/src/features/pr-review/markdown-editing.ts`,
  pure: `(text, selectionStart, selectionEnd, action) → { text, selectionStart, selectionEnd }`)
  with table tests; the composer only wires them to the textarea.
- Client additions in `packages/azure-devops`: `getBranchHead(client, …)` and
  `pushFileEdit(client, { project, repositoryId, branch, oldObjectId, path, contentBase64, message })`,
  parsed at the boundary like the rest; never retried.
- The Markdown renderer gets a custom renderer for `code` with `language-suggestion` that needs the
  thread's anchor context; pass it via React context or a prop from the thread card, keeping
  `components/markdown.tsx` free of review logic. Still never render raw HTML.
- Accessibility: toolbar is a `role="toolbar"` with roving focus or plain tab order; every button
  has an accessible name and shortcut in its tooltip; the suggestion diff marks removed/added rows
  with text or icons, not color alone.
- No changes to how comments are anchored (`toThreadContext` stays as verified live).

## Scope

**In scope**: `apps/web/src/features/pr-review/**` (composer, toolbar, thread card, suggestions,
markdown editing, apply dialog and mutation), `apps/web/src/components/markdown.tsx` (renderer
hook only), quick-switcher shortcut guard, `packages/azure-devops/src` (refs + push functions,
tests, live-check guarded mode), `apps/web/e2e/**` (mock endpoints for refs/pushes, specs),
`.factory/design/DESIGN.md` (component notes), README feature list, this plan's Maintenance notes,
the index row.

**Out of scope**: batch apply ("commit all changes"), mention/work-item/PR autocomplete, image
upload, applying suggestions on left-side lines, editing files freely.

## Commands

| Purpose | Command (repo root) | Expected |
|---|---|---|
| Typecheck / Lint / Unit / Build | `bun run typecheck` · `bun run lint` · `bun run test` · `bun run build` | exit 0 |
| Browser tests | `bun run e2e` | all pass (run twice at the end) |
| Package check | `bun run pack:check` | passes |
| Live apply check (NOT to be run by the executor) | `AZDO_ONLY=suggest AZDO_ALLOW_WRITES=1 AZDO_ALLOW_PUSH=1 AZDO_PAT=… AZDO_PR_URL=… bun run --filter @azdiffs/azure-devops live-check` | creates a suggestion thread on a right-side line of a chosen file, applies it with a push, prints the new commit id and verification; refuses unless both flags are set |

## Test plan

- Unit: `markdown-editing` transforms (each action, toggle off, multi-line, empty selection,
  list continuation and exit, link with selection and pasted URL); `suggestions` (parsing, one vs
  many blocks, empty block, insert text, display diff, `applySuggestion` table above); client
  request shapes for refs and push (base64, oldObjectId, no retry, 403/409 mapping).
- Browser (mocked Azure DevOps, assert request bodies): toolbar buttons and shortcuts insert the
  right Markdown; Cmd/Ctrl+K in a composer makes a link and does not open the quick switcher;
  undo after a helper restores the previous text; "Suggest change" pre-fills the selected range;
  a posted suggestion renders as a before/after box; the author sees Apply, a reviewer does not;
  apply sends refs read → one push with the expected base64 file → thread status fixed; stale head
  shows the "New commits were pushed" message and sends no push; changed lines refuse; double
  click sends one push; 403 shows the permission message; a suggestion on the left side offers no
  Suggest button.
- Screenshots (dark and light) of the toolbar, a suggestion composer, a rendered suggestion, and
  the apply dialog under the session scratchpad `shots-009/`.

## Done criteria

- [ ] All six gates exit 0; full e2e passes twice in a row
- [ ] Toolbar and shortcuts work in every composer, with native undo
- [ ] Suggestions are written in Azure DevOps' format and render as before/after diffs
- [ ] The author can apply a single-block suggestion; the commit goes only to the source branch, guarded by the head check and the line check; the thread resolves when chosen
- [ ] No write is sent twice or retried; nothing is pushed when any guard fails
- [ ] Live apply check reported as NOT RUN (the owner approves live writes separately)
- [ ] `.factory/plans/README.md` row for 009 updated

## STOP conditions

- The Pushes API cannot be called from the browser (CORS) with the user's credential.
- A guard (head check or line check) cannot be implemented reliably; do not ship apply without it.

## Maintenance notes

- Batch apply (stage several, one commit) is the natural follow-up; `applySuggestion` composes.
- If Azure DevOps later documents an apply API, prefer it over client-side commits.

### Executor notes (2026-11-28)

**Verification**: `bun run typecheck`, `lint`, `test` (web 218, package 169, CLI 223), `build`,
`pack:check` all exit 0. Full `bun run e2e` passed three runs in a row (104 passed, 10 skipped:
the opt-in screenshot tests); `e2e/suggestions.spec.ts` (13 tests) also passed with
`--repeat-each 3`. `grep -rn dangerouslySetInnerHTML apps/web/src` finds nothing. No real Azure
DevOps call was made. Screenshots (dark and light): toolbar, suggestion composer and its
preview, rendered suggestion, apply dialog, from
`AZDIFFS_SHOTS=<dir> bunx playwright test e2e/suggestions.spec.ts -g screenshots`.

**Live suggestion check: NOT RUN** (approval for live writes is the owner's):
`AZDO_ONLY=suggest AZDO_ALLOW_WRITES=1 AZDO_ALLOW_PUSH=1 AZDO_PAT=<token> AZDO_PR_URL=<scratch PR url> bun run --filter @azdiffs/azure-devops live-check`
(optional `AZDO_WRITE_PATH`, `AZDO_WRITE_LINE`). Without all three settings, or with
`AZDO_ALLOW_PUSH=1` in any other mode, it exits 2 before reading a credential (checked offline
for every combination). S0 prints the target and refuses (exit 2, nothing sent) for an inactive
or draft pull request, a `main`/`master`/`develop`/`release/*` source branch, a head that is not
the latest iteration's source commit, or a non-UTF-8 file; S1 a thread on the right-side line
whose comment is a ```suggestion block (the line kept plus one marker line); S2 its read-back
position; S3 head and line checks again; S4 one push (`base64Encoded`, `oldObjectId` = head);
S5 the new head and the file read back, changed lines and whole file compared byte for byte;
S6 the thread set to fixed; S7 the same push with the now stale `oldObjectId`, which must be
refused (prints the status and whether `isStaleBranchError` recognises it; `STOP`, exit 1, if
accepted). Dry run against an in-memory fake `fetch` preload (PAT mode, a BOM + CRLF file
without a final newline): exit 0, S5 `whole file MATCH`, S7 refused (409) and recognised as
stale, only dev.azure.com contacted, the PAT nowhere in the output. To confirm live: the status
Azure DevOps uses for a stale push (409 assumed; `TF401028` also matched), that
`base64Encoded` is accepted, and that the commit and the thread look right in the web UI
(revert the commit and delete the thread afterwards).

**Contracts**

- Package (`pushes.ts`): `getBranchHead(client, { project, repositoryId, branch })` → commit id
  (lower case) or null (exact `refs/heads/…` match from the prefix filter); `pushFileEdit(client,
  { project, repositoryId, branch, oldObjectId, path, contentBase64, message })` → `{ pushId,
  commitId }`, one POST, refuses before sending without a 40-hex `oldObjectId`, a `/path` or a
  branch; `pushFileEditBody`, `branchRefName`, `PUSH_CONTENT_TYPE`, `isStaleBranchError` (409 or
  `TF401028`).
- Web, pure: `pr-review/markdown-editing.ts` (`applyMarkdownAction`, `continueList`,
  `pasteLink`, `textChange`), `pr-review/suggestions.ts` (`extractSuggestions`,
  `suggestionLines`/`suggestionText` — a suggestion's text is every line followed by `\n`, so
  `''` deletes and `'\n'` is one empty line — `suggestionInsert`, `suggestionRows`,
  `readTextFile`/`writeTextFile`, `applySuggestion(bytes, start, end, text)`, `toBase64`,
  `suggestionCommitMessage`), `pr-review/apply-suggestion.ts` (`runApplySuggestion(calls,
  input)`: head check → read at head → line check → one push; every guard unit-tested with
  injected calls).
- Web, React: `pr-review/suggestion-context.tsx` (`useSuggestionEnvironment` in
  `FilesWorkspace`, `SuggestionProvider`, `useSuggestions`, `useApplyState`) — only the Files
  view of a pull request provides it; the Overview and commit diffs show suggestions as text.
  `components/markdown.tsx` gained an optional `codeBlock` renderer (`{ language, text, index }`,
  numbered per language by a tiny rehype plugin) and knows nothing about suggestions.
  `Composer` gained `suggestion?: { original }`.

**Adaptations**

- `contentType` casing: the Pushes - Create reference (api-version 7.1, checked 2026-11-28)
  defines `ItemContentType` as `rawText` | `base64Encoded`; its examples write `base64encoded`
  and `rawtext`. azdiffs sends the defined spelling `base64Encoded` (`PUSH_CONTENT_TYPE`).
- How anchored lines reach the renderer: the Files view's existing `lineText(path, side, line)`
  (reads the diff item's `fileDiff.additionLines`) is wrapped by the suggestion environment as
  `newSideLines(path, start, end)` and handed through React context; thread cards and composers
  read it, `markdown.tsx` only calls the `codeBlock` callback the thread card passes.
- The box shows the block from the raw comment (`extractSuggestions`, matched by block index)
  rather than the rendered text, because the renderer cannot tell an empty block from one
  holding a single empty line.
- "Outdated" has no reliable signal in the thread data azdiffs reads (Azure DevOps tracks
  positions to `$iteration=N`). A suggestion therefore shows text only when the tracked lines
  are not in the loaded new version (lines past the end, file not loaded). The apply flow's
  line check against the bytes at the head is what protects the write.
- "Newer changes were pushed — refresh to apply" is shown when the pull request's
  `lastMergeSourceCommit` (refreshed every 60 s and on focus) differs from the latest iteration's
  source commit; the head check repeats this against the refs API at apply time.
- Undo: helpers compute the new text purely, then `textChange` finds the smallest replacement
  and the composer applies it with `document.execCommand('insertText')` (`'delete'` for a pure
  deletion), so it lands in the browser's undo stack; if that is unavailable or does not produce
  the expected text, `setRangeText` plus an `input` event updates React (undo may then not cover
  it). Drafts keep saving through the normal `onChange`.
- Shortcuts: Cmd on macOS, Ctrl elsewhere (not both, so macOS Ctrl+B/E/K keep their text-editing
  meaning). Digits and `.` match `event.code` (`Digit8`, `Digit7`, `Period`) because Shift changes
  `event.key`. The quick switcher's window capture listener ignores Cmd/Ctrl+K whose target is in
  a `[data-markdown-editor]` (the composer's textarea); everywhere else it still opens. Cmd/Ctrl+G
  (browser "find next") and Cmd/Ctrl+E are taken only while the comment box has focus.
- Italic inserts `_…_` (Azure DevOps renders it like `*…*`) so toggling italic never confuses
  `*` with bold's `**`. Heading inserts `### `.
- "Suggest change" also shows in the edit box of a comment in a right-side thread. Its word is
  shown only when the composer is at least 27rem wide (container query); narrower, it is an icon
  button with the same name and tooltip.
- Apply state (busy / committed with the commit link / error) lives in the suggestion
  environment keyed by `{threadId}:{commentId}`, so it survives the thread list and the
  annotations re-rendering. A push that failed after it was sent (network) says the commit may
  have landed and refreshes instead of inviting a blind retry. After a commit, the pull request
  and iterations are refetched; threads are refetched by the status write (or directly when
  "Resolve thread" is off).
- e2e: the mock answers `refs` (with a prefix-sibling branch), `items` from `state.files`
  (heads of each iteration; pushes add to it) and `POST …/pushes` (checks the body shape and
  `contentType`, refuses a wrong `oldObjectId` with 409 `TF401028`, records `mock.pushes`;
  `scenario.branchHead`, `scenario.pushRace`, `failWrites` also covers pushes).

**Known gaps**: the live suggestion check has not run (above). The `?` shortcut help in the
Files view does not list the composer shortcuts (tooltips do; `pr-files/keyboard.ts` is outside
this plan's scope). Suggestion rows use the diff colors and monospace but not syntax
highlighting. Comments with several suggestion blocks, and files that are not UTF-8 text, are
applied in Azure DevOps. A dialog open while its annotation is unmounted (for example the file
collapsed meanwhile) closes without losing the apply state.

