# Plan 007: Give each pull request an overview with description, discussion, commits, reviewers, and checks

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plans 005 and 006 are DONE: the
> pull request layout route with a Files tab, the `ChangeSet` pipeline, the Markdown
> component, the composer, `createThread`, and the vote control exist.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (read-mostly; one preview API version)
- **Depends on**: `.factory/plans/005-pull-request-diff-viewer.md`, `.factory/plans/006-review-actions.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

Before reading a diff, a reviewer needs context: what the change is for, who else
is reviewing, whether builds and policies pass, what was already discussed, and how
the work was split into commits. Today the app drops users straight into the
files. This plan adds the landing view of a pull request, modelled on Million
Review's overview (description, discussion, commits, reviewers, checks, branch
state), so the Azure DevOps web UI is no longer needed for orientation.

## Current state

After Plans 001–006:

- Layout route `/{org}/{project}/_git/{repo}/pullrequest/{id}` (and the
  project-less short form) renders a header (title, `!id`, status, author,
  branches, vote control, viewed counter, "Open in Azure DevOps") and a **Files**
  tab at `…/files`. The index currently redirects to `files`.
- `getPullRequest` returns the package's `PullRequest` (description, reviewers,
  `mergeStatus`, labels, `repository { id, projectId }`, last merge commits).
- `listThreads` returns all threads; `features/pr-files/thread-anchors.ts`
  classifies each as file, pull-request-level, or system.
- `features/pr-files/change-set.ts` defines `ChangeSet = { baseCommit, targetCommit, files }`,
  and the diff pipeline renders any `ChangeSet`.
- `features/pr-review/` has the composer and thread actions; `createThread` accepts a missing thread context.

### Azure DevOps facts (Microsoft Learn, REST 7.1)

Repository-scoped paths are under
`https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}`.

| Data | Request | Notes |
|---|---|---|
| Description | already in `getPullRequest` | Full Markdown. (List endpoints truncate to 400 characters; get-by-id does not.) |
| Reviewers | `GET /pullRequests/{id}/reviewers?api-version=7.1` or `reviewers[]` on the pull request | `id`, `displayName`, `uniqueName`, `vote` (10, 5, 0, −5, −10), `isRequired`, `isContainer` (a group), `hasDeclined`, `isFlagged`, `votedFor[]` |
| Commits | `GET /pullRequests/{id}/commits?$top=&continuationToken=&api-version=7.1` | `GitCommitRef[]`: `commitId`, `comment`, `author { name, email, date }`. Next page token arrives in the `X-MS-ContinuationToken` response header, which Azure DevOps exposes to browsers |
| Pull request statuses | `GET /pullRequests/{id}/statuses?api-version=7.1` | `state`: `notSet`, `pending`, `succeeded`, `failed`, `error`, `notApplicable`; plus `context { name, genre }`, `description`, `targetUrl`, `iterationId`. Posted by external services |
| Policy evaluations | `GET https://dev.azure.com/{organization}/{project}/_apis/policy/evaluations?artifactId={artifactId}&api-version=7.1-preview.1` | `artifactId = vstfs:///CodeReview/CodeReviewId/{projectId}/{pullRequestId}` (URL-encode it; `projectId` is the GUID). **Preview version string is required.** Returns `status`: `queued`, `running`, `approved`, `rejected`, `notApplicable`, `broken`; `configuration { isBlocking, isEnabled, type { displayName }, settings }`; `context`; `startedDate`; `completedDate` |
| Linked work items | `GET /pullRequests/{id}/workitems?api-version=7.1` | `[{ id, url }]` only |
| Work item details | `POST https://dev.azure.com/{organization}/_apis/wit/workitemsbatch?api-version=7.1` with `{ "ids": [...], "fields": ["System.Title", "System.State", "System.WorkItemType"] }` | Max 200 ids. The user may lack access to work items; treat `forbidden` as an expected state |
| Pull-request-level comment | `POST /pullRequests/{id}/threads?api-version=7.1` with no `threadContext` | Already implemented as `createThread` |

