# Plan 008: Add a pull request inbox and let authors complete pull requests

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plans 007 and 004 are DONE:
> `packages/azure-devops` has `listPullRequestsForReviewer` and `toReviewQueue`
> (Plan 004, with its recorded answer on organization-wide listing), and from Plan 007 the Overview
> tab has a Merge rail section and a checks list built from policy evaluations, and
> `features/session` exposes the signed-in user's id per organization and the list of the user's organizations.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: HIGH (completing a pull request merges code and cannot be undone)
- **Depends on**: `.factory/plans/002-azure-devops-connection.md`, `.factory/plans/003-setup-and-saved-settings.md`, `.factory/plans/004-terminal-review-picker.md`, `.factory/plans/007-pull-request-overview.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

The terminal picker (Plan 004) lists reviews before the browser opens. Inside the
browser there is still no way to move between pull requests or see one's own. An
inbox ("to review" and "created by me") and a quick switcher add that, as in
Million Review. Completion closes the loop: an author who has approvals and passing
checks can merge without returning to Azure DevOps. Because merging is
irreversible, this plan is as much about guard rails as about the button.

## Current state

After Plans 001–007:

- Home `/` has a paste-a-URL box and the list of the user's organizations
  (`listOrganizations`, from the Accounts API; Entra sign-in only, and it can be empty).
- From Plan 003: saved settings on disk (`defaultOrganization`; per organization a
  default `project` or `null`, and a sign-in method, Azure CLI or PAT). The page
  cannot read them yet.
- Sign-in is per organization, Azure CLI token or PAT (`features/session`; the token response carries `method`); `useCurrentUser(organization)` gives `{ id, displayName }` per organization.
  What a user may do is decided by Azure DevOps permissions and, with a PAT, also by the token's scopes.
- The pull request layout has Overview, Files, Commits. Overview's side rail has a
  **Merge** section showing `mergeStatus`, and `features/pr-overview/checks.ts`
  maps policy evaluations to `Check[]` with `blocking` and `state`.
- `PullRequest` includes `status`, `isDraft`, `mergeStatus`, `lastMergeSourceCommit`,
  `repository { id, projectId }`, and `author`. It may not yet carry the
  auto-complete owner (`autoCompleteSetBy`) or `completionOptions`; add them to the
  domain type and schema in Step 1 if absent.
- The transport never retries non-GET requests.
- From Plan 004: `listPullRequests`, `listProjects`,
  `listPullRequestsForReviewer(client, userId)` (organization-wide or the capped
  per-project fallback, as recorded in Plan 004's Maintenance notes) and the pure
  `toReviewQueue(pullRequests, currentUserId)` in `packages/azure-devops`. The CLI's
  no-URL path shows a terminal picker whose last entry, and the `--web` flag, open
  the home page `/`.

### Azure DevOps facts (Microsoft Learn, REST 7.1)

**Listing pull requests**

`GET https://dev.azure.com/{organization}/{project}/_apis/git/pullrequests?api-version=7.1`
- `searchCriteria.status` (`active` default, `completed`, `abandoned`, `all`),
  `searchCriteria.reviewerId`, `searchCriteria.creatorId` (user id GUIDs),
  `searchCriteria.repositoryId`, `searchCriteria.targetRefName`,
  `searchCriteria.sourceRefName`, `$top`, `$skip`.
- The docs mark `{project}` as required here. Calling the same path without a
  project (`/{organization}/_apis/git/pullrequests`) for an organization-wide list is
  undocumented; Plan 004 recorded whether it works. Fallback: list projects with
  `GET https://dev.azure.com/{organization}/_apis/projects?$top=&api-version=7.1`
  and query each project.
- Results truncate `description` to 400 characters; do not use list results to render a description.
- `searchCriteria.reviewerId` matches pull requests where that identity is a
  reviewer. Reviews assigned only through a team are matched by the team's id, not the user's.
