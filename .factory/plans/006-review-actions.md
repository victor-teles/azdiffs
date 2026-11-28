# Plan 006: Let reviewers comment, reply, resolve, and vote from the diff

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plan 005 is DONE: the Files tab
> renders threads read-only through `features/pr-files/thread-anchors.ts` and an
> annotation component. Read Plan 005's Maintenance notes for the recorded live
> check answers; this plan depends on two of them.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: HIGH (first writes to a real system; thread anchoring must match Azure DevOps exactly or comments land on the wrong line)
- **Depends on**: `.factory/plans/005-pull-request-diff-viewer.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

A review tool that cannot leave a review still sends people back to the Azure
DevOps web UI for every remark. This plan makes azdiffs sufficient for a full
review pass: comment on a line or a range, reply, edit, delete, change a thread's
status, and cast a vote. Comments written here must appear on the same line in
Azure DevOps, and the reverse.

## Current state

After Plans 001–005:

- `packages/azure-devops` has the transport (GET retries only; non-GET never
  retried), `getAuthenticatedUser`, `getPullRequest`, `listIterations`,
  `listIterationChanges`, `listThreads`, content fetchers, and `scripts/live-check.ts`.
- `apps/web/src/features/pr-files/` turns a `ChangeSet` plus threads into
  `CodeViewItem`s. Threads render under their line through `renderAnnotation`.
  `ChangedFile` carries `changeTrackingId`. The displayed comparison (latest
  iteration `N`, optional "since update `k`") is in URL search params.
- `useCurrentUser(organization)` from `features/session` gives the signed-in user `{ id, displayName, uniqueName }` per organization.
- Requests carry the user's Entra token from the Azure CLI, so what a user may write is decided by their Azure DevOps permissions, not by token scopes.
- `apps/web/src/components/markdown.tsx` renders Markdown without raw HTML.

### Azure DevOps facts (Microsoft Learn, REST 7.1)

Paths are under
`https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/pullRequests/{pullRequestId}`.
All writes require the user to hold the matching Azure DevOps permission on the repository ("Contribute to pull requests").

| Action | Request |
|---|---|
| Create thread | `POST /threads?api-version=7.1` |
| Change thread status | `PATCH /threads/{threadId}?api-version=7.1` with `{ "status": … }` |
| Reply | `POST /threads/{threadId}/comments?api-version=7.1` with `{ "content", "parentCommentId", "commentType" }` |
| Edit comment | `PATCH /threads/{threadId}/comments/{commentId}?api-version=7.1` with `{ "content" }` |
| Delete comment | `DELETE /threads/{threadId}/comments/{commentId}?api-version=7.1` (soft delete; the comment comes back with `isDeleted: true`) |
| Vote | `PUT /reviewers/{reviewerId}?api-version=7.1` with `{ "vote": … }`, `reviewerId` = the current user's id. Adds the user as a reviewer if needed |

Create-thread body, as in the docs' sample:

```json
{
  "comments": [{ "parentCommentId": 0, "content": "text", "commentType": 1 }],
  "status": 1,
  "threadContext": {
    "filePath": "/src/app.ts",
    "rightFileStart": { "line": 12, "offset": 1 },
    "rightFileEnd":   { "line": 14, "offset": 30 }
  },
  "pullRequestThreadContext": {
    "changeTrackingId": 3,
    "iterationContext": { "firstComparingIteration": 4, "secondComparingIteration": 4 }
  }
}
```

- Request samples send enums as integers (`commentType: 1`, `status: 1`); responses
  return strings (`"text"`, `"active"`). Send integers. Mapping:
  `commentType` text = 1. `status`: unknown 0, active 1, fixed 2, wontFix 3,
  closed 4, byDesign 5, pending 6. Confirm the mapping against the
  `CommentThreadStatus` definition on the docs page before relying on it.
- `line` is 1-based. Use `leftFileStart/leftFileEnd` for the old version of the
  file and `rightFileStart/rightFileEnd` for the new version; never both in one thread.
- `offset`: match what the Azure DevOps web UI writes for a whole-line comment.
  Plan 005's live check inspected a UI-created thread; use the same convention
  (expected: start offset 1, end offset = end line length + 1).
- `iterationContext` (`CommentIterationContext`): `secondComparingIteration` is the
  iteration on the right side; `firstComparingIteration` is the iteration on the
  left side, and when it equals the second, the left side is the common commit of
  source and target. So: all-changes view at iteration `N` → `{ N, N }`;
  "since update `k`" view → `{ k, N }`. Plan 005's live check item 5 confirms this
  against a UI-created thread; if the recorded answer differs, follow the recorded answer.
- `changeTrackingId` identifies the file across iterations; it comes from the
  change entry of the file in the displayed iteration.
- Pull-request-level comment (no file): same POST without `threadContext` and `pullRequestThreadContext`. Used by Plan 007.
- A thread holds at most 500 comments.
- Votes: `10` approved, `5` approved with suggestions, `0` no vote, `-5` waiting for author, `-10` rejected.
  The `PATCH /reviewers/{id}` endpoint only changes `isFlagged` and `hasDeclined`; it does not set votes.
- Comment `content` is Markdown. Mentions are stored as `@<GUID>`; the thread's
  `identities` map resolves them to display names.
- Azure DevOps has no draft-review concept: every comment is visible as soon as it is posted.

### Diff engine facts (from the `@pierre/diffs@1.7.2` type definitions)

- Options: `enableGutterUtility: true`, `enableLineSelection: true`,
  `lineHoverHighlight: 'disabled' | 'both' | 'number' | 'line'`,
  `onGutterUtilityClick(range: SelectedLineRange)`.
- `CodeView` props: `renderGutterUtility(getHoveredLine, item) => ReactNode` where
  `getHoveredLine()` returns `{ lineNumber, side: 'additions' | 'deletions' } | undefined`;
  `selectedLines: { id, range } | null`; `onSelectedLinesChange(selection)`.
- `SelectedLineRange = { start: number; side?: 'additions' | 'deletions'; end: number; endSide?: 'additions' | 'deletions' }`.
- A composer is just another annotation: add `{ side, lineNumber, metadata }` to the
  item's `annotations` and increase the item's `version`.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Live write check (needs explicit operator approval, see Step 5) | `AZDO_PR_URL=… AZDO_ALLOW_WRITES=1 bun run --filter @azdiffs/azure-devops live-check` (uses the operator's `az login`) | redacted report, exit 0 |

## Product behavior

**Start a comment**
- Hovering a line shows a `+` control in the gutter; clicking it opens a composer under that line.
- Dragging across line numbers (or shift-clicking) selects a range; the composer
  opens under the last line and the thread covers the range.
- A range must stay on one side. If a selection spans both sides, anchor to the
  side and line where the selection ended.
- Added files anchor to the new version, deleted files to the old version.
- File header menu: "Comment on file" creates a file-level thread.
- `c` opens a composer on the currently selected line or range.

**Composer**
- Markdown textarea with Write / Preview, `Cmd/Ctrl+Enter` to submit, `Esc` to
  cancel (confirm before discarding non-empty text).
- Unsent text is kept per anchor for the browser session, so a reload or
  navigation does not lose it.
- While sending, the composer is disabled. On failure the text stays and the error is shown next to it.

**Threads**
- Reply box on every thread. Edit and delete on the user's own comments only.
  Delete asks for confirmation.
- Status control: Active, Pending, Resolved (`fixed`), Won't fix (`wontFix`),
  Closed (`closed`). `byDesign` threads display as "By design" but the control does not offer it.
  "Resolve" is a one-click button; "Reply & resolve" submits both.
- Mentions display as names using the thread's `identities`.
- New threads and replies appear immediately (optimistic) and reconcile with the
  server's response; on failure they are removed and the composer reopens with the text.

**Vote** (in the pull request header, only while the pull request is active)
- Primary button "Approve" with a menu: Approve with suggestions, Wait for author,
  Reject, Reset feedback. The user's current vote is shown on the button.
- Voting updates the header immediately and rolls back on failure.

**Permissions and errors**
- `forbidden` on a write: "Your account does not have permission to do this in
  {repository}." When the organization signs in with a PAT (the token response's
  `method` is `pat`), add: "Your token may be missing Code: Read & write." The app stays usable read-only. `unauthorized` shows the sign-in state from Plan 002 and keeps the user's text.
- `rate-limited`: say so and keep the user's text.
- Writes are never retried automatically and never sent twice: disable submit while a request is in flight.

## Implementation rules relevant to this plan

- **One owner for anchoring**: a pure function converts a UI selection into the
  request's thread context, next to the existing thread → annotation mapping in
  `thread-anchors.ts`:
  `toThreadContext({ file: ChangedFile, side, startLine, endLine, endLineLength, comparison: { baseIteration?: number, iteration: number } })`.
  The read mapping and the write mapping must round-trip: a thread created from a
  selection, when read back, anchors to the same side and end line.
- Write functions live in `packages/azure-devops/src/threads.ts` and `reviewers.ts`;
  they return the package's domain types, parsed like every other response.
- Mutations use TanStack Query (`useMutation`) and update the threads / pull request
  query caches; no parallel local copies of server state.
- The current user's id comes from `useCurrentUser(organization)`. Never infer it from display names.
- Markdown preview and rendering go through the existing `markdown.tsx`. No raw HTML.
- Do not add a pending-review or batch-submit concept; Azure DevOps has none.
- Accessibility: the gutter control is a button with an accessible name; composer
  and menus are keyboard operable; focus moves into a newly opened composer and
  returns to the line on cancel.

## Scope

**In scope**:
- `packages/azure-devops/src/threads.ts` (create thread, reply, edit, delete, set status), `reviewers.ts` (set vote), schemas, tests, `scripts/live-check.ts` write mode
- `apps/web/src/features/pr-files/thread-anchors.ts` and its tests
- `apps/web/src/features/pr-review/**` (composer, thread actions, vote control, mutations, draft text store)
- Wiring in the Files view and the pull request header
- `apps/web/e2e/**` fixtures and specs
- `.factory/plans/README.md` (status row)

**Out of scope**:
- Pull-request-level discussion UI (Plan 007 reuses the composer and `createThread`).
- Completing, abandoning, auto-complete (Plan 008).
- Suggested changes (` ```suggestion ` blocks), comment likes, mention autocomplete,
  image upload, adding or removing other reviewers, editing title or description.

## Git workflow

- Branch `factory/006-review-actions` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push or open a pull request unless instructed.

## Steps

### Step 1: Client write functions

`createThread`, `replyToThread`, `updateComment`, `deleteComment`,
`setThreadStatus`, `setVote`. Unit-test the exact request (method, path, body)
each one sends and the parsing of each response.

### Step 2: Anchoring

Implement `toThreadContext` and round-trip tests against `thread-anchors.ts`.

### Step 3: Composer, thread actions, drafts

Gutter control, range selection, composer annotation, reply/edit/delete, status
control, mention display, optimistic updates with rollback.

### Step 4: Vote control

Header control, mutation, optimistic update of the pull request query.

### Step 5: Verification, including a guarded live write check

Mocked browser tests are the main evidence (see Test plan).

The live write check **modifies a real pull request**. Run it only when the
operator has explicitly approved writes and named a scratch pull request for it;
the script refuses to write unless `AZDO_ALLOW_WRITES=1` is set. It creates one
right-side line thread, one left-side thread, one file-level thread, replies,
edits, sets status to fixed, deletes its own comment, sets and resets a vote, and
prints the created thread ids so the operator can compare positions in the Azure
DevOps web UI. Without approval, report the live write check as NOT RUN.

## Test plan

Unit:
- `toThreadContext`: right-side single line; right-side range; left-side on a
  deleted line; added file; deleted file; file-level; all-changes view → `{ N, N }`;
  since-update view → `{ k, N }`; cross-side selection normalized to the end side.
- Round trip: `toThreadContext` output, fed through the read mapping, yields the same side and end line.
- Client: request shape for each write; integer enums on the wire; string enums parsed from responses; `forbidden` mapped.
- Draft text store: keyed per anchor, cleared on successful submit, survives reload within the session.

Browser (mocked Azure DevOps; assert request bodies):
- Hover a line → `+` → type → `Cmd/Ctrl+Enter` → the POST body has the expected
  `filePath`, side, lines, `changeTrackingId`, and iteration context; the thread
  appears under the line.
- Range selection creates a multi-line thread with the right start and end lines.
- Comment on a deleted line uses `leftFile*`.
- In the "since update 1" view the iteration context is `{ 1, N }`.
- Reply, edit own comment, delete own comment (after confirmation), resolve, reopen.
- Edit and delete are not offered on other people's comments.
- Failed POST: optimistic thread disappears, composer reopens with the text, error visible, exactly one request was sent.
- Reload with an unsent draft restores it.
- Vote: Approve sends `PUT …/reviewers/{me}` with `{ "vote": 10 }`; header shows the vote; Reset sends `0`; failure rolls back.
- Account without write permission (`403` on write): explanatory message, read features unaffected.
- Vote control hidden on a completed pull request.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] A reviewer can create line, range, and file threads, reply, edit, delete, change status, and vote, entirely by keyboard or mouse
- [ ] Anchoring round-trip tests pass for both sides and both comparison modes
- [ ] No write request is ever issued twice or retried automatically (asserted in browser tests)
- [ ] Live write check run on an operator-approved scratch pull request with positions matching the Azure DevOps web UI, or reported NOT RUN
- [ ] `.factory/plans/README.md` row for 006 updated

## STOP conditions

Pause and report when:

- Plan 005's recorded live answers about offsets or iteration context are missing
  **and** the operator cannot run a live check. Shipping write support on an
  unverified anchoring convention risks misplaced comments on real pull requests;
  report the gap and let the owner decide whether to ship it behind a flag.
- A live write check shows a thread created here lands on a different line or side
  in the Azure DevOps web UI and the cause is not found.
- The service rejects integer enums and string enums alike.

Never run the live write check without the explicit approval described in Step 5.

## Maintenance notes

- If "since update" comparison is ever extended (arbitrary base and head
  iterations), `toThreadContext` is the only place that needs the new mapping.
- Plan 007 mounts the same composer without a thread context for pull-request-level comments.
- Reviewer focus: double-submit protection, rollback paths, that edit/delete
  visibility is decided by user id, and the round-trip tests.
- Deferred: suggested changes, likes, mention autocomplete, image upload,
  reviewer management, comment permalinks.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (web 99, package 136, CLI 218), `build`,
`e2e` (48 passed, 2 skipped: the opt-in screenshot tests), `pack:check` all exit 0.
`review.spec.ts` and `files.spec.ts` also passed three times in a row (`--repeat-each 3`).
`grep -rn dangerouslySetInnerHTML apps/web/src` finds nothing. **Live write check: NOT RUN**
(no real Azure DevOps call was made by the executor; the coordinator runs it, see below).

**Live answers used** (from Plan 005's notes): all-changes iteration context `{ N, N }` (D5,
observed); a whole-line comment from the web UI is start `{ L, 1 }`, end `{ L, 1 }` (D6,
observed), and azdiffs writes exactly that for single lines. **To be confirmed by the live
write check**: ranges are written as start `{ S, 1 }`, end `{ E, length(E) + 1 }`; left-side
threads use the same convention on `leftFile*`; "since update k" uses `{ k, N }` (documented
meaning of `firstComparingIteration`, not observed). The convention lives in one place,
`lineSpanPositions` in `packages/azure-devops/src/threads.ts`; `toThreadContext` and the live
check both use it, so a correction there fixes both.

**Live write check** (changes the pull request; run only on an approved scratch pull request):
`AZDO_ALLOW_WRITES=1 AZDO_PAT=<token> AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`
(`AZDO_ONLY=write` without `AZDO_ALLOW_WRITES=1` exits 2 and sends nothing; without `AZDO_PAT`
it uses `az login`). Optional `AZDO_WRITE_PATH=/file` and `AZDO_WRITE_LINE=n`; otherwise the
first edited file (else the first added one) and line 2. Sections W0–W8: right line thread,
right 3-line range, left line thread (edited files), file thread, reply + edit + delete of its
own reply, status `fixed`, vote 10 then the previous vote restored, and a read-back of every
created thread with `$iteration=N` printing `sent … read … MATCH|DIFFERENT`, the
changeTrackingId and the iteration context. It prints thread ids for comparison in the web
UI (delete them there afterwards); never tokens. Dry-run against a fake `fetch` preload: exit
0, the PAT nowhere in the output, only dev.azure.com contacted.

**Contracts for Plan 007**

- Client (`@azdiffs/azure-devops`): `createThread(client, { project, repositoryId,
  pullRequestId, content, status?, threadContext?, pullRequestThreadContext? }) →
  CommentThread` (omit both contexts for a pull-request-level thread), `replyToThread(…,
  { threadId, parentCommentId, content }) → ThreadComment`, `updateComment(…, { threadId,
  commentId, content })`, `deleteComment(…)` (no body; read as bytes), `setThreadStatus(…,
  { threadId, status })`, `setVote(…, { reviewerId, vote })`, `VOTES`, `THREAD_STATUS_CODES`,
  `fileThreadContext(path, span | null)`, `lineSpanPositions`. Enums go out as integers
  (`commentType: 1`, status codes 0–6 in the documented order); responses parse strings.
  `CommentThread.identities` (new) lists the thread's mentioned identities.
- Web: `features/pr-review/`. `useReviewController({ scope, comparison, repositoryName,
  files, lineText })` + `<ReviewProvider>` own every thread write (mutations with optimistic
  cache updates on `filesKeys.threads(scope, N, since)`, rollback, invalidation of
  `filesKeys.allThreads(scope)` once no write is in flight) and the UI store (open composers,
  reply boxes, edits, busy keys, errors). `<ThreadCard thread>` (moved here from pr-files)
  renders read-only outside a provider and with reply/edit/delete/status inside one.
  `<Composer drafts draftKey label submitLabel onSubmit onCancel busy …>` is the reusable
  editor (Write/Preview, Cmd/Ctrl+Enter, Esc with discard confirmation, draft saved per key in
  sessionStorage). For pull-request-level comments Plan 007 adds a controller method that
  calls `createThread` without contexts (the optimistic helpers in `thread-cache.ts` accept a
  null context) and caches them under its own query key. `<VoteControl location pullRequest>`
  sits in the header (active pull requests only).

**Adaptations**

- Gutter `+`: `@pierre/diffs` 1.7.2 throws when both `onGutterUtilityClick` and
  `renderGutterUtility` are set, and its default button has no accessible name. azdiffs renders
  its own button ("Comment on this line", `z-10` so it is above the line number for hit
  testing). Dragging the `+` itself over lines is therefore not available; ranges come from
  line-number selection (drag or shift-click), after which the engine places the `+` on the
  selection's last line and `+` or `c` comments on the whole range. `c` without a selection
  opens a composer on the current file's first changed line; the file header has "Comment on
  file". The engine shows the `+` on pointer moves only, so e2e tests hover and move once more.
- Engine bug worked around (`features/pr-files/annotation-resize-fix.ts`): in split view,
  when only one column's annotation cell is re-rendered (a composer or a new thread next to
  an existing thread on the other side), `ResizeManager.setup` keeps the detached element as
  that column's child, so row heights stop matching and each resize logs "Couldn't find a
  column". A wrapper around `ResizeManager.prototype.setup` re-points the column at its
  current child. Remove when the engine fixes it.
- Composer annotations come first in an item's annotation list (CodeView keys annotation
  slots by index, so threads arriving while someone types never remount a composer); on the
  same line a new-thread composer therefore sits above existing threads. Use Reply for those.
- Optimistic writes: a new thread closes its composer and shows a "Sending…" thread with a
  negative id; replies likewise; status changes and deletes patch the cached thread; edits are
  not optimistic (the editor stays open and disabled). On failure the change is reverted in the
  cache (by id, not by snapshot) and the composer or reply box reopens with its draft and the
  error. Every key with a write in flight refuses another send (`busy`), and mutations use
  `retry: false`. Status answers only update the status (their positions are the creation
  positions, not the tracked ones).
- "Reply & resolve" sends the reply, then the status (two requests, each once).
- Vote menu: Approve / Approve with suggestions / Wait for author / Reject as
  `menuitemradio`, then "Reset feedback" as a `menuitem` (disabled with no vote). The primary
  button reads "Approved" (`aria-pressed`) at 10; other votes appear on the menu button.
- Mentions `@<GUID>` render as bold `@Name` from `thread.identities` (names Markdown-escaped);
  unknown GUIDs stay as written.
- e2e: the Azure DevOps mock is now stateful (threads and reviewers change with writes) and
  records every write with its body (`mock.writes`); `scenario.failWrites`,
  `scenario.writeDelayMs`, `scenario.pullRequestStatus`. Screenshots: `AZDIFFS_SHOTS=<dir>
  bunx playwright test e2e/review.spec.ts -g screenshots` (dark and light).

**Known gaps**: dragging the gutter `+` to select a range (see above); edits are not
optimistic; an edit draft is kept but the edit box does not reopen by itself after a reload
(new-thread and reply drafts do); the live write check has not run.

### Live write check result (coordinator, 2026-11-27)

Run on skox00/teste PR 32 with an operator-approved Code: Read & write PAT:
`AZDO_ONLY=write AZDO_ALLOW_WRITES=1 AZDO_PAT=… AZDO_PR_URL=https://skox00.visualstudio.com/teste/_git/teste/pullrequest/32 bun run --filter @azdiffs/azure-devops live-check` → exit 0.

- Target `/readme.md` (edit, changeTrackingId 4), iteration N=1.
- W1 right line thread 112: sent and read back `R 2:1..2:1` — MATCH. W2 right range thread 113: `R 2:1..4:1` — MATCH (end line empty, so length + 1 = 1). W3 left line thread 114: `L 1:1..1:1` — MATCH. W4 file thread 115 — MATCH. All carry `iterationContext { 1, 1 }`.
- W5 reply created, edited, deleted (read back `isDeleted: true`). W6 status `fixed` sent as integer 2, read back `fixed`. W7 vote 0 → 10 → restored 0.
- The built CLI then rendered all four in the Files view on the expected lines (file thread on top, right line under line 2 shown resolved, range under line 4, left line 1 listed as outside the shown lines). No console errors.
- Still to confirm by the operator: that threads 112–115 appear on the same lines in the Azure DevOps web UI (then delete them there). The range end-offset convention for non-empty lines was not exercised (the target lines were empty).
