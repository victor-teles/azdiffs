# Plan 014: The review queue also lists pull requests assigned to a team you belong to

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 8a4f00e -- packages/azure-devops/src apps/cli/src apps/web/src/features/inbox apps/web/src/i18n/messages/inbox.tsx apps/web/e2e docs`.
> Confirm these still have the shapes quoted below: `toReviewQueue` and `ReviewQueueEntry`
> (`packages/azure-devops/src/review-queue.ts`), `listPullRequestsForReviewer`,
> `listActivePullRequests` and `listAllActive` (`packages/azure-devops/src/pull-requests.ts`),
> `loadReviewQueue` (`apps/cli/src/review-queue-loader.ts`), `statusWord` and `formatRow`
> (`apps/cli/src/picker/format.ts`), `toReviewQuery` (`apps/web/src/features/inbox/queries.ts`),
> `rowBadges` (`apps/web/src/features/inbox/inbox.ts`). Reconcile routine drift; pause if the
> queue rules or the list functions changed meaning.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW (read-only: it adds list requests and rows. Two API facts are unverified;
  see "Azure DevOps facts")
- **Depends on**: Plan 004 (picker, queue loader), Plan 008 (browser inbox), Plan 011
  (repository list in the picker). All DONE.
- **Category**: direction
- **Planned at**: commit `8a4f00e`, 2026-11-29

## Why this matters

Many organizations add reviewers through a branch policy as a team ("Payments Team must
approve"), not as people. azdiffs asks Azure DevOps only for pull requests where the user
is a reviewer personally. A developer in such an organization runs `npx azdiffs` for the
first time and sees "Nothing is waiting for your review", while the Azure DevOps page shows
ten pull requests under "Assigned to my teams". The tool looks broken on its first run.
After this plan, the terminal picker, `--list` and the browser inbox show those pull
requests too, and say which team each one came through.

## Decisions already made (planning, 2026-11-29; approved in outline by the owner)

- The terminal picker, `--list` and the browser inbox **To review** tab also list active
  pull requests where **a team the user belongs to is a reviewer**. The user is not the
  author.
- A pull request where the user is also a **direct** reviewer appears **once, as the direct
  one** (the user's own vote, no team name).
- A team row shows the team's name as **`via {team}`** and uses **the team reviewer's vote**
  for its status and its sort group. The existing order applies to all rows together: not
  voted, then waiting or rejected, then approved; drafts after the others in a group; newest
  first.
- A team reviewer that **declined** is dropped, like a declined direct reviewer.
- **Teams never break the queue.** When team membership cannot be read (a Personal Access
  Token without the needed scope, a 401, 403 or 404, a network or cross-origin failure, an
  unexpected answer), the queue shows the direct reviews exactly as today, plus one short
  note.
- At most **30 teams** are queried (`TEAM_REVIEW_CAP`), four at a time (the existing
  `REVIEWER_CONCURRENCY`). When the user has more, a note says so. Reason for 30: at four
  at a time it is eight rounds of requests, which keeps the picker's wait to a few seconds
  (an estimate, not measured), and the browser inbox repeats these requests every 2 minutes.
  The existing project cap is 25 (`REVIEWER_PROJECT_CAP`).

Decisions the planner added (not in the owner's outline; change them if the owner objects):

- **The user declined personally, and a team is also a reviewer** → the pull request is
  dropped. The user already said no.
- **Several of the user's teams review one pull request** → one row. The team shown is
  chosen in this order: a required team before an optional one; then the team whose vote
  sorts first in the queue (not voted, then waiting or rejected, then approved); then the
  team name, A to Z.
- **`--list` lines keep their format** (`URL<TAB>title<TAB>author`). Scripts read them. The
  team name is not added.
- **The terminal picker's filter also matches the team name.** The browser inbox filter is
  unchanged (it matches title, repository and id only today).
- **When Azure DevOps refuses the organization-wide list** (the existing project-by-project
  fallback), each team is searched **only in its own project**. Otherwise 25 projects times
  30 teams would be 750 requests.

## Product contract (after this plan)

Terminal picker (`npx azdiffs`):

```
? Pull requests waiting for your review (3)  (type to filter)
❯ payments-api  !1234  Batch tenant event processing   via Payments Team  Ana Souza  2d
  payments-api  !1229  Fix retry backoff                           draft  João Lima  4d
  web-portal    !88    Upgrade router            approved · via Web Team  Li Wei     1w
  ───────────────────────────────────────────────────────────────────────────────────
  Open azdiffs in the browser