Single-commit diffs (confirm request and response shape on
https://learn.microsoft.com/en-us/rest/api/azure/devops/git/commits/get-changes and
…/commits/get before coding):

- `GET /commits/{commitId}?api-version=7.1` → `parents: string[]`, `comment`, `author`, `committer`.
- `GET /commits/{commitId}/changes?top=&skip=&api-version=7.1` → `changes[]` with
  `changeType`, `originalPath`, and `item { path, objectId, originalObjectId, isFolder, gitObjectType }`.
- Base commit of the diff is `parents[0]`; a root commit has none (every file is added).

Thread facts needed for the discussion view (from Plan 005): a thread with no
`threadContext` is pull-request-level; a thread whose first comment has
`commentType: "system"` is an activity record (vote cast, new push, reviewer
added, policy status, status change). System thread `properties` include
`CodeReviewThreadType` (for example `VoteUpdate`, `RefUpdate`, `ReviewersUpdate`,
`StatusUpdate`, `PolicyStatusUpdate`); the comment `content` is already a readable sentence.

`mergeStatus`: `notSet`, `queued`, `conflicts`, `succeeded`, `rejectedByPolicy`, `failure`.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Live check (uses the operator's `az login`) | `AZDO_PR_URL=… bun run --filter @azdiffs/azure-devops live-check` | redacted report, exit 0 |

## Product behavior

Tabs in the pull request layout: **Overview** (index route, new default),
**Files** (existing), **Commits** (`…/commits`). Tab labels carry counts: files
changed, commits. `g o`, `g f`, `g c` switch tabs.

**Overview — main column**
- Description rendered as Markdown; long descriptions collapse behind "Show full
  description". Empty description: "No description provided."
- Discussion: pull-request-level threads and activity records in one chronological
  timeline. Human threads use the same thread component as the diff (reply, edit,
  delete, status). Activity records are single muted lines with actor and time.
  A toggle hides activity. A composer at the bottom adds a pull-request-level comment.
- File comment threads are summarized after the timeline as "n file comments,
  m active", linking to the Files tab with the comment filter set.

**Overview — side rail**
- **Reviewers**: required first, then optional. Each with vote state (approved,
  approved with suggestions, waiting for author, rejected, no response, declined),
  expressed with icon and text. Groups are labelled as groups.
- **Checks**: policy evaluations and pull request statuses in one list, each with
  name, state, and blocking/optional. Sort: failing blocking first, then running,
  then passing. Summary line: "All required checks passed" / "2 of 5 required
  checks not passed". Items with a `targetUrl` or a build link open it in a new tab.
  Disabled and not-applicable policies are hidden.
- **Merge**: target branch and merge state. `conflicts` shows "Conflicts with
  {target}"; `queued` shows "Checking mergeability"; `succeeded` shows "No conflicts".
- **Work items**: id, type, title, state, linking to
  `https://dev.azure.com/{org}/{project}/_workitems/edit/{id}`. If the account lacks
  work item access, show ids only with a one-line note. Empty: "No linked work items."
- **Labels**, when present.

**Commits tab**
- Newest first: subject line, short hash (click to copy), author, relative date.
  "Load more" while a continuation token exists.
- Selecting a commit opens `…/commits/{sha}`: the same diff surface as Files,
  read-only, for that commit against its first parent. No thread annotations, no
  viewed checkboxes, no iteration selector. A banner states which commit is shown
  and links back to all changes.

**Refresh**: pull request, checks, and threads refetch on window focus and every
60 s while visible. While any check is `queued` or `running`, checks refetch every 15 s.

**States**: each rail section has its own loading, empty, and error state so one
failing request does not blank the page.

## Implementation rules relevant to this plan

- Policy name resolution lives in one pure function: prefer
  `configuration.settings.displayName` when present (build validations carry their
  own name), otherwise `configuration.type.displayName`. Statuses use
  `context.genre/context.name`. Both map to one view type:
  `Check = { id, name, state: 'failed' | 'running' | 'pending' | 'passed', blocking, url?, detail? }`.
  Mapping: evaluations `rejected`/`broken` → failed, `running` → running,
  `queued` → pending, `approved` → passed. Statuses `failed`/`error` → failed,
  `pending`/`notSet` → pending, `succeeded` → passed. Drop `notApplicable`.
  Statuses are never blocking by themselves (a blocking status appears as a policy evaluation).
- Reuse, do not fork: the thread component, composer, Markdown component, and diff
  pipeline are used as they are. The commit diff builds a `ChangeSet` and hands it
  to the existing pipeline with comments and viewed state switched off by props.
- New client functions parse responses at the boundary like the rest of the package.
- Timeline assembly is a pure function: threads → ordered entries
  (`{ kind: 'thread' | 'activity', at, … }`), ordered by the first comment's `publishedDate`.
- Degrade per section. Work items failing with `forbidden` is an expected state, not an error banner.
- Votes and status are never conveyed by color alone.

## Scope

**In scope**:
- `packages/azure-devops/src/`: `commits.ts` (list pull request commits, get commit, list commit changes), `policy.ts` (evaluations), `statuses.ts`, `work-items.ts`, schemas, tests, live-check additions
- `apps/web/src/features/pr-overview/**` (description, timeline, rail sections, checks mapping)
- `apps/web/src/features/pr-commits/**` (list, commit diff route)
- Layout route: tab strip, index route → overview, `g` shortcuts; both URL forms
- Small prop additions to existing diff components to turn off comments and viewed state
- `apps/web/e2e/**` fixtures and specs
- `.factory/plans/README.md` (status row)

**Out of scope**:
- Completing, abandoning, auto-complete (Plan 008).
- Editing title or description; adding, removing, or re-requesting reviewers; re-queuing builds; adding labels or work item links.
- Commit-range diffs between two arbitrary commits.

## Git workflow

- Branch `factory/007-pull-request-overview` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push or open a pull request unless instructed.

## Steps

### Step 1: Client functions and live check

Add the functions listed in Scope. Extend `live-check.ts` to print the shapes of
policy evaluations (including `configuration.settings` and `context` keys for a
build policy), statuses, commits paging header, and commit changes for the pull
request in `AZDO_PR_URL`. Report NOT RUN if `az` is missing or not logged in.

### Step 2: Pure mapping

`checks.ts` (evaluations + statuses → `Check[]` and the summary) and `timeline.ts`
with unit tests.

### Step 3: Overview route

Description, timeline with composer, side rail. Change the index route from a
redirect to the overview.

### Step 4: Commits

List with paging; commit diff route through the existing pipeline.

### Step 5: Browser tests

Fixtures covering: mixed reviewer votes including a group and a declined reviewer;
checks in every state including one running; conflicts; work items with and without
permission; a timeline with human threads and each activity type; a commit list
with two pages; a root commit.

## Test plan

Unit:
- `checks`: every evaluation and status state; blocking vs optional; disabled and
  not-applicable dropped; name resolution precedence; summary sentences; ordering.
- `timeline`: ordering; file threads excluded; activity classification; deleted threads dropped.
- Client: preview api-version sent for policy evaluations; `artifactId` encoded;
  continuation token read from the response header; work items batch body.

Browser:
- Opening a pull request lands on Overview; description renders Markdown; a `<script>` in the description shows as text.
- Reviewers ordered required-first with correct vote text.
- Checks summary and ordering match the fixture; a running check triggers a refetch within the 15 s window (use fake timers or a shortened interval under test).
- Conflicts fixture shows "Conflicts with {target}".
- Work items `403` shows ids with the note and no error banner.
- Posting a pull-request-level comment sends a thread without `threadContext` and appears in the timeline.
- Activity toggle hides activity entries.
- Commits: second page loads; opening a commit shows its diff with no comment controls and no viewed checkbox; a root commit shows all files as added.
- Tab switching by click and by `g o` / `g f` / `g c`; counts shown.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] A pull request URL opens on Overview with description, discussion, reviewers, checks, merge state, work items
- [ ] Commits tab lists commits with paging, and a commit's diff opens read-only
- [ ] Each rail section fails independently
- [ ] The diff pipeline and thread component were reused, not copied (`features/pr-files` has no duplicated module under `pr-overview` or `pr-commits`)
- [ ] `.factory/plans/README.md` row for 007 updated

