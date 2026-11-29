# Plan 016: Write review comments first, then publish them all with a vote in one step

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 8a4f00e -- apps/web/src/features/pr-review apps/web/src/features/pr-files apps/web/src/features/pull-request apps/web/src/i18n/messages/review.tsx packages/azure-devops/src/threads.ts packages/azure-devops/src/reviewers.ts apps/web/e2e/support/mock-azure-devops.ts`.
> Confirm these still have the shapes quoted under "Current state":
> `review-controller.tsx` (`submitComposer`, `reply`, `ReviewController`), `components/composer.tsx`
> (`ComposerProps.secondary`, `onKeyDown`), `components/thread-card.tsx` (`ThreadFooter`),
> `pr-files/thread-anchors.ts` (`toThreadContext`, `NewThreadContext`), `pr-files/diff-items.ts`
> (`DiffAnnotation`), `pull-request/pull-request-layout.tsx` (`PullRequestPages`,
> `PullRequestTopBar`), and `packages/azure-devops/src/threads.ts` (`createThread`,
> `replyToThread`, `listThreads`). Reconcile routine drift; stop if a quoted contract is gone.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the write endpoints exist and Plan 006 proved them live; publishing several
  comments in a row, and stopping in the middle, is new)
- **Depends on**: Plan 006 (composer, threads, votes), Plan 007 (Overview), Plan 009
  (suggestions in the composer). All DONE.
- **Category**: direction
- **Planned at**: commit `8a4f00e`, 2026-11-29

## Why this matters

Azure DevOps has no pending review. Each comment is posted the moment it is written, so the
author gets a notification per comment and reads half a review. A reviewer who changes their
mind at file 9 has already posted the remark on file 2. GitHub users miss "Start a review"
more than any other feature, and no Microsoft feature covers it. azdiffs will lead its launch
weeks with this feature, so its failure behaviour must be exact: the reviewer must always
know which comments Azure DevOps has and which it does not.

This plan reverses one rule of Plan 006 on purpose ("Do not add a pending-review or
batch-submit concept; Azure DevOps has none.", `.factory/plans/006-review-actions.md:182`).
The owner approved this feature on 2026-11-29. The concept lives in the browser only: Azure DevOps
still receives ordinary threads and replies, one request each.

## Words used in this plan

- **Pending comment** (code and this plan): a comment the reviewer wrote and azdiffs has not
  sent. In the interface it is marked **Unpublished** (see decision 7 for why not "Pending").
- **Review in progress**: the signed-in user has at least one pending comment on this pull
  request in this browser.
- **Post at once**: today's behaviour. One request as soon as the reviewer sends.
- **Update**: an Azure DevOps iteration (a push to the source branch). "Update 3" is iteration 3.

## Decisions already made (planning, 2026-11-29; the owner approved the feature in outline; later refinements marked)

1. **Posting at once stays, and stays the default while no review is in progress.** Today's
   behaviour, documentation and demo stay true. The new-thread composer and the reply composer
   get a second action that keeps the comment as pending. The actions per state:

   | Composer | No review in progress | Review in progress |
   | --- | --- | --- |
   | New thread (lines, range, old side, file) | primary **Comment**; second **Start a review** | primary **Add to review**; second **Comment now** |
   | Reply | primary **Reply**; second **Start a review**, **Reply & resolve** | primary **Add to review**; second **Reply now**, **Reply & resolve** |
   | Edit of a published comment | **Save** (unchanged, always at once) | unchanged |
   | Overview "comment on the pull request" box | **Comment** (unchanged, always at once) | unchanged |

   Keys: `Cmd/Ctrl+Enter` runs the primary action. `Cmd/Ctrl+Shift+Enter` runs the first
   second action (Start a review, or Comment now / Reply now). In a composer without that
   second action (edit, Overview box) `Cmd/Ctrl+Shift+Enter` keeps doing what it does today:
   it sends. **Reply & resolve** always posts at once and resolves, in both states.
2. **Pending comments show in place, marked, and belong to this browser.** New threads on a
   line, a range, the old side or a file, and replies to existing threads, suggestions
   included. Each can be edited and removed. They are kept in `localStorage`, one entry per
   organization + repository id + pull request id, so they survive a browser restart. Tabs of
   the same browser stay in step through the `storage` event.
3. **A "Finish review" control with the count is on every tab of the pull request** while a
   review is in progress. It opens a dialog: the pending comments (file, lines, first line of
   text; each can be removed or jumped to), an optional overall comment (posted as a
   pull-request-level thread), the vote (the five existing choices plus "Do not change my
   vote", the default), **Publish review**, and **Discard review** with a confirmation.
4. **Publishing sends one request at a time**, in file and line order, replies included; then
   the overall comment; then the vote, only when every comment succeeded. A comment leaves the
   pending store as soon as Azure DevOps confirms it. Nothing is retried automatically. On the
   first failure azdiffs stops, keeps everything not yet published, and says how many were
   published, how many remain, and why (the existing write-error wording).
5. **A push does not move a pending comment.** It is published against the update it was
   written on, with the exact thread context an immediate post would have sent at that time.
   The dialog says how many pending comments were written before the latest update.
6. **Out of scope**: syncing pending comments to another device or to Azure DevOps; pending
   resolves or status changes; pending comments in a commit's diff (that view is read-only
   today: `FilesWorkspace` with `source.kind === 'commit'`, `files-view.tsx:192`); an inbox
   badge for pull requests with a review in progress (follow-up).

Planning refinements (decided here, flagged to the owner in the report):

7. **The mark reads "Unpublished", not "Pending".** Azure DevOps has a thread status named
   Pending. azdiffs already shows it as a chip in the same corner of the thread card and
   offers it in the status control (`review.tsx:103` `pending: 'Pending'`,
   `thread-card.tsx:28-34` `STATUS_CHOICES`). Two different "Pending" marks on one card would
   mislead.
8. **The Overview's "comment on the pull request" box never queues.** The dialog's overall
   comment is the one pull-request-level comment of a review. Replies can be pending
   everywhere the shared thread card is used, the Overview's Discussion included.
9. **A pending comment records who wrote it.** The store lists only the signed-in user's
   comments, so a second account in the same browser can never publish the first one's text.
10. **A reply whose thread is gone blocks publishing before anything is sent** (see
    "Before the first request").

## Product contract (after this plan)

### Writing

- The composer's hint line names both keys. No review in progress:
  `⌘↵ to send · ⌘⇧↵ to start a review · Esc to cancel`. Review in progress:
  `⌘↵ to add to your review · ⌘⇧↵ to send now · Esc to cancel`. On Windows and Linux the keys
  read `Ctrl+Enter` and `Ctrl+Shift+Enter`.
- "Start a review" and "Add to review" make no request. The composer closes, its unsent draft
  is cleared, and the comment appears where a posted one would, as a card with the user's
  name, an **Unpublished** pill (tooltip: "Only you can see this comment, in this browser,
  until you publish your review."), the rendered Markdown (a `suggestion` block shows as the
  Suggested change box), and **Edit** and **Remove**.
- **Edit** opens the shared composer on the text; **Save** changes the stored comment (no
  request). **Remove** asks "Remove this comment from your review?" inline, like deleting a
  published comment does.
- A pending reply shows under the thread's published replies, with the same pill and actions.
- **Where a pending line comment shows**: under its line when the comparison on screen (the
  latest update and the "since update" choice) is the one it was written on. Otherwise it
  shows at the top of its file with the note `Written on update 2, line 30` (the same place
  threads outside the rendered lines go today). If its file is not in the comparison on
  screen it shows only in the dialog. azdiffs never guesses a new line number.
- Pending comments count as active for the Comments view option: shown for All and Active,
  hidden for Hidden. `n` / `p` stop on them like on threads.
- If the browser refuses to store the comments (storage full or blocked), the pull request
  shows: "This browser could not save your unpublished comments. Publish them before you
  close this tab." and the tab asks before it closes (`beforeunload`).

### Finish review

- The control sits in the pull request top bar, left of the vote control, on Overview, Files,
  a commit's diff, and Conflicts: **Finish review** with the count. Its accessible name is
  `Finish review: 3 unpublished comments`.
- The dialog (title "Finish your review"):
  - "3 comments are not published yet. Only you can see them, in this browser."
  - When some were written on an earlier update: "2 of them were written before update 4 was
    pushed. Each is published on the update it was written on."
  - The list, in publishing order. Each row: the file's name with its folder dim, `line 30`
    / `lines 30–32` (+ ` (old version)`) / `File comment` / `Reply to Ana Souza`, the first
    line of the text without Markdown punctuation, **Go to comment**, **Remove**.
  - "Overall comment (optional)", a plain Markdown text area.
  - "Vote": a radio group, **Do not change my vote (Approved)** first and selected (it names
    the current vote), then Approve, Approve with suggestions, Wait for author, Reject, Reset
    feedback. The group is shown only where the header's vote control is
    (`pullRequest.status === 'active'`).
  - **Publish review** (primary), **Discard review**, **Close**.
- **Go to comment** closes the dialog and opens the Files tab on the comment's "since update"
  choice, scrolled to the comment. For a reply to a pull-request-level thread it opens the
  Overview's Discussion.
- **Discard review** asks "Delete 3 unpublished comments? This cannot be undone." with
  **Discard** and **Keep**. Discard empties the store. It never deletes anything in Azure DevOps.
- Closing the dialog keeps everything. The overall comment is stored with the review as it
  is typed, so it survives a reload too. While only an overall comment remains, the control
  stays in the top bar without a number. The vote choice is kept for the page only: a reload
  returns it to "Do not change my vote".
- Counts: the control and the intro line count pending comments on files and replies. The
  progress and result lines ("2 of 5") also count the overall comment when there is one.

### Publishing

Order:

1. Comments with a file: by path (plain string order); in a file, file comments first, then
   by end line, old side before new side, new threads before replies, then by time written.
2. Replies to pull-request-level threads, by time written.
3. The overall comment, when not empty.
4. The vote, when one was chosen.

**Before the first request**, azdiffs reads the pull request's threads once (no tracking
parameters). If the read fails, nothing is sent and the reason is shown. A pending reply whose
thread is deleted, or holds 500 comments, is marked in the list ("The thread was deleted.
Remove this reply to publish the rest." / "The thread has reached 500 comments. Remove this
reply to publish the rest.") and **Publish review** stays disabled until it is removed. The
read also records which thread ids and comment ids already exist (used below).

**While publishing** the dialog cannot be closed and shows `Publishing 2 of 5…`.

**Each request** is sent once and gets one of three outcomes:

| Outcome | How it is known | What azdiffs does |
| --- | --- | --- |
| Confirmed | Azure DevOps answered with the thread or the comment | Removes the pending comment, shows the published one in its place, goes on |
| Refused | Azure DevOps answered with an error, or the sign-in failed before the request left | Stops. The comment stays pending. "2 of 5 comments were published. 3 are still unpublished." plus the reason |
| Unknown | The connection failed, the request timed out (30 seconds), or the answer could not be read | Stops. Marks that one comment "may already be published" and checks (below) |

**The unknown case.** A request that left the browser may have reached Azure DevOps. azdiffs
never sends that comment again by itself. It reads the threads again and looks for the
comment: a thread (or, for a reply, a comment in that thread) that **did not exist before
this publish started**, written by the signed-in user, with exactly the same text, and for a
new thread the same file. Found: the comment is published; remove it from the review. Not
found: "Azure DevOps does not show it. Publish again to send it. If Azure DevOps received it
late, it appears twice and you can delete one." and the comment returns to plain pending.
While the check has not answered, **Publish review** is disabled and **Check again** is
offered ("Could not check. Try again when Azure DevOps is reachable."). The same check runs
when a page loads and finds a comment that was being sent when the tab closed.

**Residual risk, stated plainly in the documentation**: if Azure DevOps processes the lost
request after the check, publishing again posts the comment twice. The reviewer can delete
one. azdiffs cannot rule this out, because Azure DevOps has no way to make a comment request
safe to repeat.

**The vote.** Sent only after every comment and the overall comment are confirmed. If it
fails: "All 5 comments were published. Your vote was not saved." plus the reason, and **Try
the vote again**. Sending the same vote twice is harmless.

**After success**: "Review published: 5 comments, vote: Approved." and **Done**. The control
leaves the top bar. The threads and the pull request are read again.

**Two tabs.** Only one tab publishes at a time. The other says "This review is being
published in another tab." A comment added, edited or removed in one tab shows in the other
without a reload.

## Current state

All paths are under `apps/web/src/features/` unless they start with `packages/` or `apps/`.

- `pr-review/review-controller.tsx`: every thread write, one TanStack Query mutation each,
  `retry: false`. One controller per view: the Files view (`pr-files/components/files-view.tsx:257-263`)
  and the Overview (`pr-overview/components/overview-view.tsx:85-92`) each call
  `useReviewController`. There is **no controller on the Conflicts tab**, so the pending store
  and the publisher must live above the views.
  - `submitComposer(entry, text)` (lines 413-450) builds the thread context from the
    comparison on screen and posts:
    ```ts
    const threadComparison = {
      iteration: comparison.iteration,
      ...(comparison.since > 0 ? { baseIteration: comparison.since } : {}),
    }
    const context = anchor.kind === 'file'
      ? toThreadContext({ file, comparison: threadComparison })
      : toThreadContext({ file, comparison: threadComparison, side: anchor.side,
          startLine: anchor.startLine, endLine: anchor.endLine,
          endLineLength: latest.current.input.lineText(anchor.path, anchor.side, anchor.endLine)?.length ?? 0 })
    ```
  - `reply(thread, text, options)` (lines 471-485) posts with
    `parentCommentId: thread.comments[0]?.id ?? 1` (line 287).
  - Unsent text is a **draft** in `sessionStorage` (`createDraftStore(sessionStorageOrNull(), …)`,
    lines 166-175). Drafts are not pending comments and keep working as they do.
- `pr-files/thread-anchors.ts:148-176` `toThreadContext` is the one owner of how a selection
  becomes a request. Its result is what Azure DevOps receives:
  ```ts
  export interface NewThreadContext {
    threadContext: ThreadFileContext            // filePath + left/right start and end {line, offset}
    pullRequestThreadContext: NewThreadPullRequestContext
  }
  // pullRequestThreadContext: { changeTrackingId: file.changeTrackingId,
  //   iterationContext: { firstComparingIteration: comparison.baseIteration ?? comparison.iteration,
  //                       secondComparingIteration: comparison.iteration } }
  ```
  `{ N, N }` for all changes was checked live by Plan 006; `{ k, N }` is "since update k".
- `pr-review/anchors.ts:19-22`: a draft key holds only
  `new|line|{since}|{side}|{startLine}|{endLine}|{path}`. **That is not enough for a pending
  comment.** After a push the latest update, the file's `changeTrackingId` in the change set on
  screen, and the text of the end line can all differ, so the request cannot be rebuilt later.
  A pending comment must store the whole `NewThreadContext` built at the time of writing.
- `packages/azure-devops/src/threads.ts`: `createThread` (386-415) posts
  `{ comments: [{ parentCommentId: 0, content, commentType: 1 }], status, threadContext?, pullRequestThreadContext? }`;
  without the two contexts it is a pull-request-level thread. `replyToThread` (425-436) posts
  `{ content, parentCommentId, commentType: 1 }`. `listThreads` (154-170) takes optional
  `iteration` / `baseIteration`; without them positions are untracked (this is what the
  Overview reads: `pr-overview/queries.ts:37-42`). `MAX_THREAD_COMMENTS = 500` (289).
- `packages/azure-devops/src/reviewers.ts:37` `setVote`: `PUT …/reviewers/{reviewerId}` with
  `{ vote }`. `VOTES`: approved 10, approvedWithSuggestions 5, none 0, waitingForAuthor −5,
  rejected −10.
- `packages/azure-devops/src/client.ts:99`: `const attempts = method === 'GET' ? MAX_ATTEMPTS : 1`.
  Writes are never retried. A failed `fetch` becomes `AzureDevOpsError('network', …)` (139-147);
  an aborted signal rethrows the signal's reason, which is **not** an `AzureDevOpsError`.
  Error kinds (`errors.ts`): `unauthorized | forbidden | not-found | rate-limited | network | unexpected`.
  A `network` error can also be a refusal: Azure DevOps sometimes answers 401 without CORS
  headers, and the browser reports that as a network failure
  (`apps/web/e2e/support/mock-azure-devops.ts`, `refuseResolutionsWithoutCors`).
- `pr-review/write-errors.ts` `describeWriteError(error, { repository, method })` returns
  `{ kind: 'sign-in' }` or `{ kind: 'message', message }`. Use it for every reason shown.
- `pr-review/components/composer.tsx`: one optional `secondary?: ComposerAction` (line 45,
  rendered 348-357). Its key handler sends on Enter with Cmd or Ctrl **whatever Shift is**
  (172-176):
  ```ts
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault(); event.stopPropagation()
    if (!confirming) send(onSubmit)
  }
  ```
  No other shortcut uses Enter: the Markdown shortcuts are B, I, Shift+X, Shift+., E, K,
  Shift+8, Shift+7, G (`components/markdown-toolbar.tsx`), and `continueList` handles plain
  Enter only (207-220). So `Cmd/Ctrl+Shift+Enter` is free.
- `pr-review/components/thread-card.tsx`: `ThreadFooter` (327-440) renders the reply composer
  with `secondary` = "Reply & resolve" when the thread is not resolved (355-362).
  `OwnCommentActions` (245-324) is the inline delete confirmation to copy.
- `pr-review/thread-cache.ts`: `addThread`, `appendComment` put a published thread or comment
  into a cached list.
- `pr-files/diff-items.ts:53-62` `DiffAnnotation` = `threads | composer | file`; "Renderers
  switch on `kind` and ignore kinds they do not know." Composers go first (295-309) because
  "CodeView keys annotations by position". `pr-files/use-diff-items.ts:186-197` builds a
  signature per file; an item is rebuilt only when the signature changes, so pending comments
  must be part of it. `pr-files/components/annotations.tsx` renders each kind; off-diff
  threads go in the `file` annotation.
- `pr-files/components/files-view.tsx`: `goToThread` (419-473) collects `n`/`p` targets and
  shows how to scroll to a line (`handle.current?.scrollTo({ type: 'line', id, lineNumber, side, align: 'center' })`).
  `pr-files/files-search.ts` validates the Files tab's search params (`since`, `panel`); there
  is no "go to this line" param today.
- `pull-request/pull-request-layout.tsx`: `PullRequestPages` (212-266) wraps every tab in
  `MergeProvider`, keyed by repository id and pull request id; the signed-in user is loaded
  before it renders (`PullRequestGate`, 121-155). `PullRequestTopBar` (279-352) is used by all
  four pages; its right cluster (335-349) holds the quick switcher, the Azure DevOps link,
  `VoteControl` (only when `pullRequest.status === 'active'`) and the merge button.
- `pr-review/components/vote-control.tsx:41-81`: the vote mutation updates
  `pullRequestKeys.detail(location)` with `withVote` (`pr-review/votes.ts`).
- Stores to model on: `pr-files/viewed-store.ts` (localStorage, `KeyValueStorage`,
  `subscribe` + `revision` for `useSyncExternalStore`, key
  `azdiffs:viewed:{org}:{repositoryId}:{pullRequestId}`) and `pr-review/drafts.ts` (never
  throws). **No store listens to the `storage` event today**; this plan adds the first.
- Dialog to reuse: `pr-merge/components/modal.tsx` `Modal` (native `<dialog>`, `trapTab` from
  `components/focus-trap.ts`, Esc closes unless `busy`), used by
  `pr-merge/components/completion-dialog.tsx` (radio group, `role="alert"` lines) and
  `pr-review/components/apply-suggestion-dialog.tsx`.
- Messages: `apps/web/src/i18n/messages/review.tsx` holds `en`, `ptBR: Translation<typeof en>`
  (line 172) and `es` (line 324). The `Translation` type makes a missing key a type error.
- `.factory/design/DESIGN.md`: 10px cards, 13px dense text, pills with their word, tokens not
  literal colors, "Color never carries meaning alone", one `PRIMARY_BUTTON` per place, dialogs
  16px/600 titles, and "Inside virtualized components (tree, diff) change colors only, never
  sizes" (annotation heights are measured by the diff engine; a pending card must be an
  annotation like a thread card, not an overlay).
- Tests to model on: `pr-review/review.test.ts` (bun:test, `memoryStorage()`, hand-written
  fixtures), `apps/web/e2e/review.spec.ts` (helpers `open`, `commentOnLine`, `threadWrites`;
  "no write may be sent twice"), `apps/web/e2e/support/mock-azure-devops.ts`
  (`scenario.failWrites = { status, times }`, `writeDelayMs`, `mock.writes`,
  `scenario.files.iterations = 2 | 3` to simulate a push).

### Azure DevOps facts

- A thread posted with an iteration context older than the latest update is what the Azure
  DevOps web interface sends when a reviewer comments while looking at an earlier update.
  **Not verified in this session.** The live check in Step 7 covers it.
- Thread ids and comment ids are assigned by Azure DevOps. This plan does not assume they
  increase; it compares against the full set read before publishing.

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install | `bun install` | exit 0 |
| Typecheck | `bun run typecheck` | no errors (a missing translation key fails here) |
| Lint | `bun run lint` | exit 0 (`bun run lint:fix` formats) |
| Unit tests | `bun run test` | all pass |
| One unit file | `cd apps/web && bun test src/features/pr-review/pending-review.test.ts` | all pass |
| Browser tests | `bun run e2e` | all pass (builds the e2e bundle first) |
| One spec, after `bun run e2e` built once | `cd apps/web && bunx playwright test e2e/pending-review.spec.ts` | all pass |
| Live check (owner only) | `AZDO_ONLY=review AZDO_ALLOW_WRITES=1 AZDO_PR_URL=<scratch url> bun run --filter @azdiffs/azure-devops live-check` | NOT RUN without the owner's approval and a scratch pull request with at least two updates |

## Implementation rules relevant to this plan

- **One store, above the views.** `pr-review/pending-store.ts` (pure, no React): the only
  owner of the stored shape. A provider in `PullRequestPages` creates it per pull request for
  the signed-in user and shares it through context, so the top bar, the Files view, the
  Overview and the Conflicts tab see the same review. Do not keep a second copy in a
  controller or in the query cache.
- **Stored shape** (version it; unknown versions and malformed entries are ignored, never
  thrown on; validate by hand as `viewed-store.ts` does):
  ```ts
  // localStorage key: azdiffs:pending-review:{organization lower-case}:{repositoryId lower-case}:{pullRequestId}
  interface StoredReview { version: 1; comments: PendingComment[] }
  interface PendingBase {
    id: string            // crypto.randomUUID()
    authorId: string      // the signed-in user's id; other users' entries stay stored and hidden
    content: string       // trimmed, as an immediate post would send it
    createdAt: string     // ISO
    /** Set just before the request leaves; cleared on a refusal; the entry is removed on success. */
    sending?: { startedAt: string; knownThreadIds?: number[]; knownCommentIds?: number[] }
  }
  interface PendingThread extends PendingBase {
    kind: 'thread'
    anchor: ComposerAnchor                 // for display (pr-review/anchors.ts)
    comparison: { iteration: number; since: number }   // the comparison on screen when written
    context: NewThreadContext              // the exact request context, from toThreadContext
  }
  interface PendingReply extends PendingBase {
    kind: 'reply'
    threadId: number
    parentCommentId: number                // thread.comments[0]?.id ?? 1, as reply() uses today
    /** For the dialog on tabs where threads are not loaded. `path` null: a pull-request-level thread. */
    where: { path: string | null; side: DiffSide | null; startLine: number | null; endLine: number | null; author: string }
  }
  /** The dialog's overall comment: at most one per author; published as a thread without contexts. */
  interface PendingOverall extends PendingBase { kind: 'overall' }
  type PendingComment = PendingThread | PendingReply | PendingOverall
  ```
  The overall comment is a stored entry so that the mark written before a request, and the
  check for the unknown case, work for it exactly as for the others. An overall entry whose
  text becomes empty is removed.
- **Build the context once, when the comment is written**, with the same code
  `submitComposer` uses today. Extract that block of `review-controller.tsx:416-437` into one
  function used by both paths, so "post at once" and "add to review" cannot drift apart. The
  publisher sends `context` unchanged. Never rebuild it from the screen at publish time.
- **Storage failures are not silent here.** `drafts.ts` falls back to memory quietly; a
  pending review must not. The store exposes `persisted: boolean` (false after a failed
  write) for the warning and the `beforeunload` prompt. It still never throws.
- **`storage` event**: on an event for this key, reload from storage and notify subscribers.
  Before every change, read storage again and apply the change to the fresh list (a tab must
  not overwrite another tab's additions with a stale copy).
- **The publisher is a pure async function** in `pr-review/publish-review.ts`, with every
  effect injected (list threads, create thread, reply, set vote, mark sending, remove,
  clear mark, now). No React, no query client inside. It returns a result the dialog renders.
  It owns: the order, the pre-flight, the three outcomes, and the match for the unknown case.
  - Refused (definitive) = `isSessionError(error)`, or an `AzureDevOpsError` of kind
    `unauthorized`, `forbidden`, `not-found`, `rate-limited`, or `unexpected` with an HTTP
    status of 400 or more. **Everything else is unknown**: kind `network`, an abort or
    timeout, a non-`AzureDevOpsError`, and `unexpected` without such a status (for example a
    2xx answer that failed validation: the comment exists).
  - Write the `sending` mark to storage **before** the request, with the ids read at the
    start (`knownThreadIds` for a thread, the thread's `knownCommentIds` for a reply).
  - Each write gets `AbortSignal.timeout(30_000)` through the scope's `signal`.
  - Match for the unknown case: thread id not in `knownThreadIds`, not deleted, first
    comment's `author.id` equal to the user's (case-insensitive, as `sameId` does), first
    comment's `content` equal to the stored `content`, and `threadContext?.filePath` equal to
    the stored one (both null for the overall comment). For a reply: in thread `threadId`, a
    comment id not in `knownCommentIds`, same author, same content, not deleted. Do not
    compare positions.
- **One publisher at a time**: wrap the run in
  `navigator.locks.request('azdiffs:publish:' + storageKey, { ifAvailable: true }, …)`. When
  the lock is not granted, publish nothing and show the other-tab message. When
  `navigator.locks` is missing, treat a `sending` mark younger than 60 seconds as another
  tab's run. A `sending` mark with no run holding the lock (or older than 60 seconds) is an
  interrupted run: the unknown case.
- **Writes go through the package functions directly** (`createThread`, `replyToThread`,
  `setVote` with `clientFor(scope.organization)`), not through a view's mutations: the dialog
  also opens on tabs with no controller. After each confirmed comment, put the answer into
  every cached thread list with
  `queryClient.setQueriesData({ queryKey: filesKeys.allThreads(scope) }, …)` and `addThread` /
  `appendComment`, so the published comment replaces the pending card without a gap. When the
  run ends (any outcome) invalidate `filesKeys.allThreads(scope)` once. After a confirmed
  vote, update `pullRequestKeys.detail(location)` with `withVote`, as `vote-control.tsx` does.
- **Never retry, never send twice.** No `retry` option, no loop around a request. The only
  repeat is the reviewer pressing Publish again.
- **Composer**: replace `secondary?: ComposerAction` with a list (`secondaryActions`), and
  add an optional `alternate` handler for `Cmd/Ctrl+Shift+Enter`. Without `alternate`, Shift
  changes nothing (today's behaviour). The hint line takes its text from the caller. The
  composer stays free of review knowledge: callers pass labels and handlers.
- **Rendering in the diff**: add `{ kind: 'pending'; comments: PendingThread[] }` to
  `DiffAnnotation`, placed after composers and before threads at the same position, and a
  `pending` list on the `file` annotation for the off-diff case. Add the pending comments'
  ids and content lengths to the item signature in `use-diff-items.ts`. Pending replies are
  rendered by `ThreadCard` itself (they need no annotation), so add the thread's pending
  replies to `threadSignature`'s input or read them inside the card from the store.
- **Reading the store in components**: `useSyncExternalStore(store.subscribe, store.revision)`
  as `files-view.tsx:242` does for viewed marks.
- **Accessibility**: the dialog is the existing `Modal` (focus stays inside, Esc closes unless
  publishing, focus returns to the Finish review button). The vote is one `radiogroup` with a
  visible label. Progress and results are announced: the progress line is `aria-live="polite"`,
  failures are `role="alert"`. The Unpublished pill is text, not color alone. Every row action
  has a name that includes its target (`Remove comment on line 30 of retry.ts`). Remove and
  Discard confirmations move focus to the confirming button and return it on cancel, as
  `OwnCommentActions` does. The top-bar control is a button whose name includes the count.
- **Design**: follow `.factory/design/DESIGN.md`. The pending card is a thread-style card
  (10px radius, 13px text) with a dashed `border-strong` outline and the pill in `muted`; no
  new color token. The top-bar control is a `SECONDARY_BUTTON` with `Count`; Publish review
  is the dialog's one `PRIMARY_BUTTON`; Discard is `DANGER_BUTTON` only inside its
  confirmation. Add one "Pending review" entry to DESIGN.md's Components list.
- **Messages**: every new string goes in `apps/web/src/i18n/messages/review.tsx` under a new
  `pending` group, in `en`, `ptBR` and `es`. Follow the file's pattern (functions for counts
  and plurals). Brazilian Portuguese and Spanish must read as written by a native speaker,
  not word for word: "Unpublished" → "Não publicado" / "Sin publicar"; "Finish review" →
  "Concluir revisão" / "Finalizar revisión".
- Every Azure DevOps string shown (file paths, author names) is rendered as text by React;
  comment bodies go through the existing `Markdown` component only.

### New strings (English; wording may be tightened, meaning may not change)

| Key (under `review.pending`) | Text |
| --- | --- |
| `mark` / `markTitle` | `Unpublished` / `Only you can see this comment, in this browser, until you publish your review.` |
| `startReview` / `addToReview` | `Start a review` / `Add to review` |
| `commentNow` / `replyNow` | `Comment now` / `Reply now` |
| `hintStart(send, review)` | `{send} to send · {review} to start a review · Esc to cancel` |
| `hintInReview(add, now)` | `{add} to add to your review · {now} to send now · Esc to cancel` |
| `edit` / `editLabel` / `save` | `Edit` / `Edit unpublished comment` / `Save` |
| `remove` / `removeQuestion` | `Remove` / `Remove this comment from your review?` |
| `writtenOn(update, where)` | `Written on update {update}, {where}` (`where`: `line 30`, `lines 30–32`, with ` (old version)`) |
| `notSaved` | `This browser could not save your unpublished comments. Publish them before you close this tab.` |
| `finish` / `finishName(count)` | `Finish review` / `Finish review: {count} unpublished comment(s)` |
| `dialog.title` | `Finish your review` |
| `dialog.intro(count)` | `{count} comment(s) are not published yet. Only you can see them, in this browser.` |
| `dialog.olderUpdates(count, latest)` | `{count} of them were written before update {latest} was pushed. Each is published on the update it was written on.` |
| `dialog.fileComment` / `dialog.replyTo(author)` / `dialog.discussion` | `File comment` / `Reply to {author}` / `Pull request discussion` |
| `dialog.goTo(target)` / `dialog.removeNamed(target)` | `Go to comment on {target}` / `Remove comment on {target}` |
| `dialog.overall` / `dialog.overallPlaceholder` | `Overall comment (optional)` / `Posted as a comment on the pull request (Markdown)` |
| `dialog.vote` / `dialog.keepVote(state)` | `Vote` / `Do not change my vote ({state})` |
| `dialog.publish` / `dialog.publishing(done, total)` | `Publish review` / `Publishing {done} of {total}…` |
| `dialog.discard` / `dialog.discardQuestion(count)` / `dialog.discardConfirm` / `dialog.keep` | `Discard review` / `Delete {count} unpublished comment(s)? This cannot be undone.` / `Discard` / `Keep` |
| `dialog.close` / `dialog.done` | `Close` / `Done` |
| `dialog.published(count, vote)` | `Review published: {count} comment(s).` / with a vote: `Review published: {count} comment(s), vote: {vote}.` |
| `dialog.partial(published, total, remaining)` | `{published} of {total} comments were published. {remaining} are still unpublished.` |
| `dialog.signIn` | `Azure DevOps did not accept the sign-in, so nothing more was published. Reload to sign in again.` |
| `dialog.voteFailed(count)` / `dialog.voteAgain` | `All {count} comments were published. Your vote was not saved.` / `Try the vote again` |
| `dialog.maybePublished` | `The connection failed while one comment was being sent, so it may already be published.` |
| `dialog.checking` / `dialog.checkAgain` / `dialog.checkFailed` | `Checking Azure DevOps…` / `Check again` / `Could not check. Try again when Azure DevOps is reachable.` |
| `dialog.wasPublished` | `Azure DevOps has it. It is published.` |
| `dialog.notFound` | `Azure DevOps does not show it. Publish again to send it. If Azure DevOps received it late, it appears twice and you can delete one.` |
| `dialog.threadGone` / `dialog.threadFull` | `The thread was deleted. Remove this reply to publish the rest.` / `The thread has reached 500 comments. Remove this reply to publish the rest.` |
| `dialog.readFailed` | `Could not read the pull request's comments, so nothing was sent.` (followed by the reason) |
| `dialog.otherTab` | `This review is being published in another tab.` |