```

- The status cell of a team row is `via {team}`, or `{word} · via {team}` when the row also
  has a status word (`draft`, `conflicts`, `approved`, `waiting`, `rejected`). A `this branch`
  row is never a team row: it is built by `ownEntry`, which has no team. On a team row the vote words mean the team's vote. The status column is at most 28 columns
  wide; longer text is cut with `…` (the existing `truncateToWidth`). The team name is
  always visible on a team row. The executor may adjust the layout, but not that rule.
- Inside a clone (the repository list of Plan 011), team reviews go under **Waiting for your
  review**, not under **Other pull requests**.
- Notes, printed where the existing notes are (under the picker, or stderr with `--list`):
  - Teams unreadable: `{org}: team reviews are not shown (could not read your teams: {reason})`.
    `{reason}` uses the same short words as `failureReason` (`access denied`,
    `sign-in not accepted`, `not found`, `could not reach Azure DevOps`, …), without the
    "run npx azdiffs setup" advice.
  - Cap reached: `{org}: showing reviews for the first 30 of your {total} teams. Choose a project with --project <name>.`
  - Some team lists failed: `{org}: could not load reviews for these teams: {names}`.
- The empty text (`Nothing is waiting for your review.`) and exit codes do not change.

Browser inbox, **To review** tab:

- A team row has a muted badge `via {team}` first in its badge line, then the existing
  Draft and Conflicts badges, then the team's vote worded for a team (`Team approved`, …)
  in place of `You approved`.
- The count next to the organization name includes team rows. The quick switcher
  (`Cmd/Ctrl+K`) finds them, because it reads the same query.
- Notices, in the existing notice line under the organization name (the one that shows
  "Showing the first 25 projects"): teams unreadable, cap reached, team lists failed.
- **Created by me** does not change.

New user-visible strings. English, in `apps/web/src/i18n/messages/inbox.tsx` (`en`):

```ts
badges: {
  // existing keys stay
  viaTeam: (team: string) => `via ${team}`,
  teamApproved: 'Team approved',
  teamApprovedWithSuggestions: 'Team approved with suggestions',
  teamWaiting: 'Team is waiting for the author',
  teamRejected: 'Team rejected',
},
teamsUnavailable: 'Team reviews are not shown: your teams could not be read',
teamsCapped: (count: number) => `Showing reviews for the first ${count} of your teams`,
failedTeams: (count: number) => `${count} team${count === 1 ? '' : 's'} could not be read`,
```

Add the same keys to `ptBR` and `es` in the same file. `Translation<typeof en>`
(`apps/web/src/i18n/types.ts`) makes a missing key a type error. Follow the existing
entries' tone and plural handling (see `failedProjects` in each language). Suggested text:

| Key | pt-BR | es |
|---|---|---|
| `viaTeam` | `via ${team}` | `vía ${team}` |
| `teamApproved` | `Equipe aprovou` | `El equipo aprobó` |
| `teamApprovedWithSuggestions` | `Equipe aprovou com sugestões` | `El equipo aprobó con sugerencias` |
| `teamWaiting` | `Equipe está esperando o autor` | `El equipo espera al autor` |
| `teamRejected` | `Equipe rejeitou` | `El equipo rechazó` |
| `teamsUnavailable` | `As revisões de equipe não são mostradas: não foi possível ler suas equipes` | `No se muestran las revisiones de equipo: no se pudieron leer tus equipos` |
| `teamsCapped` | `Mostrando as revisões das suas primeiras ${count} equipes` | `Se muestran las revisiones de tus primeros ${count} equipos` |
| `failedTeams` | `${count} equipe não pôde ser lida` / `${count} equipes não puderam ser lidas` | `${count} equipo no se pudo leer` / `${count} equipos no se pudieron leer` |

## Current state

- `packages/azure-devops/src/review-queue.ts` — the queue rules, pure, shared by the
  picker and the inbox. Only a direct reviewer counts:

  ```ts
  // review-queue.ts:48-50
  if (pullRequest.author.id.toLowerCase() === me) continue
  const reviewer = pullRequest.reviewers.find((candidate) => candidate.id.toLowerCase() === me)
  if (reviewer === undefined || reviewer.hasDeclined) continue
  ```

  `ReviewQueueEntry` is `{ pullRequest, vote, group, isRequired }` (lines 14-21).
  `compareReviewQueueEntries` (lines 65-72) is the order. Duplicates are dropped by
  `repository.id/pullRequestId` (line 51).
- `packages/azure-devops/src/pull-requests.ts`
  - `Reviewer` has `isContainer?: boolean`, "A group (team) rather than a person" (lines
    41-42). The list schema reads it (line 121). Nothing uses it yet.
  - `listPullRequestsForReviewer(client, reviewerId, { project, repository })` (lines
    302-308) sends `searchCriteria.reviewerId` and returns `ReviewerListResult
    { pullRequests, scope, projectsSearched, projectsTotal, capped, failedProjects }`.
    Its doc comment says "directly, not through a team" (line 280). Keep that true.
  - `listActivePullRequests` (lines 339-396) picks the scope: one project; else the
    organization-wide path; when that is refused (`isOrganizationWideRefusal`, lines
    427-430: 404, or `unexpected` with status 400 or 405) the first 25 projects, four at a
    time. `listAllActive` (lines 403-424, not exported) pages one scope: 100 per page, at
    most 10 pages, **with no fallback**.
  - `REVIEWER_PROJECT_CAP = 25`, `REVIEWER_CONCURRENCY = 4` (lines 265-267).
- `packages/azure-devops/src/concurrency.ts` — `mapWithConcurrency(items, limit, task)`:
  results in input order, like `Promise.allSettled`. Use it for the team lists.
- `packages/azure-devops/src/projects.ts` — the model for a new list read: a valibot schema
  with `listOf(...)`, `parseResponse(schema, data, 'project list')`, a page loop with a
  safety stop. `packages/azure-devops/src/identity.ts:63-67` shows a preview API version
  passed per request (`apiVersion: '7.1-preview.1'`); the client default is `'7.1'`
  (`client.ts:8`).
- `packages/azure-devops/src/errors.ts` — one error type, kinds `unauthorized | forbidden |
  not-found | rate-limited | network | unexpected`.
- `packages/azure-devops/src/index.ts` — every public name is exported here, in
  alphabetical blocks per module. Add the new module's block.
- `apps/cli/src/review-queue-loader.ts` — per target: `getAuthenticatedUser`, then

  ```ts
  // review-queue-loader.ts:129-135
  const listed =
    target.repository === null
      ? await listPullRequestsForReviewer(client, user.id, { project: target.project })
      : await listAllActivePullRequests(client, {
          project: target.project,
          repository: target.repository,
        })
  ```

  then `toReviewQueue(listed.pullRequests, userId)` (line 156). A repository target lists
  **every** active pull request of the repository and splits it into sections, so there it
  needs only the team ids, not more list requests. Notes are plain strings pushed to
  `notes` (lines 174-182), each starting with `{organization}: `. `failureReason` (lines
  222-259) maps an error to short terminal-safe words.
- `apps/cli/src/picker/format.ts` — `QueueItem { organization, entry, currentBranch?,
  authoredByMe?, section? }`; `statusWord(item)` (lines 37-46) returns one of six literal
  words; `createLayout` sizes the status column from `statusWord` (lines 110-113);
  `formatRow` paints the status cell with `STATUS_COLORS[word]` (lines 175-177). Every
  Azure DevOps string goes through `sanitizeTerminalText`.
- `apps/cli/src/picker/picker.ts:53-64` — `matchesQuery`: title, repository, author, id.
- `apps/cli/src/run.ts:312-342` — prints `loaded.notes` after the failure lines (stderr
  with `--list` or an empty queue, under the picker otherwise). No change needed there.
- `apps/web/src/features/inbox/queries.ts:83-96` — `toReviewQuery` calls
  `listPullRequestsForReviewer` then `toReviewQueue`, and returns `InboxList
  { items, scope, capped, failedProjects }`. Lists refresh on focus and every 2 minutes
  (`INBOX_REFRESH_MS`). The quick switcher uses the same query
  (`components/quick-switcher.tsx:134`).
- `apps/web/src/features/inbox/inbox.ts` — `InboxRow { organization, pullRequest, vote }`,
  `reviewRows` (lines 16-22), `ownVoteBadge` (lines 91-98), `rowBadges` (lines 101-111).
- `apps/web/src/features/inbox/components/inbox.tsx:243-251` — the notice line
  (`t.inbox.capped`, `t.inbox.failedProjects`). Badges render as
  `<span data-testid="inbox-badge">` (lines 428-434), keyed by label.
- `apps/web/e2e/support/mock-azure-devops.ts` — the fake Azure DevOps of the browser tests.
  `respond()` (line 346) routes by path; `pullRequestList` (about line 497) already filters
  by `searchCriteria.reviewerId` against each fixture's `reviewers`, so a team id works once
  a fixture lists a team as reviewer. It has **no `_apis/teams` route**. Fixtures:
  `apps/web/e2e/fixtures/inbox.ts` (`listItem`, `defaultInbox`).
- `apps/cli/src/server.ts:63` — the page's Content Security Policy:
  `connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com`. Do not
  change it.
- `docs/cli.md` says today: "Reviews assigned only to a team you belong to are not listed
  yet." `docs/reviewing.md:17-18` describes **To review** as "active pull requests where
  you are a reviewer and not the author".
- TypeScript runs with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`
  (`tsconfig.base.json`). The code adds optional fields with a conditional spread, for
  example `...(fromBranch ? { currentBranch: true } : {})`.