- Response is `{ value, count }` in samples (the client's envelope helper handles both forms).
- Each item includes `repository { name, project { name } }`, `reviewers[]` with votes, `isDraft`, `mergeStatus`, `creationDate`.

**Updating a pull request**

`PATCH https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/pullrequests/{pullRequestId}?api-version=7.1`
(requires permission to contribute to pull requests). Documented updatable properties: Status, Title,
Description, CompletionOptions, MergeOptions, `AutoCompleteSetBy.Id`, TargetRefName.
Other properties are ignored or rejected.

| Action | Body |
|---|---|
| Complete | `{ "status": "completed", "lastMergeSourceCommit": { "commitId": "<sha shown to the user>" }, "completionOptions": { … } }` |
| Set auto-complete | `{ "autoCompleteSetBy": { "id": "<current user id>" }, "completionOptions": { … } }` |
| Cancel auto-complete | `{ "autoCompleteSetBy": { "id": "00000000-0000-0000-0000-000000000000" } }` |
| Abandon | `{ "status": "abandoned" }` |
| Reactivate | `{ "status": "active" }` |

- `lastMergeSourceCommit` on completion is not in the documented updatable list but
  is the established way (used by Microsoft's own clients) to make completion fail
  if the source branch moved after the user last saw it. The cancel-auto-complete
  empty GUID is likewise established practice. **Confirm both with the live check.**
- `completionOptions` (`GitPullRequestCompletionOptions`): `mergeStrategy`
  (`noFastForward` default, `squash`, `rebase`, `rebaseMerge`), `deleteSourceBranch`,
  `mergeCommitMessage`, `transitionWorkItems`, `bypassPolicy`, `bypassReason`,
  `autoCompleteIgnoreConfigIds`. `squashMerge` is deprecated; do not send it.
- Completion is asynchronous. After the PATCH the pull request can stay `active`
  with `mergeStatus: queued`. Poll `getPullRequest` until `status` is `completed`, or
  `mergeStatus` is `conflicts`, `failure`, or `rejectedByPolicy`.
- Branch policy can restrict merge strategies. The policy configuration of type
  "Require a merge strategy" carries settings `allowNoFastForward`, `allowSquash`,
  `allowRebase`, `allowRebaseMerge` (visible in policy evaluations'
  `configuration.settings`; confirm the key names with the live check).
- Rate limit reminder: 200 TSTUs per identity per sliding 5 minutes; the browser cannot read `Retry-After`.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Live read check (uses the operator's `az login`) | `AZDO_PR_URL=… bun run --filter @azdiffs/azure-devops live-check` | redacted report, exit 0 |
| Live completion check (explicit operator approval + scratch repository only, see Step 5) | same, with `AZDO_ALLOW_WRITES=1 AZDO_ALLOW_COMPLETE=1` | redacted report, exit 0 |

## Product behavior

**Inbox**

- `/` shows the inbox for the saved organizations, grouped by organization, above
  the paste-a-URL box. `/{org}` shows one organization. Organizations and their
  default projects come from the saved settings, read through a new guarded,
  read-only endpoint `POST /api/settings` (same five conditions as `/api/token`;
  returns organization names, default projects, and sign-in methods, never
  credentials). A project filter per organization starts on the saved default and
  offers "All projects". With no saved organization, `/` shows the paste box alone.
- Two lists per organization, as tabs with counts:
  - **To review**: active pull requests where the user is a reviewer and not the
    author. Same contents and order as the terminal picker (`toReviewQueue`).
  - **Created by me**: the user's active pull requests, newest first.
- Row: title, `repository !id`, author (To review) or reviewer vote summary
  (Created by me), age, and badges for draft, conflicts, and the user's own vote.
  Rows link to the pull request overview.
- Filter box (title, repository, id). Lists refetch on focus and every 2 minutes while visible.
- Empty states are specific: "Nothing waiting for your review." / "You have no open pull requests."
- If organization-wide listing is unavailable and the fallback is used, cap the
  fan-out at 25 projects with at most 4 concurrent requests, and show "Showing the
  first 25 projects".
- `npx azdiffs --web`, and the "Open azdiffs in the browser" entry of the terminal
  picker, open this page.
- **Quick switcher** (`Cmd/Ctrl+K`, available everywhere): search inbox pull
  requests by title or id, or paste an Azure DevOps pull request URL to open it.

**Completing a pull request** (Merge section of the Overview rail; only for active, non-draft pull requests)

- Primary action is chosen from state:

  | State | Primary action | Secondary |
  |---|---|---|
  | No conflicts, no blocking check failing or pending | **Complete** | Set auto-complete, Abandon |
  | Blocking checks pending or failing | **Set auto-complete** | Abandon |
  | Conflicts | none (explain: resolve conflicts in the source branch) | Abandon |
  | Auto-complete already set | **Cancel auto-complete** (shows who set it) | Abandon |
  | Abandoned | **Reactivate** | — |
  | Completed | none (shows merged state) | — |

- Complete and Set auto-complete open a dialog:
  - Merge type: only strategies allowed by the branch's policy; if the policy is
    unknown, offer all four. Labels: Merge (no fast-forward), Squash commit, Rebase
    and fast-forward, Semi-linear merge.
  - "Delete {source branch} after merging" (default off; remember the last choice per repository).
  - "Complete linked work items after merging" (shown only when work items are linked; default off).
  - Commit message (prefilled `Merged PR {id}: {title}`), editable for merge and squash types.
  - A summary sentence: "Merge {source} into {target} with {type}." The confirm
    button repeats the verb: "Complete merge" / "Set auto-complete".
- After confirming Complete: the section shows "Completing…" and polls. Success →
  "Merged into {target}" and the header status updates. Failure → the reason from
  `mergeStatus` or the API message, with the pull request left as it was.
- If the source branch received a push since the page loaded, completion is refused
  by the service (stale `lastMergeSourceCommit`); the dialog closes with "New changes
  were pushed. Review them, then complete." and the pull request data refreshes.
- Abandon asks for confirmation. Reactivate does not.
- **Never offered**: bypassing policies. `bypassPolicy` is never sent.
- An account without permission gets the same read-only explanation as in Plan 006.

## Implementation rules relevant to this plan

- **Irreversible action discipline**: the complete mutation is sent at most once per
  confirmation (button disabled while pending; no automatic retry; no optimistic
  "completed" state). The dialog cannot be confirmed with Enter from outside the
  dialog. The `commitId` sent is the one the UI last displayed, never refetched at click time.
- Action selection is one pure function:
  `mergeActions({ pullRequest, checks, currentUserId }) → { primary, secondary[], explanation? }`.
  The table above is its specification and its test table.
- Allowed merge strategies come from one pure function over policy evaluations,
  returning all four when no merge-strategy policy is present.
- `completionOptions` is built in one place; it never contains `bypassPolicy`,
  `bypassReason`, `squashMerge`, or `triggeredByAutoComplete`.
- "To review" uses `listPullRequestsForReviewer` and `toReviewQueue` from Plan 004
  unchanged, so the terminal and the browser always show the same queue. "Created by
  me" adds one more listing call (`creatorId`) and a pure sort; put it next to them in the package.
- Client functions (`listPullRequests`, `listProjects`, `updatePullRequest` variants)
  parse responses at the boundary. Expose intent-level functions
  (`completePullRequest`, `setAutoComplete`, `cancelAutoComplete`, `abandonPullRequest`,
  `reactivatePullRequest`) rather than a generic patch.
- Polling stops on unmount, on terminal state, and after 2 minutes with a
  "Still completing — refresh to check" message.
- Dialogs trap focus, restore focus on close, and are fully keyboard operable.

## Scope

**In scope**:
- `packages/azure-devops/src/pull-requests.ts` ("created by me" listing, intent-level updates), schemas, tests, live-check additions
- `apps/web/src/features/inbox/**` (queries, classification, lists, quick switcher)
- `apps/cli/src/settings-endpoint.ts` (`POST /api/settings`, read-only, guarded) and its tests
- `apps/web/src/features/pr-merge/**` (`mergeActions`, allowed strategies, dialog, mutations, polling)
- Routes: `/` inbox section, `/{org}`; wiring into the Overview Merge section
- `apps/web/e2e/**` fixtures and specs
- `.factory/plans/README.md` (status row)

**Out of scope**:
- Creating pull requests; editing title, description, target branch; publishing or marking drafts.
- Resolving merge conflicts. Bypassing policies. Re-queuing builds.
- Team-assigned review discovery (needs group membership lookups).
- Notifications, unread tracking, cross-organization search.

## Git workflow

- Branch `factory/008-inbox-and-completion` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push or open a pull request unless instructed.

## Steps

### Step 1: Client functions and read-only live check

Add the "created by me" listing and the update functions. Extend `live-check.ts`
(read mode) to report the merge-strategy policy settings keys seen in evaluations.

### Step 2: Inbox

Queries (organization-wide or the capped per-project fallback), classification,
lists, filter, quick switcher, `/{org}` route.

### Step 3: Merge logic

`mergeActions`, allowed strategies, `completionOptions` builder, with table tests.

### Step 4: Merge UI

Rail actions, dialog, mutations, polling, stale-commit handling, abandon/reactivate.

### Step 5: Verification

Mocked browser tests are the main evidence.

The live completion check **merges a real pull request**. Run it only when the
operator has explicitly approved it and provided a scratch repository and pull
request created for this purpose. The script refuses unless both
`AZDO_ALLOW_WRITES=1` and `AZDO_ALLOW_COMPLETE=1` are set, prints the target
repository and pull request, and exits without acting if the pull request has
more than one reviewer or targets a branch named `main`, `master`, `develop`, or
`release/*` in a repository whose name does not contain `scratch` or `sandbox`.
It verifies: set and cancel auto-complete, completion with `lastMergeSourceCommit`,
and that a stale commit id is rejected. Without approval, report it as NOT RUN.

## Test plan

Unit:
- `mergeActions`: one case per row of the state table, plus draft, and the current user not being the author (actions still offered; Azure DevOps enforces permission).
- Allowed strategies: no policy → four; policy allowing only squash → one; malformed settings → four.
- `completionOptions` builder: forbidden keys never present; commit message only for merge and squash.
- Inbox: own pull requests excluded from To review; sort order; filter by title, repository, id.
- Client: exact PATCH body for each intent; list query parameter encoding; project fallback paging.

Browser (mocked Azure DevOps; assert request bodies and counts):
- Inbox shows both lists with counts for two organizations; a row opens the overview.
- Fallback mode with 30 projects queries 25, never more than 4 at once, and shows the notice.
- Quick switcher finds a pull request by title and opens a pasted URL.
- Complete happy path: dialog → confirm → one PATCH with `status: completed`, the displayed `commitId`, chosen strategy → polling → "Merged into {target}".
- Double-click on confirm sends exactly one request.
- Policy allowing only squash: the dialog offers only Squash commit.
- Blocking check pending: primary action is Set auto-complete; the PATCH carries `autoCompleteSetBy.id` = current user.
- Cancel auto-complete sends the empty GUID.
- Stale commit: service rejects → message shown, pull request refetched, nothing merged.
- `mergeStatus: conflicts`: no Complete action, explanation visible.
- Abandon (after confirmation) and Reactivate.
- No request in any test contains `bypassPolicy`.
- Account without permission (`403`): explanation shown, no crash.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] `/` and `/{org}` list "To review" and "Created by me" for connected organizations
- [ ] `Cmd/Ctrl+K` opens the quick switcher from any page
- [ ] An author can complete, set and cancel auto-complete, abandon, and reactivate, with the guard rails above
- [ ] `grep -rn "bypassPolicy" apps packages` matches only the test asserting its absence and the type definition, if any
- [ ] Live read check run or reported NOT RUN; live completion check run on an approved scratch repository or reported NOT RUN
- [ ] `.factory/plans/README.md` row for 008 updated

## STOP conditions

Pause and report when:

- The service does not honor `lastMergeSourceCommit` (a stale commit id still
  completes). Shipping completion without that guard is an owner decision.
- Any instruction, fixture, or environment would have the live completion check
  run against a repository that is not an operator-approved scratch repository.

Never run the live completion check without the explicit approval described in Step 5.

## Maintenance notes

- Team-assigned reviews need the user's group memberships (Graph API on
  `vssps.dev.azure.com`). The Entra token should allow that; it is deferred, and the
  inbox classification is where it would join.
- Azure DevOps evaluates permissions server-side; the UI offers actions and reports
  refusals. Do not add client-side permission guessing.
- Reviewer focus: single-submit guarantees on completion, the `completionOptions`
  builder, the scratch-repository guard in the live script, polling cleanup.
- Deferred: draft publish, create pull request, conflict resolution, notifications,
  team-assigned reviews, a project picker for the capped fallback.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (web 153, package 161, CLI 223), `build`,
`e2e` (88 passed, 10 skipped: the opt-in screenshot tests; `e2e/inbox.spec.ts` and
`e2e/merge.spec.ts` also passed 3 times in a row with `--repeat-each 3`), `pack:check` (now also
checks `POST /api/settings`: 403 without the key, names/projects/methods and no credential with
it) all exit 0. `grep -rn bypassPolicy apps packages` matches only the tests asserting its
absence (`completion.test.ts`, `e2e/merge.spec.ts`). No real Azure DevOps call was made.

**Live checks: NOT RUN.** The operator declined the live completion (merge) check.
- Read (`M0`–`M3`, GET/OPTIONS only): `AZDO_ONLY=merge AZDO_PAT=<token> AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`
  (also part of the full read run). Prints the pull request's completion fields (raw keys of
  `completionOptions`/`autoCompleteSetBy`), the merge-strategy policy's settings keys and the
  `allow*`/`useSquashMerge` flag types from the evaluations (M1) and from
  `git/policy/configurations?repositoryId=&refName=&policyType=fa4e907d-…` for the target
  branch (M2), the CORS preflight for `PATCH` on the pull request (M3) and the "created by me"
  listing's scope and count.