## STOP conditions

Pause and report when:

- The policy evaluations endpoint is unreachable from the browser
  (preview endpoint blocked or CORS differs). Ship the rest and report; checks
  would then show pull request statuses only.
- Reusing the diff pipeline for a commit would require changing its contract in a
  way that breaks the Files view.

## Maintenance notes

- `7.1-preview.1` on policy evaluations is a preview version; when Microsoft
  promotes it, update the one constant in `policy.ts`.
- Plan 008 places the Complete and Auto-complete actions in the Merge rail section
  and reads allowed merge strategies from the policy evaluations fetched here.
- Reviewer focus: the checks mapping table, per-section error isolation, and that
  the commit diff view exposes no write controls.
- Deferred: editing title/description, reviewer management, build re-queue, commit-range diffs.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (web 113, package 146, CLI 218), `build`,
`e2e` (64 passed, 4 skipped: the opt-in screenshot tests; `e2e/overview.spec.ts` also passed
3 times in a row with `--repeat-each 3`), `pack:check` all exit 0.
`grep -rn dangerouslySetInnerHTML apps/web/src` finds nothing. **Live check: NOT RUN** (no
real Azure DevOps call was made by the executor). Run it with:
`AZDO_ONLY=overview AZDO_PAT=<token> AZDO_PR_URL=<pull request URL> bun run --filter @azdiffs/azure-devops live-check`
(without `AZDO_PAT` it uses `az login`; without `AZDO_ONLY` it runs after Q1–Q5 and D0–D6).
Read-only. Sections O0–O6 print: O1 the evaluations status with `7.1-preview.1` and with
plain `7.1`, the CORS preflight, then per evaluation the policy type name, status,
blocking/enabled/deleted, `settings` keys, whether `settings.displayName` exists, and `context`
keys; O2 status counts, distinct contexts, states, targetUrl/iterationId/genre presence; O3 the
`x-ms-continuationtoken` header (length only), whether `access-control-expose-headers` lists it
(GET sent with a loopback `Origin`), the order of the first page (newest/oldest first), and the
pages followed with `$top=2` (stops at 10); O4 the newest commit's parent count and its changes'
`item` key sets, objectId/originalObjectId presence, changeTypes; O5 linked work item count and
the batch result (or `forbidden`); O6 the `CodeReviewThreadType` values of system threads. Never
contents, titles, names, e-mails or tokens. Dry run against a fake `fetch` preload (PAT mode):
exit 0, the PAT nowhere in the output, only dev.azure.com contacted.