### Azure DevOps facts

Written from the planner's memory of the REST reference. The reference page was **not**
fetched during planning, and nothing was called. The live check in step 7 settles each one.

| # | Fact | Status |
|---|---|---|
| F1 | `GET https://dev.azure.com/{organization}/_apis/teams?$mine=true&$top={n}&$skip={n}&api-version=7.1-preview.3` (Core, Teams, "Get All Teams") returns the teams the caller is a member of, as `{ id, name, projectId, projectName, description, url, identityUrl }` | Route and parameters from memory. The exact preview version is unverified |
| F2 | The endpoint needs the scope `vso.project` ("Project and Team: Read"). A token with only "Code" scopes is refused | Unverified. The existing project fallback (`_apis/projects`) needs the same scope family |
| F3 | A team's `id` is the same GUID as that team's reviewer `id` on a pull request, and `searchCriteria.reviewerId={team id}` lists the pull requests the team reviews | Unverified. The whole plan rests on it |
| F4 | `$mine=true` includes teams the user belongs to through a nested group | Unknown. If it does not, such teams are simply not listed; say so in the docs |
| F5 | The endpoint answers cross-origin requests from a loopback page, like the other `dev.azure.com` endpoints. A refusal for a missing scope may arrive **without** CORS headers, so the browser reports a network error (the browser mock records this for work items, `unauthorized-no-cors`, and for conflict resolutions, seen live 2026-11-28) | Unverified for this endpoint. This is why every failure kind counts as "teams unreadable" |
| F6 | When a team member votes, Azure DevOps adds that member as a reviewer and sets the team reviewer's vote to the member's vote | From memory. It is why a team row can show `approved` although the user did not vote |