- Completion (MERGES): `AZDO_ONLY=complete AZDO_ALLOW_WRITES=1 AZDO_ALLOW_COMPLETE=1 AZDO_PAT=<token> AZDO_PR_URL=<scratch PR url> bun run --filter @azdiffs/azure-devops live-check`.
  Without all three it exits 2 before reading a token. It prints the target, then exits 2
  without sending anything when the pull request is not active, is a draft, has more than one
  reviewer, has no source commit, or targets `main`/`master`/`develop`/`release/*` in a
  repository whose name contains neither `scratch` nor `sandbox`. Then C1 completion with a
  stale commit (the target commit) — must be refused; if accepted it prints `STOP` and exits 1
  (the plan's STOP condition); C2 set auto-complete and read back; C3 cancel (empty GUID) and
  read back; C4 complete with the commit printed in C0, polling 3 s up to 2 minutes. If C2
  starts completing at once (nothing blocking), C3/C4 are skipped and the outcome is polled.
  Dry-run against a fake `fetch` preload: guard refusals exit 2 having sent only the two reads;
  the scratch flow sends exactly four PATCHes in that order, the PAT nowhere in the output.
- To confirm live: that a stale `lastMergeSourceCommit` is refused (and with which status: the
  UI does not depend on it, see below), that the empty GUID clears auto-complete, and the
  merge-strategy policy's settings key names (`allowNoFastForward`, `allowSquash`,
  `allowRebase`, `allowRebaseMerge` assumed; skox00 PR 32 has no such policy).