The reason after a refusal is `describeWriteError(...)`'s message, unchanged. Its texts say
"Your text is kept", which stays true.

## Scope

**In scope**:

- `apps/web/src/features/pr-review/pending-store.ts` (create), `publish-review.ts` (create),
  `pending-review.tsx` (create: provider, context hook), `pending-review.test.ts` (create).
- `apps/web/src/features/pr-review/components/pending-comment.tsx` (create: the card, the
  reply row, edit and remove), `components/finish-review.tsx` (create: top-bar control and dialog).
- `apps/web/src/features/pr-review/review-controller.tsx` (shared context builder; queue a
  new thread and a reply), `anchors.ts` (a draft key for editing a pending comment),
  `components/composer.tsx`, `components/new-thread-composer.tsx`, `components/thread-card.tsx`.
- `apps/web/src/features/pr-files/diff-items.ts`, `use-diff-items.ts`,
  `components/annotations.tsx`, `components/files-view.tsx` (pending annotations, `n`/`p`
  targets, the go-to param), `files-search.ts` (one new param, for example `focus=<pending id>`).
- `apps/web/src/features/pull-request/pull-request-layout.tsx` (provider in
  `PullRequestPages`, control in `PullRequestTopBar`), `links.tsx` (a Files link with
  `since` and the go-to param).