Reviewers with `isContainer: true` can also be **security groups or Microsoft Entra
groups**. `teams?$mine` returns project teams only. Those other groups stay out of scope:
reading group membership needs the Graph or Identities APIs on `vssps.dev.azure.com`, which
the page's Content Security Policy does not allow, and which a Personal Access Token often
cannot call.

## Commands you will need

Run from the repository root (`CONTRIBUTING.md`).

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `bun install` | exit 0 |
| Typecheck | `bun run typecheck` | no errors, all workspaces |
| Lint | `bun run lint` (`bun run lint:fix` to fix) | exit 0 |
| Unit tests | `bun run test` | all pass |
| One package | `bun run --filter @azdiffs/azure-devops test` | all pass |
| Browser tests | `bun run e2e` (once: `bunx playwright install chromium`) | all pass |
| Package check | `bun run pack:check` | passes |
| Live, read-only (new) | `AZDO_ONLY=teams AZDO_PR_URL=<url> AZDO_PAT=<token from the owner> bun run --filter @azdiffs/azure-devops live-check` | prints status codes and shapes for F1–F5. Needs the owner's token or `az login`. NOT RUN without them |

## Implementation rules relevant to this plan

- **One owner for the rules.** Which pull requests are in the queue, and through which
  reviewer, is decided only in `toReviewQueue`. The picker and the inbox must not filter
  reviewers themselves.