**Contracts**

- Package: `listPullRequestsByCreator(client, creatorId, { project? })` (same result shape,
  organization-wide path and capped fallback as `listPullRequestsForReviewer`, which is unchanged
  in behavior; both now share one private `listActivePullRequests`), `toCreatedByMe(prs, userId)`
  in `review-queue.ts`. `completion.ts`: `MERGE_STRATEGIES`, `isMergeStrategy`,
  `strategyTakesCommitMessage`, `buildCompletionOptions(choices)` (the only builder; copies four
  keys one by one; message only for merge and squash, trimmed, omitted when empty),
  `defaultMergeCommitMessage`. Intent functions in `pull-requests.ts`: `completePullRequest`
  (refuses a commit id that is not 40 hex before sending), `setAutoComplete` (refuses an empty
  user id), `cancelAutoComplete` (`EMPTY_IDENTITY_ID`), `abandonPullRequest`,
  `reactivatePullRequest`; each one PATCH to `…/repositories/{id}/pullRequests/{id}`, never
  retried, answering `PullRequest | null` (null = the write succeeded but the answer was
  unreadable; callers re-read rather than assume a state). `PullRequest` gained
  `autoCompleteSetBy` (the empty GUID reads as null), `completionOptions`, `mergeFailureMessage`.
- CLI: `apps/cli/src/settings-endpoint.ts` `createSettingsRoute({ launchKey, loadSettings })` →
  `POST /api/settings` `{ defaultOrganization, organizations: [{ name, project, method }] }`
  (default first, then by name), guarded by `isTokenRequestAllowed` itself; reads the settings
  per request (`run.ts` passes the same `currentSettings` as the token route); never touches
  `StoredTokens`. 503 `settings-unreadable`, 400 for a body over 1 KiB.