- `apps/web/src/i18n/messages/review.tsx` (three languages). Existing tests that enumerate
  message keys or shortcuts (`i18n.test.ts`, `e2e/i18n.spec.ts`) if they need the new keys.
- `apps/web/e2e/pending-review.spec.ts` (create), `apps/web/e2e/support/mock-azure-devops.ts`
  (see Test plan), `apps/web/e2e/review.spec.ts` only if a changed label breaks a locator.
- `packages/azure-devops/scripts/live-check.ts` (one guarded mode, Step 7).
- `docs/reviewing.md`, `README.md` (feature list and keyboard table), `.factory/design/DESIGN.md`
  (one Components entry).
- `.factory/plans/README.md` (this plan's row only).

**Out of scope** (do not touch, even though they look related):

- `packages/azure-devops/src/threads.ts`, `reviewers.ts`, `client.ts`: the write functions and
  the no-retry rule stay as they are. No new endpoint is needed.
- The header's `VoteControl`: it keeps casting a vote at once.
- The Overview's `PullRequestComposer` (`overview-view.tsx:519`): always posts at once.
- Pending status changes, pending edits of published comments, pending deletes.
- Commit diffs (`source.kind === 'commit'`): read-only, no composers, so no pending comments.
- The inbox, the terminal picker, the browser extension.
- Any server-side change in `apps/cli`: the local server must not see comment text.
- `sessionStorage` drafts (`drafts.ts`): unchanged behaviour.

## Git workflow

Work on the current branch. Do not commit, push or open a pull request unless the operator
says so. Recent commit messages are one imperative sentence
("Add Copilot summaries and polish review navigation").

## Steps

### Step 1: Pending store

`pending-store.ts`: the types above, `pendingStorageKey(scope)`, `createPendingStore(storage,
scope, authorId)` with `list()`, `add`, `update(id, content)`, `remove(id)`, `clear()`,
`setOverall(content)`, `markSending`, `clearSending`, `reload()`, `persisted`, `revision()`,
`subscribe`. Changes re-read storage first. Entries of other authors are kept and not listed.

**Evidence**: unit tests of Step 6 for the store pass.

### Step 2: Publisher

`publish-review.ts`: `orderPending(items)`, `preflight(items, threads)`,
`findPublished(item, threads, userId)`, `isRefusal(error)`, and
`publishReview({ items, vote, io })` (the overall comment is one of `items`) returning
`{ published: number; total: number; stopped: null | { kind: 'refused' | 'unknown' | 'blocked' | 'read-failed'; error?: unknown; itemId?: string }; vote: 'not-requested' | 'saved' | 'failed' | 'skipped'; voteError?: unknown }`.
Also `resolveUnknown(item, io)` for the check.

**Evidence**: unit tests of Step 6 for the publisher pass.

### Step 3: Provider, composer actions, queueing

Provider in `PullRequestPages` (keyed like `MergeProvider`), with the `storage` listener and
the interrupted-run check on load. Composer: `secondaryActions`, `alternate`, caller-supplied
hint. `new-thread-composer.tsx` and `ThreadFooter` choose labels and handlers from "review in
progress". The controller gains `queueComposer(entry, text)` and `queueReply(thread, text)`:
build the context with the shared function, add to the store, clear the draft, close the
composer or reply box.

**Evidence**: with the dev server (`bun run dev`), "Start a review" on a line makes no
request (Network panel) and the card appears; a reload keeps it.

### Step 4: Pending comments in place

The `pending` annotation and its renderer, the off-diff note, pending replies in the thread
card, edit and remove, the storage warning, `n`/`p`, the item signature.

### Step 5: Finish review

Top-bar control, dialog, pre-flight, publishing with progress, the three outcomes, the check,
the vote, discard, go to comment, the lock. Cache updates and invalidation as in the rules.

### Step 6: Tests

See "Test plan".

### Step 7: Documentation and the guarded live check

- `docs/reviewing.md`: a section "Reviewing in one go" after "Writing comments and
  suggestions": what is stored and where, the order, what happens on a failure, the residual
  duplicate risk in one plain sentence, and that a push does not move a pending comment.
- `README.md`: one bullet under Review; in the keyboard table change the `Cmd/Ctrl+Enter` row
  to "Send a comment (or add it to your review)" and add `Cmd/Ctrl+Shift+Enter` "Start a
  review, or send one comment now".
- `live-check.ts`: mode `AZDO_ONLY=review`, refusing (exit 2, nothing sent) without
  `AZDO_ALLOW_WRITES=1`, for an inactive pull request, or for a pull request with fewer than
  two updates. It creates one line thread with the iteration context `{ N−1, N−1 }` on a file
  changed in update N−1, reads it back with `$iteration=N`, and prints the sent and the
  tracked positions and whether the thread ids it saw are in rising order. It never prints
  paths' contents or tokens. Model it on the existing `write` mode. Do not run it; record it
  as NOT RUN.

## Test plan

**Unit** (`apps/web/src/features/pr-review/pending-review.test.ts`, modelled on
`review.test.ts`: bun:test, `memoryStorage()`, hand-written fixtures, no real names):

- Store: add, edit, remove, clear; a new store on the same storage lists the same comments
  (reload); isolated per pull request; another author's entries are kept and not listed;
  corrupt JSON, a wrong `version` and a malformed entry never throw and do not hide valid
  entries; a storage that throws on `setItem` sets `persisted` false and keeps the comment in
  memory; a change made after another store wrote to the same storage keeps both comments.
- Order: files by path, file comment before line comments, by end line, old side first,
  thread before reply, replies to pull-request-level threads last.
- Publisher, with fake `io` that records calls:
  - five comments and an overall comment, all confirmed: six writes in order (the overall
    comment last, with no thread context), each entry removed after its own answer, then the
    vote; result `published: 6`, vote `saved`.
  - an unknown outcome on the overall comment is marked and checked like any other (matched
    by a new thread with no file path).
  - the third of five is refused (403): exactly three writes, two removed, three left, no
    overall comment, no vote; result `refused`.
  - the third fails with `network`: stops, the third carries the `sending` mark, no fourth
    write. `resolveUnknown` with a thread list that holds the new thread removes it; with a
    list that does not, it clears the mark and keeps the comment.
  - an abort (non-`AzureDevOpsError`) and `unexpected` without a status count as unknown;
    `rate-limited`, `not-found` and a session error count as refused.
  - the match ignores a thread with the same text that is in `knownThreadIds`, and one by
    another author.
  - pre-flight: a reply to a deleted thread, and to a thread with 500 comments, block the run
    with zero writes; a failed first read sends nothing.
  - the vote is not sent when a comment was refused; a failed vote reports `failed` with all
    comments published; "do not change" sends no vote request.
  - the thread context sent equals the stored one byte for byte (`toEqual`), including an
    iteration context older than the latest update.

**Browser** (`apps/web/e2e/pending-review.spec.ts`, modelled on `review.spec.ts`; reuse its
helpers by copying the small ones or exporting them from a support file). Add to the mock
scenario: `failWrites.after?: number` (let that many writes through first) and
`abortWrites: { apply: boolean; times: number; after?: number } | null` (abort the route, with
or without applying the write first). Cases:

1. Start a review on a line with `Control+Shift+Enter`: no request, the card with
   "Unpublished" under line N, "Finish review 1" in the top bar. The composer of the next
   comment shows "Add to review" as its primary action and `Control+Enter` queues it.
2. A pending reply on the fixture thread, a file comment, a range and an old-side comment;
   publish all with "Approve": the POSTs arrive in file and line order, each body equals what
   an immediate post sends for that anchor (compare with the bodies asserted in
   `review.spec.ts`), the vote `PUT` is last, each write is sent once, the cards become
   published threads, the control disappears.
3. Failure on the 3rd of 5 (`failWrites = { status: 500, times: 1, after: 2 }`): "2 of 5
   comments were published. 3 are still unpublished.", exactly three POSTs, no vote request;
   Publish again sends the remaining three and then the vote.
4. Unknown, applied (`abortWrites = { apply: true, times: 1 }`): "may already be published",
   then "It is published"; the comment is not sent again; total POSTs for it: one.
5. Unknown, not applied (`apply: false`): "Azure DevOps does not show it…"; Publish again
   sends it once more; the thread exists once.
6. A reload keeps the pending comments and the overall comment's text. A second page of the
   same browser context shows a comment added in the first without a reload, and removing it
   in the second removes it in the first. While the first page publishes (`writeDelayMs`),
   Publish in the second says "This review is being published in another tab." and sends nothing.
7. Push while reviewing: write a pending comment at 2 updates, set
   `azureDevOps.scenario.files.iterations = 3`, reload: the comment shows at the top of its
   file with "Written on update 2, line N"; the dialog says "1 of them was written before
   update 3 was pushed"; publishing sends `iterationContext { 2, 2 }` (or `{ 1, 2 }` when
   written under "since update 1").