- **Target shape of the pure rule** (names may change, behavior may not):

  ```ts
  export interface ReviewTeam { id: string; name: string }

  export interface ReviewQueueEntry {
    pullRequest: PullRequest
    /** The user's vote, or the team's vote when `team` is set. */
    vote: number
    group: ReviewGroup
    isRequired: boolean
    /** Set when the pull request is in the queue through this team, not through the user. */
    team?: ReviewTeam
  }

  export function toReviewQueue(
    pullRequests: readonly PullRequest[],
    currentUserId: string,
    teams: readonly ReviewTeam[] = [],
  ): ReviewQueueEntry[]
  ```

  Per pull request: skip the user's own. A direct reviewer entry decides alone: declined →
  skip, otherwise a direct entry (no `team`). With no direct entry: among the reviewers
  whose id is one of `teams` (compare ids without regard to case) and that did not decline,
  pick one by the rule under "Decisions"; none → skip. The default `teams = []` keeps every
  existing caller and test unchanged.
- **Reading teams** goes in a new `packages/azure-devops/src/teams.ts`, modeled on
  `projects.ts`: `listMyTeams(client, options): Promise<Team[]>` with
  `Team { id, name, projectId, projectName }`, an exported `TEAMS_API_VERSION`, valibot
  validation with `parseResponse(…, 'team list')`, pages of 100 with `$skip` while a page is
  full, at most 5 pages. Path `['_apis', 'teams']`, query `{ $mine: true, $top, $skip }`.
  The default `base: 'organization'` gives `https://dev.azure.com/{organization}/…`. Do not
  use `base: 'account'` or any other host.
- **One function loads direct and team reviews**, used by both the CLI and the web app so
  they cannot drift. Put it in the package (in `pull-requests.ts` or a new sibling) and
  export it. Target shape:

  ```ts
  export const TEAM_REVIEW_CAP = 30

  export interface ReviewRequestsResult extends ReviewerListResult {
    /** Direct and team pull requests together; a pull request may appear twice. */
    pullRequests: PullRequest[]
    teams: {
      /** False when the team list could not be read; then `members` is empty. */
      available: boolean
      /** Why not, for a note. Null when available. */
      error: unknown
      /** Every team of the user (id and name), for `toReviewQueue`. */
      members: ReviewTeam[]
      /** How many teams were queried, and whether more exist than the cap. */
      queried: number
      capped: boolean
      /** Names of queried teams whose list failed. */
      failed: string[]
    }
  }

  export function listReviewRequests(
    client: AzureDevOpsClient,
    userId: string,
    options?: ReviewerListOptions,
  ): Promise<ReviewRequestsResult>
  ```

  Behavior:
  1. Start the direct list (`listPullRequestsForReviewer`) and `listMyTeams` together. A
     failure of the direct list rejects, as today. **Any** failure of `listMyTeams` (every
     error kind, including `network` and `unexpected`) gives `teams.available = false` and
     the direct result alone.
  2. Order the teams: with a project in `options`, teams of that project first (compare
     the option with both `projectId` and `projectName`, without regard to case); then by
     name, A to Z. Take the first `TEAM_REVIEW_CAP`.
  3. Query each taken team with `mapWithConcurrency(…, REVIEWER_CONCURRENCY, …)`:
     - a project in `options` → that project;
     - no project, and the direct list's `scope` is `organization` → organization-wide;
     - no project, and the direct list's `scope` is `projects` (the fallback) → the team's
       own `projectId` only.

     Use the paging of `listAllActive` with `{ reviewerId: team.id }`. **A team list must
     never start the project-by-project fallback.** A failed team list adds the team's name
     to `failed`; it never rejects, even when all of them fail.
  4. `members` holds **all** the user's teams, also those past the cap: a pull request the
     direct list or another team's list returned can still be attributed to them.
  5. Pass `options.signal` to every request, as the existing functions do.
- **Repository targets in the CLI** (`target.repository !== null`) already list every
  active pull request. There, call `listMyTeams` next to `listAllActivePullRequests` and
  pass the teams to `toReviewQueue`. No per-team requests, no cap. A `listMyTeams` failure
  gives the unreadable-teams note and the list as today.
- **CLI output**: every team name and every reason goes through `sanitizeTerminalText`
  before printing or measuring. Team names come from Azure DevOps and can hold escape
  sequences.
- **Picker row**: keep `statusWord` and its colors. Add a text function (for example
  `statusText(item)`) that returns `via {team}`, `{word} · via {team}`, the word, or `''`,
  and use it for the column width and the cell. Cap the status column at 28 columns. A cell
  with no status word is painted dim (SGR `2`). Color is never the only signal.