**Answers the live check should settle**: the commit list order (the UI shows the API order
and assumes newest first); that commit `changes` carry `item.objectId`/`originalObjectId`
(Microsoft's sample shows neither; without `objectId` an added or edited file is skipped by
`toChangedFile`, so a missing field would show as an empty commit diff); the real system
comment sentences (the timeline shows them as written, prefixed with the author's name when
the sentence lacks it).

**Adaptations**

- Routes: the index routes render the Overview; `…/commits` (`commits.index.tsx`) and
  `…/commits/$commitId` (40-hex SHA, lower-cased, else not found) for both URL forms (10 route
  files in total). Tab links and `g` navigation go through `features/pull-request/links.tsx`
  (`PullRequestLink`, `usePullRequestNavigate`, pages `overview | files | commits | commit`).
- `g o` / `g f` / `g c` listen in the capture phase so the second key never reaches the Files
  tab's own `c`; ignored in inputs. Listed in the `?` help.
- Tab counts: Files = files of the latest iteration against the merge base (the same
  `filesKeys.changes(scope, N, 0)` query the Files tab uses); Commits = commits loaded so far,
  `50+` while another page exists (the API gives no total).
- Commit diffs reuse `FilesWorkspace` (now exported) with `source: { kind: 'commit', changeSet,
  … }`: no iterations/threads queries, no `ReviewProvider`, gutter `+` and line selection off,
  `c`/`v` inert, no Viewed checkbox (`FileHeaderControls` `viewed`/`onViewedChange` optional),
  no comparison picker or comment filter (`DiffToolbar readOnly`), a banner slot above the
  toolbar. The `ChangeSet` is `{ baseCommit: parents[0] ?? null, targetCommit: sha, files }`;
  a root commit's entries are forced to `add`. Submodules (`gitObjectType: commit`) are dropped
  in `listCommitChanges`; `toChange` from `iterations.ts` parses the shared `GitChange` shape.