8. Discard review: confirmation, then no card, no control, and no request at all.
9. "Do not change my vote" (default): no `reviewers` request. The vote is sent only after
   the last comment's answer (use `writeDelayMs` and assert the order in `mock.writes`).
10. A reply to a thread deleted meanwhile (delete it in `azureDevOps.state.threads` after
    queueing): Publish is disabled with "The thread was deleted…", zero writes; removing the
    reply enables Publish.
11. Keyboard and focus: the dialog traps Tab, Esc closes it and focus returns to the
    control; Esc does nothing while publishing.
12. With no review in progress, `Control+Enter` still posts at once (the existing
    `review.spec.ts` tests stay green unchanged, apart from locators for renamed buttons).
13. One screenshot of the Files view with a pending card, and one of the dialog, in the
    `screenshots` group pattern of `review.spec.ts` (written only when `AZDIFFS_SHOTS` is
    set). Open the dialog once in Portuguese and once in Spanish and assert its title and
    the Publish button's name (see `e2e/i18n.spec.ts` for how a spec sets the language).

**Gates**: `bun run typecheck && bun run lint && bun run test && bun run e2e`. Run the new
spec three times in a row (`--repeat-each 3`) to catch timing faults in the storage and lock
paths.

## Done criteria

- [ ] With no review in progress, every existing comment flow behaves as before; the existing
      `review.spec.ts`, `suggestions.spec.ts` and `overview.spec.ts` pass.