- **Web**: `InboxRow` gains the team name (`team: string | null`), filled by `reviewRows`
  from `entry.team`. `rowBadges` puts `viaTeam` first for a team row and words the vote with
  the `team…` strings. `InboxList` for **To review** gains what the notices need (teams
  unreadable, capped with the count, failed team names). Do not add a second query or a
  second cache key: `toReviewQuery` keeps its key and calls `listReviewRequests`.
- **Notes do not hide data**: a note is extra text. It never replaces rows that loaded.
- **No new host, no new permission, no new dependency.** Do not touch the Content Security
  Policy, the token endpoint, or the extension.
- **Existing fakes answer every unknown URL with a pull request list.** For example
  `apps/cli/src/review-queue-loader.test.ts` returns `{ value: [pullRequest(…)] }` for any
  path that is not `connectionData`. After this plan the loader also calls `_apis/teams`.
  Make each affected fake answer `/_apis/teams` with `{ value: [] }`, so existing
  expectations about `notes` and request counts stay true. The preload in
  `apps/cli/scripts/pack-check.ts` (lines 22-37) answers only `/contoso/_apis/connectionData`
  and `/contoso/_apis/git/pullrequests`; give it `/contoso/_apis/teams` too, so the packed
  CLI never sends that request to the real network. The browser mock needs an
  `_apis/teams` route that answers an empty list by default, or every existing browser test
  would show the unreadable-teams notice.
- **Live checks need the owner.** Do not run `az login`. Do not create tokens. Adding a team
  as reviewer to a pull request is a write: do it only when the owner approves and names a
  scratch pull request. Report each live item as run or NOT RUN.

## Scope

**In scope**:

- `packages/azure-devops/src/teams.ts` (create) and `teams.test.ts` (create).
- `packages/azure-devops/src/pull-requests.ts` (or a new sibling module) for
  `listReviewRequests`, with tests in `pull-request-list.test.ts`.
- `packages/azure-devops/src/review-queue.ts` and `review-queue.test.ts`.
- `packages/azure-devops/src/index.ts` (exports).
- `packages/azure-devops/scripts/live-check.ts` (a read-only `AZDO_ONLY=teams` section).
- `apps/cli/src/review-queue-loader.ts` and `review-queue-loader.test.ts`.
- `apps/cli/src/picker/format.ts`, `picker.ts`, their tests, and
  `apps/cli/src/testing/queue-items.ts` (a `team` override).
- `apps/cli/src/run.test.ts` and `apps/cli/scripts/pack-check.ts`: only to make their fakes
  answer `_apis/teams`.
- `apps/web/src/features/inbox/inbox.ts`, `queries.ts`, `components/inbox.tsx`,
  `inbox.test.ts`.
- `apps/web/src/i18n/messages/inbox.tsx` (three languages).
- `apps/web/e2e/inbox.spec.ts`, `e2e/fixtures/inbox.ts`, `e2e/support/mock-azure-devops.ts`.
- `docs/cli.md`, `docs/reviewing.md`, `CONTRIBUTING.md` (the new live-check row),
  `apps/cli/README.md` only if it repeats the changed sentences.
- `apps/cli/src/setup.ts` (`PAT_SCOPES`) and `docs/sign-in-and-security.md`: **only if** the
  live check shows that a Code-only token is refused (F2). Then add one optional line:
  `Project and Team: Read (optional: lists reviews assigned to your teams)`. If that check
  is NOT RUN, leave both files alone and say so in the executor notes.