- The pull request query now refetches on focus (`'always'`) and every 60 s while visible, so
  `PullRequestFrame` only shows its error page when there is no data (a failed background
  refresh keeps the page; the tabs show their own sign-in states).
- Statuses: Azure DevOps keeps one status per post; checks keep the latest per
  `genre/name` (by `updatedDate`, then id). A build evaluation links to
  `https://dev.azure.com/{org}/{project}/_build/results?buildId={context.buildId}`; an
  evaluation with `context.isExpired` shows "Expired". Status target URLs must be http(s).
- Order: failed (blocking first), running, waiting, passed; then name. Summary: "All required
  checks passed" / "n of m required check(s) not passed" / "No required checks" / "No checks".
- Activity kinds by `CodeReviewThreadType` (now parsed as `CommentThread.threadType`):
  VoteUpdate, RefUpdate, ReviewersUpdate, StatusUpdate, PolicyStatusUpdate, MergeAttempt, else
  "Activity". `Reviewer.isContainer` (groups) is parsed too; group names drop the `[Project]\`
  prefix.
- The `e2e` running-check refetch uses `page.clock`; it waits 1.5 s of real time first so the
  diff worker pool (started by the layout) finishes starting before time jumps.
- Screenshots: `AZDIFFS_SHOTS=<dir> bunx playwright test e2e/overview.spec.ts -g screenshots`.

**Contracts for Plan 008**

- Merge rail section: `MergeSection({ pullRequest, children })` in
  `apps/web/src/features/pr-overview/components/rail.tsx`; Complete / Auto-complete mount as
  its `children` (rendered under the merge state line). It is placed in `OverviewBody`
  (`components/overview-view.tsx`), which already has `scope` (with `projectId`) and `checks`.
- Checks: `useChecks(scope: OverviewScope) → { checks: Check[], pending, evaluationsError,
  statusesError, retry }` (`pr-overview/queries.ts`); `Check = { id, name, state: 'failed' |
  'running' | 'pending' | 'passed', blocking, url?, detail?, source: 'policy' | 'status' }`;
  pure mapping in `pr-overview/checks.ts` (`checksFromEvaluations`, `checksFromStatuses`,
  `sortChecks`, `summarizeChecks`, `hasActiveChecks`). Raw evaluations (with
  `configuration.settings`, where the merge strategy policy's `allowSquash`, `allowNoFastForward`,
  … live) are cached under `overviewKeys.evaluations(scope)` = `['pr-overview', 'evaluations',
  org(lower), repositoryId, pullRequestId]`; read them with `queryClient.getQueryData<PolicyEvaluation[]>`
  or a `useQuery` on the same key. Package: `listPolicyEvaluations(client, { project, projectId,
  pullRequestId })`, `POLICY_EVALUATIONS_API_VERSION`. Refresh: focus (`'always'`), 60 s, 15 s
  while any check is running or waiting (decided from the cached answers on each render).
- Pull request: `pullRequestKeys.detail(location)` = `['pull-request', org(lower), project,
  pullRequestId]`; `usePullRequest` refetches on focus and every 60 s
  (`PULL_REQUEST_REFRESH_MS`). After completing, `setQueryData`/`invalidateQueries` on that key.
  Other keys: `overviewKeys.threads/statuses/workItems(scope)`, `commitsKeys.list(scope)`.
- Current user id: `useCurrentUser(organization).data?.id` (`features/session/queries.ts`,
  from `connectionData`, cached for the session); the review controller exposes it as
  `review.me`.

**Known gaps**: the live check has not run (commit order and commit-change fields above are
assumptions until it does); the Commits count is "loaded so far" (no total from the API);
the activity toggle is not remembered across visits; Overview threads are fetched without
`$iteration` (positions are not needed there).

### Live check result (coordinator, 2026-11-27)

Run on skox00/teste PR 32 with a PAT (`AZDO_ONLY=overview`), plus the built CLI in a browser:

- O1: evaluations need `7.1-preview.1` (plain `7.1` → HTTP 400); CORS preflight 200. One
  "Build" policy, rejected, blocking; settings keys `buildDefinitionId, displayName,
  manualQueueOnly, queueOnSourceUpdateOnly, scope, validDuration` (`settings.displayName`
  present); context keys include `buildId, buildDefinitionName, isExpired, buildIsNotCurrent`.
- O2: 6 statuses, 1 distinct context, states notSet×2, pending×2, notApplicable×2; no
  targetUrl; all carry iterationId and genre (the latest-per-context rule is needed).
- O3: `x-ms-continuationtoken` present and exposed by CORS; **newest first**; 5 pages of 2 → 9.
- O4: the commit has 1 parent; commit change items carry `objectId` **and**
  `originalObjectId` → commit diffs work as built.
- O5: 1 linked work item; the `workitemsbatch` POST is refused for a PAT without the Work
  Items scope: HTTP 401 server side, but **without CORS headers**, so the browser sees a CORS
  failure (`net::ERR_FAILED`, the transport's `network` kind).
- O6: system thread types ReviewersUpdate×1, VoteUpdate×2. Real sentences:
  `Microsoft.VisualStudio.Services.TFS: <Name> joined as a reviewer`, `<Name> voted 10`/`voted 0`.

**Fixes after the review (2026-11-27)**

- Work items: when the linked-ids call succeeds and the batch fails, the rail lists the ids
  (linked) with one muted note, no alert and no Try again: "Titles unavailable: your sign-in
  may not have Work Items: Read access." for `forbidden`, `unauthorized` and `network`
  failures ("Titles unavailable: Azure DevOps did not return them." for anything else). The
  generic error with Try again remains only when the linked-ids call fails. The batch uses
  `clientFor(org, { keepSessionOnUnauthorized: true })`, which omits `onUnauthorized`, so its
  401 never discards the session's credential (e2e: no new `/api/token` request afterwards,
  for 403, 401 with CORS and 401 without CORS).
- Markdown (`components/markdown.tsx`): HTML comments, inline or over several lines, are
  removed from `html` nodes before those are shown as text; code spans and blocks keep
  theirs. Unit test `components/markdown.test.ts` (`tsconfig.test.json` now sets
  `jsx: react-jsx`) and the e2e description fixture starts with two comments.
- Activity text (`activityText` in `pr-overview/timeline.ts`, table-tested): a dotted identity
  provider prefix (`Microsoft.VisualStudio.Services.TFS: `) is dropped and a provider-named
  author is never put back in front; `VoteUpdate` sentences "`<Name> voted <n>`" become
  "`<Name>` approved / approved with suggestions / reset their vote / is waiting for the
  author / rejected", taking the vote from `CodeReviewVoteResult` (parsed by the package as
  `CommentThread.voteResult`) when present, else from the sentence. Unknown wording or
  numbers pass through unchanged.
- The activity toggle reads "Hide activity (n)" while activity shows, "Show activity (n)"
  otherwise (plain button with `aria-controls`, no `aria-pressed`).
- Gates after the fixes: typecheck, lint, test (web 129, package 146, CLI 218), build, e2e
  (67 passed, 4 skipped), pack:check all exit 0.