- Web: `features/inbox/` (`saved-settings.ts`, `queries.ts` with shared `queryOptions` for the
  inbox and the switcher, pure `inbox.ts`, `components/inbox.tsx`, `organization-page.tsx`,
  `quick-switcher.tsx`, `app-link.tsx`); route `routes/$organization.index.tsx`.
  `features/pr-merge/` (`merge-actions.ts` `mergeActions`, `strategies.ts`
  `allowedMergeStrategies`, `completion-state.ts`, `components/merge-controls.tsx`,
  `completion-dialog.tsx`, `modal.tsx`); `src/components/focus-trap.ts` (`trapTab`).
  `useChecks` now also returns the raw `evaluations`.

**Adaptations**

- Settings reach the page only through `POST /api/settings`; without a launch key nothing is
  requested and `/` is the paste box alone. The Accounts-API organization chips on `/` now link
  to `/{org}` (inbox) instead of dev.azure.com.
- Merge-action table as implemented (precedence top to bottom): completed → none; abandoned →
  Reactivate; draft → none + Abandon ("This is a draft. Publish it in Azure DevOps before
  completing it."); auto-complete set → Cancel auto-complete + Abandon ("Auto-complete set by
  you/{name}…"); conflicts → none + Abandon ("Resolve the conflicts with {target} in the source
  branch, then complete."); any blocking check not `passed` (failed, running or pending) → Set
  auto-complete + Abandon; else Complete + Set auto-complete + Abandon. The controls wait for the
  first checks answer before showing actions.
- Allowed strategies: enabled, non-deleted evaluations whose type id is
  `fa4e907d-c16b-4a4c-9dfa-4916e5d171ab` or whose type name is "Require a merge strategy";
  `allow*` booleans (absent = not allowed); legacy `useSquashMerge: true` = squash only; several
  policies intersect; no policy, unloaded evaluations, non-boolean flags or an empty result → all
  four. Evaluations do not carry branch-scope configurations that have no evaluation; M2 of the
  live check shows whether the configurations API is needed as well.
- Stale commit: the UI does not rely on a specific status code. On any refused completion it
  re-reads the pull request; if its source commit differs from the one sent it shows "New changes
  were pushed. Review them, then complete.", else the API message (Plan 006's wording for 403). A
  new commit arriving while the dialog is open (focus refresh, 60 s refresh) disables the confirm
  button with the same message; the commit sent is always the one captured when the dialog opened.
- Single submit: a ref lock plus the disabled button plus `retry: false`; after "Completing…",
  "Merged…" or "Still completing — refresh to check." no other action is offered in that view.
  Polling: every 2 s, stops on unmount, on completed / conflicts / failure / rejectedByPolicy /
  abandoned, and after 2 minutes.
- Fallback concurrency: each list (To review, Created by me) is capped at 25 projects and 4
  requests at a time, as in the package; the two lists of an organization run side by side, so up
  to 8 list requests can be in flight for one organization (the e2e asserts ≤ 4 per list). Each
  list also asks for the project list once.
- Inbox list queries do not pass an abort signal: closing the switcher or leaving the page lets a
  running list finish into the cache (the per-request retries in the transport still apply).
- `AppShell` (out of the listed scope) mounts the switcher button and the global `Cmd/Ctrl+K`
  listener; `apps/cli/src/run.ts` registers the settings route; `apps/cli/src/testing/queue-items.ts`
  and package tests gained the three new `PullRequest` fields; `apps/cli/scripts/pack-check.ts`
  checks the new endpoint.
- e2e: the shared server now saves two organizations (`fixture-org`, and `second-fixture-org`
  with default project "Second Project"); the mock answers list, project and pull request PATCH
  requests statefully (`state.inbox`, `state.pullRequest`, `scenario.completion` /
  `completeAfterReads` / `noOrganizationWide` / `projects` / `listDelayMs`, `mock.lists`). The PAT
  home-page test now expects the PAT organization's inbox reads (dev.azure.com only, no
  account-level call). Screenshots: `AZDIFFS_SHOTS=<dir> bunx playwright test e2e/inbox.spec.ts
  e2e/merge.spec.ts -g screenshots`.