- `.factory/plans/README.md` (this plan's status row only).

**Out of scope**:

- Reviewers that are security groups or Entra groups (see "Azure DevOps facts").
- **Created by me**, the vote summary, and every page outside the inbox.
- The `--list` line format.
- Remembering team membership between runs or across browser sessions.
- The Content Security Policy, the local server, the browser extension.
- The "Deferred" list in `.factory/plans/README.md` and `ROADMAP.md`: the coordinator owns
  their wording.

## Git workflow

Work on the current branch. Do not commit, push or open a pull request unless the operator
says so. Commit messages in this repository are one imperative sentence
(`git log --oneline`: "Add Copilot summaries and polish review navigation").

## Steps

1. **Queue rule.** Extend `ReviewQueueEntry` and `toReviewQueue` as described. Existing
   tests must pass unchanged.
2. **Teams read.** `teams.ts` with `listMyTeams`, exported from `index.ts`.
3. **Loader in the package.** `listReviewRequests` with the cap, the ordering, the scope
   rule and the failure rules.
4. **CLI.** In `loadReviewQueue`: a non-repository target calls `listReviewRequests`; a
   repository target calls `listMyTeams` beside its list. Pass the teams to `toReviewQueue`.
   Add the three notes. Picker: status text, 28-column cap, filter by team name.
5. **Web.** `toReviewQuery` calls `listReviewRequests`; rows, badges, notices; the three
   languages.
6. **Fakes and docs.** The `_apis/teams` answers in the fakes and the browser mock. In
   `docs/cli.md`, replace "Reviews assigned only to a team you belong to are not listed
   yet." with the new behavior (team rows, `via {team}`, the team's vote, the cap, the
   unreadable-teams note, groups that are not teams are not listed), and update the
   sentence that defines the queue. In `docs/reviewing.md`, update the **To review** bullet
   the same way. Add the live-check row to `CONTRIBUTING.md`.
7. **Live check.** Add the `AZDO_ONLY=teams` section to `live-check.ts`, following the
   pattern of `onlyMerge` and `onlyConflicts` (lines 134-163 and 239-280). It is read-only
   and prints status codes, counts and field names, never team names, tokens or titles:
   - L1 (F1): `teams?$mine=true` with `TEAMS_API_VERSION`: status, item count, field names.
     On a version refusal, try `7.1-preview.2` and `7.2-preview.3` and report which answers.
   - L2 (F1): `$top=1`, then `$skip=1`: does paging work.
   - L3 (F2, F5): the same call with the token in use; report the status. When the owner
     supplies a Code-only token as well, report its status and whether the answer carries
     `access-control-allow-origin`.
   - L4 (F5): a preflight and a GET with `Origin: http://127.0.0.1:4747`, like the existing
     "CORS preflight from a loopback origin" section.
   - L5 (F3): for the first team, `searchCriteria.reviewerId={team id}` organization-wide
     and in the team's project: status and count.
   - L6 (F3, F6; **needs a team reviewer on a pull request, a write by the owner; NOT RUN by
     default**): after the owner adds a team they belong to as reviewer of a scratch pull
     request in the Azure DevOps page, L5 lists that pull request, its reviewer entry has
     `isContainer: true` and the team's id, and the built CLI (`bun run build`, then
     `node apps/cli/dist/cli.js --list`) prints it. The owner's test organization
     (`AZDO_PR_URL` from the owner) accepts a Personal Access Token and refuses Azure CLI
     tokens.
8. **Gates.** `bun run typecheck && bun run lint && bun run test && bun run e2e && bun run pack:check`.

## Test plan

- `packages/azure-devops/src/review-queue.test.ts` (extend; reuse its `pr` and `reviewer`
  helpers):
  - a pull request with only my team as reviewer is in the queue, with `team` set and the
    team's vote and `isRequired`;
  - with a direct entry and a team entry: one entry, no `team`, my vote;
  - I declined directly and my team reviews: not in the queue;
  - the team declined: not in the queue;
  - a team I do not belong to: not in the queue;
  - two of my teams: the required one wins; both optional: the not-voted one wins; then the
    name;
  - team ids compare without regard to case; my own pull request with my team as reviewer
    is excluded;
  - order: a not-voted team row sorts before an approved direct row;
  - without the third argument, results equal today's (the existing tests, unchanged).
- `packages/azure-devops/src/teams.test.ts` (create; model on `projects.test.ts`): the URL
  (`/contoso/_apis/teams`, `$mine=true`, the API version), a bare array and a `{ value }`
  envelope, a full page followed by `$skip`, the page stop, a malformed answer is
  `unexpected`, a 403 is `forbidden`.
- `packages/azure-devops/src/pull-request-list.test.ts` (extend; reuse `fakeAzureDevOps`,
  which records URLs and the most requests in flight):
  - no teams: exactly the direct requests plus one teams request;
  - two teams: one list per team with `searchCriteria.reviewerId={team id}`, in the given
    project, results merged;
  - 35 teams: 30 queried, at most 4 in flight, `capped` true, `members` has 35;
  - with a project: that project's teams are queried first;
  - the organization-wide list refused: each team is queried once, in its own project, and
    no team request goes project by project;
  - the teams request answers 403, 404, a non-JSON body, or throws: `available` false, the
    direct result unchanged, nothing rejects;
  - one team list fails: its name is in `failed`, the others load.