- [ ] "Start a review" / "Add to review" send no request; the comment shows in place with
      "Unpublished", survives a reload and a browser restart, and appears in a second tab.
- [ ] Publishing sends each comment exactly once, in the documented order, the vote last and
      only after every comment was confirmed (asserted on `mock.writes`).
- [ ] A refusal on comment k leaves comments k…n pending, says how many were published and
      how many remain, and sends nothing further (unit and browser tests).
- [ ] The unknown case never resends by itself; both sub-cases (applied, not applied) pass.
- [ ] A comment written on an older update is sent with the stored context unchanged.
- [ ] `git grep -n "retry" apps/web/src/features/pr-review/publish-review.ts` finds no retry
      logic; `git diff 8a4f00e -- packages/azure-devops/src` is empty.
- [ ] `en`, `ptBR` and `es` hold every new key (`bun run typecheck` exits 0).
- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run e2e` exit 0; the new spec
      passes three times in a row.
- [ ] `docs/reviewing.md`, `README.md` and `DESIGN.md` describe the feature, including the
      duplicate risk.
- [ ] Only in-scope files changed (`git status --short`).
- [ ] The plan's row in `.factory/plans/README.md` is updated; the live check is reported as
      run or NOT RUN.

## STOP conditions

Pause and report (continue independent in-scope work) when:

- **The store cannot be shared above the views** without moving thread data or the review
  controller out of the Files view and the Overview (a refactor larger than this plan). Report
  what blocks it; do not ship a Finish review control that exists on some tabs only.
- **Exactly-once cannot be shown in tests**: any test observes the same comment posted twice
  without the reviewer pressing Publish again, and the cause is not a test fault.
- **The match for the unknown case needs data Azure DevOps does not return** (for example the
  thread list omits a just-created thread, or `author.id` differs from the signed-in user's
  id in form). Do not replace the check with a timer or with "assume it failed". Ship the
  unknown case as "check in Azure DevOps, then choose: it is there / it is not there" and
  report it.
- **Cross-tab publishing cannot be made exclusive** in a supported browser (no Web Locks and
  the fallback is not reliable). Report before weakening the rule.
- **The owner's live check shows that Azure DevOps refuses or misplaces a thread posted with
  an older iteration context.** Then decision 5 does not hold: do not guess a fix (for
  example re-anchoring to the latest update); report the read-back positions.
- Keeping "Reply & resolve" next to two more actions cannot be made usable at the composer's
  minimum width within DESIGN.md's rules. Report with a screenshot instead of dropping an action.

A changed excerpt or one failing check is a reason to look and adapt, not to stop.

## Maintenance notes

- If the diff ever gets an "ignore whitespace" option that hides hunks (roadmap A3, planned as Plan 015),
  a pending comment's line may not be rendered: it must then fall back to the top-of-file
  note, exactly as threads outside the rendered lines do. The stored context is never affected.
- Applying several suggestions at once (roadmap A5) and team-assigned reviews (planned as Plan 014) do
  not touch this code. An inbox badge "review in progress" can read the storage keys of this
  plan (`azdiffs:pending-review:…`); it was left out to keep this plan to one page of the app.
- A reviewer should scrutinize: `publish-review.ts` (the refused / unknown split, the mark
  written before the request), that the composer still knows nothing about reviews, and that
  no code path builds a thread context at publish time.
- If Azure DevOps ever adds a draft-comment API, the store becomes a cache of it; the stored
  `context` is already the request body's context.
- The storage shape is versioned. A change to `PendingComment` needs a new `version` and a
  reader for the old one: reviewers may have comments stored for days.