**Known gaps**: live checks not run (above); team-assigned reviews still missing; the project
filter offers only the saved default and "All projects"; reloading the page during a queued
completion offers Complete again (Azure DevOps then decides); `?` help in the Files view does not
list `Cmd/Ctrl+K` (that file is outside this plan's scope; the header button shows it).

### Live read check result (coordinator, 2026-11-27)

Run on skox00/teste PR 32 with a PAT (`AZDO_ONLY=merge`), plus the built CLI against the real
organization:

- M0: status active, mergeStatus succeeded, autoCompleteSetBy not set; raw `completionOptions`
  keys `autoCompleteIgnoreConfigIds, mergeStrategy`.
- M1/M2: no merge-strategy policy (1 evaluation, the Build policy; the configurations call
  answered HTTP 200 with 0 merge-strategy configurations) → the dialog offers all four types.
- M3: PATCH preflight 200 (`OPTIONS,GET,POST,PATCH,PUT,DELETE`); created by me: scope
  organization, 2 pull requests.
- Real UI: the inbox shows skox00 with To review 0 and Created by me 2; PR 32's Merge section
  shows "Required checks: 1 failing…", primary "Set auto-complete", plus "Abandon".
- Live completion check: still NOT RUN (declined by the operator). The `allow*` key names and the
  service's refusal of a stale `lastMergeSourceCommit` remain unconfirmed live.

### Fixes after the review (2026-11-27)

- **No account-level token on a PAT-only home page.** With saved settings loaded and no saved
  organization using the Azure CLI, the home page and the header no longer request the profile
  (and so no `POST /api/token` without an organization, no 503 `account-unavailable`, no console
  error). `accountLevelCallsAllowed(settings)` in `inbox/saved-settings.ts` (pure, unit-tested)
  and `useAccountLevelCalls()` in `inbox/queries.ts` (waits for the settings; unreadable or empty
  settings keep the old behavior) feed `useProfile(enabled)` in `home-page.tsx` and
  `session-indicator.tsx`. e2e (`pat.spec.ts`): the PAT-only home page sends `/api/token` only
  with `{ organization: "fixture-pat-org" }` and logs no console error, with no allowances; it
  fails on the old code (503 + console error).
- **Flaky first loads under parallel load.** Each test keeps about four threads busy while a
  pull request loads: the page's main thread and the diff engine's highlighter pool
  (`min(3, cores − 1)` workers, each starting Shiki), next to the azdiffs servers and the
  browser's processes. Playwright's default (half the cores: 4 on this 8-core machine)
  oversubscribed the CPU: per-test times roughly doubled and `open()`'s 5 s readiness check could
  time out. Measured full suites: 4 workers 41–42 s wall with tests up to 8.5 s; 3 workers 35 s;
  2 workers 35 s with the slowest non-polling test at 3.8 s. `playwright.config.ts` now sets
  `workers` to a quarter of `os.availableParallelism()` (2 here, at least 1; `--workers` still
  overrides). The readiness signal (`viewed-count`, rendered as soon as the change set arrives)
  was already the right one; no timeout was raised.
- **Quick switcher aborting a sign-in lookup.** The full runs also caught one more flake: closing
  the switcher right after opening it aborted the `connectionData` lookup it had started
  (`net::ERR_ABORTED`). `currentUserQuery` no longer passes the abort signal, like the list
  queries. New e2e: with a slow `connectionData` (`scenario.slowConnectionData`), open and close
  at once, no failed request, and reopening needs no new lookup (fails on the old code).
- Gates: typecheck, lint, test (web 154, package 161, CLI 223), build, pack:check exit 0; full
  `bun run e2e` three runs in a row: 89 passed, 8 skipped (screenshots), 0 failed each
  (31.5–32.7 s).