- `apps/cli/src/review-queue-loader.test.ts` (extend): a team review appears as an item
  with `entry.team`; the three notes with their exact text; a repository target puts a team
  review in the `review` section and makes no per-team request; a hostile team name
  (escape sequences) is sanitized in notes.
- `apps/cli/src/picker/format.test.ts` and `picker.test.ts` (extend): `via {team}` alone and
  with a word; the 28-column cap with `…`; rows still exactly `width` columns wide; the
  filter matches the team name; a row without a team is byte-identical to today's.
- `apps/web/src/features/inbox/inbox.test.ts` (extend): `reviewRows` carries the team;
  `rowBadges` gives `via {team}` first and the team vote wording; one pt-BR and one es case
  (the file already has "row details in another language").
- `apps/web/e2e/inbox.spec.ts` (extend) with a fixture pull request whose only reviewer is
  a team (`isContainer: true`) and a mock `_apis/teams` that lists it: the row shows in **To
  review** with the `via …` badge, the count includes it, the quick switcher finds it. A
  second test: `_apis/teams` answers 403 → the direct rows are unchanged and the notice
  shows. Existing tests pass with the default empty team list, including the assertions on
  the number of list requests.
- Gates: the commands in step 8.

## Done criteria

- [ ] With the mocked Azure DevOps, a pull request whose only reviewer is a team of the
      user shows in the picker, in `--list`, and in the browser **To review** tab, marked
      `via {team}` (not in `--list`, whose format is unchanged).
- [ ] A pull request reviewed by the user directly and by their team shows once, without a
      team name (tested).
- [ ] With `_apis/teams` failing in any way, the queue equals today's plus one note
      (tested in the package, the CLI and the browser).
- [ ] 35 teams: 30 queried, at most four at once, and a note says so (tested).
- [ ] The organization-wide refusal does not multiply team requests by projects (tested).
- [ ] `en`, `ptBR` and `es` have every new key; `bun run typecheck` exits 0.
- [ ] `bun run lint`, `bun run test`, `bun run e2e`, `bun run pack:check` exit 0.
- [ ] `docs/cli.md` no longer says team reviews are not listed; `docs/reviewing.md` and
      `CONTRIBUTING.md` are updated.
- [ ] `git status --short` shows only in-scope files.
- [ ] The plan row is updated, and each live item L1–L6 is reported as run (with its answer)
      or NOT RUN.

## STOP conditions

These apply when a live check **ran** and contradicted the plan. When no live check can
run, ship on the automated tests and record F1–F6 as unproven in the plan row, as earlier
plans did.

- **F1 is false**: `teams?$mine=true` does not exist, or does not return the user's teams
  with any tried API version. Stop before the CLI and web work. The alternatives (Graph
  memberships on `vssps.dev.azure.com`, or the local server asking on the page's behalf)
  change the Content Security Policy or the rule that the server never calls Azure DevOps
  for the page. The owner decides.
- **F3 is false**: a team's `id` is not its reviewer id, or `searchCriteria.reviewerId` with
  a team id returns nothing for a pull request that has that team as reviewer. Stop: the
  approach does not find team reviews.
- **F5 is false for a working token**: the browser cannot call the endpoint cross-origin.
  Finish the package and the CLI, leave the browser inbox as it is today, and report it. Do
  not route the call through the local server.
- A step needs a change to the Content Security Policy, the token endpoint, or a new host.
- The live check needs a write (L6) and the owner has not approved it: skip L6, do not stop.

## Maintenance notes

- The browser inbox repeats `1 + teams` extra requests per organization every 2 minutes.
  If users report throttling, cache `listMyTeams` for longer (its own query with a long
  `staleTime`) before lowering the cap.
- If Azure DevOps adds one "assigned to my teams" search criterion to the REST API, replace
  the per-team lists with it and remove the cap.
- Security groups and Entra groups as reviewers remain unlisted. If users ask, it needs a
  membership source that the Content Security Policy allows.
- `listReviewRequests` is the one place the CLI and the web app load reviews from. A later
  inbox filter or "mentions me" list should extend it, not call the list functions again.
- A reviewer should check: no existing test expectation was loosened to make room for the
  teams request; team names are sanitized everywhere in the terminal; the status column cap
  keeps the title readable on an 80-column terminal.
