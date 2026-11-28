# Plan 011: Inside an Azure Repos clone, `npx azdiffs` lists that repository's pull requests, with the current branch's first

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` (at planning time there were no commits and
> everything was untracked). Confirm `apps/cli/src/args.ts` (`parseServe`, `PickOptions`),
> `apps/cli/src/run.ts` (`pick`, `startSession`), `apps/cli/src/review-queue-loader.ts`
> (`resolveTargets`, `loadReviewQueue`), `apps/cli/src/picker/{format,picker}.ts` (`QueueItem`,
> `pickerMessage`) and `packages/azure-devops/src/pull-requests.ts` (`listPullRequestPage`,
> `listActivePullRequests`) still have the shapes quoted below.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (read-only. It changes only what the no-URL picker lists)
- **Depends on**: Plan 004 (picker, queue loader), Plan 003 (saved settings). Both DONE.
- **Category**: direction
- **Planned at**: no commits on `main`, 2026-11-28

## Why this matters

A developer usually runs `npx azdiffs` from inside the repository they work on, and today
the picker shows every pull request waiting for them across the organization's default
project. They then have to filter by hand, or pass `--org`/`--project` and still see other
repositories. Reading the clone's git remote gives the organization, project and repository
for free. The pull request for the branch they have checked out is usually the one they want
(their own, to read feedback, or a colleague's branch they checked out to review), so it
comes first.

## Decisions already made (owner, 2026-11-28)

- Inside a clone whose remote is Azure DevOps, the picker lists **the pull requests in this
  repository that wait for your review** (the existing queue rules), **plus the active pull
  request whose source is the current branch, pinned first**, even if you wrote it or are
  not a reviewer.
- `--org`, `--project` and `--all-projects` keep their meaning and **turn detection off**.
  A new `--no-repo` flag turns it off without changing anything else.

## Product contract (after this plan)

```
~/src/payments-api (feature/retry) $ npx azdiffs
Pull requests in payments-api (3)
› !1240  Retry tenant events on 429        this branch   you        2h
  !1234  Batch tenant event processing                   Ana Souza  1d
  !1229  Drop legacy retry helper          waiting       Rui Lima   3d
  ──────
  Open azdiffs in the browser
```

- **Detection applies only to the no-URL picker** (`kind: 'pick'`), including `--list`
  and piped output. `azdiffs <url>`, `--web`, `setup` and `config` are unchanged.
- **Not in a git repository, git not installed, no Azure DevOps remote, or detection off**
  → today's behavior, unchanged, with no extra output.
- **Remote's organization is saved** → one target `{ organization, project, repository }`,
  signed in with that organization's saved method.
- **Remote's organization is not saved, and others are** → today's behavior, plus one stderr
  note before the list: `This repository is in <org>, which is not set up. Showing <default>.
  Run: npx azdiffs setup --org <org>`.
- **Nothing saved yet (first run)**:
  - In a terminal: the setup wizard starts with `organization` and `project` pre-filled from
    the remote (`runSetup({ organization, project, auth: null, tenant })`). It asks only for
    the sign-in method. Then the repository list shows.
  - Without a terminal: `Run: npx azdiffs setup --org <org> --project <project>`, exit 1.
- **Heading**: `Pull requests in <repository> (n)` instead of `Pull requests waiting for your review (n)`.
  The current-branch row shows the status word `this branch` (it takes precedence over the
  other status words) and `you` as the author when you wrote it.
- **Empty**: `Nothing in <repository> is waiting for your review.` then
  `Run npx azdiffs --no-repo to see every repository.` (stdout in a terminal, stderr when piped, exit 0. Same split as today.)
- **`--list` lines**: unchanged format (`URL<TAB>title<TAB>author`). The current-branch pull request is the first line.
- `--no-repo` combined with a pull request URL or `--web` is an error, the same way the other
  list-only options are (`listOption` in `parseServe`).

## Current state

- `apps/cli/src/args.ts`: `parseServe` builds `PickOptions { port, open, tenant, organizations, project, list }`.
  List-only options set `listOption ??= flag` so they are rejected next to a URL or `--web`.
  `USAGE` documents every flag. `--no-repo` goes there and in `apps/cli/README.md` "Usage".
- `apps/cli/src/run.ts` `pick()`: `startSession(tenant, deps, true)` (runs setup on first
  run), `resolveTargets(settings, options)`, `loadReviewQueue({ targets, getClient })`, then
  the picker or `listLine` output. `RunDependencies` is the injection seam for everything
  external (fetch, terminal, settings, `getAzCliToken`). Add the git probe there too.
- `apps/cli/src/review-queue-loader.ts`: `ReviewTarget { organization, project }`. For each
  target: `getAuthenticatedUser` → `listPullRequestsForReviewer(client, user.id, { project })`
  → `toReviewQueue(listed.pullRequests, user.id)`. Results are merged and sorted with
  `compareReviewQueueEntries`. `failureReason` maps errors to short, terminal-safe text.
- `packages/azure-devops/src/pull-requests.ts`: `listPullRequestPage` builds the path
  `[project, '_apis', 'git', 'pullrequests']` (or org-wide) with
  `searchCriteria.status/reviewerId/creatorId`, `$top`, `$skip`. `listActivePullRequests`
  pages through them (100 per page, 10 pages max) and handles the org-wide fallback.
- `packages/azure-devops/src/review-queue.ts` `toReviewQueue`: drops your own pull requests and
  those where you are not a direct reviewer or declined. That is why the current-branch pull
  request must be fetched and added separately.
- `apps/cli/src/picker/format.ts`: `QueueItem { organization, entry: ReviewQueueEntry }`,
  `statusWord(entry)`, `formatRow`. Every Azure DevOps string goes through `sanitizeTerminalText`.
- `apps/cli/src/picker/picker.ts`: `pickerMessage(count)`, `runPicker({ items, notes, ... })`.
- `packages/azure-devops/src/az-cli/runner.ts`: the existing "run an executable with fixed
  args, no shell, timeout, bounded output" helper. Model the git runner after it. Reuse
  `runProcess` directly if its signature fits (it does: `stdio` ignores stdin, which is right for git).
- `packages/azure-devops/src/url.ts`: `parsePullRequestUrl` handles `dev.azure.com/{org}/...`,
  `{org}.visualstudio.com/[DefaultCollection/]...`, and `_git/{repo}` without a project
  (project = repository). The new remote parser lives next to it and follows the same rules.

### Azure DevOps remote URL forms the parser must accept

| Remote | org / project / repository |
|---|---|
| `https://dev.azure.com/contoso/Payments/_git/payments-api` | contoso / Payments / payments-api |
| `https://contoso@dev.azure.com/contoso/Payments/_git/payments-api` | same (user info ignored) |
| `https://dev.azure.com/contoso/_git/Payments` | contoso / Payments / Payments |
| `https://contoso.visualstudio.com/Payments/_git/payments-api` | contoso / Payments / payments-api |
| `https://contoso.visualstudio.com/DefaultCollection/Payments/_git/payments-api` | same |
| `https://dev.azure.com/contoso/My%20Project/_git/My%20Repo` | contoso / My Project / My Repo (decoded) |
| `https://dev.azure.com/contoso/Payments/_git/_optimized/payments-api` and `/_git/_full/…` | payments-api (skip the `_optimized`/`_full` segment) |
| `git@ssh.dev.azure.com:v3/contoso/Payments/payments-api` | contoso / Payments / payments-api |
| `ssh://git@ssh.dev.azure.com/v3/contoso/Payments/payments-api` | same |
| `contoso@vs-ssh.visualstudio.com:v3/contoso/Payments/payments-api` | same |
| trailing `.git` or `/` on any of the above | stripped |

Anything else (GitHub, GitLab, a local path, `file://`) → null. Lower-case the organization
(saved organizations are lower-case). Keep the project and repository as written, since they
are used in URLs and compared case-insensitively.

### Azure DevOps facts (REST 7.1)

- Repository-scoped list: `GET {org}/{project}/_apis/git/repositories/{repositoryId}/pullrequests`
  takes the same `searchCriteria.*` parameters. `repositoryId` accepts the repository name in
  practice. Confirm with the live check. If a name is refused, fall back to the project-level
  list and filter by `pullRequest.repository.name` (case-insensitive).
  https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/get-pull-requests
- `searchCriteria.sourceRefName=refs/heads/<branch>` with `searchCriteria.status=active`
  finds the current branch's pull request. More than one (different targets) is possible:
  pin all of them, newest first.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Package check | `bun run pack:check` | passes (the packed CLI's `--list` case runs outside any repository) |
| Manual, fakes | `bun run build`, then from a scratch `git init` folder with `git remote add origin https://dev.azure.com/contoso/Payments/_git/payments-api`: `node <repo>/apps/cli/dist/cli.js --list` | uses the repository target (observe with the e2e fake or a fetch preload, as `pack-check.ts` does) |
| Live (owner's PAT, org skox00) | from a clone of a skox00 repository: `node apps/cli/dist/cli.js --list` | lists that repository's queue. NOT RUN without the owner |

## Implementation rules relevant to this plan

- **Running git safely**: the current directory may be an untrusted clone. Run git with a
  fixed argument list, no shell, a 2-second timeout, and `-c core.fsmonitor=false`. Use only
  commands that do not read the index or run hooks:
  - `git rev-parse --is-inside-work-tree`
  - `git config --get-regexp ^remote\..*\.url$`
  - `git symbolic-ref --quiet --short HEAD` (fails on detached HEAD → no branch)
  - `git rev-parse --abbrev-ref --symbolic-full-name @{upstream}` (fails without upstream)

  Never run `git status`, `git diff` or `git fetch`. Any failure (not found, timeout,
  non-zero exit) means "no repository", silently.
- **Which remote**: the current branch's upstream remote, else `origin`, else the first
  remote in `git config` order whose URL parses. A non-Azure upstream (for example a GitHub
  mirror) falls through to the next rule.
- **Parsing is pure** and lives in `packages/azure-devops/src/url.ts` (or a sibling
  `remote-url.ts` exported from `index.ts`) as `parseRemoteUrl(url): RepositoryRef | null`,
  with `RepositoryRef { organization, project, repository }`. Never echo a remote URL in output:
  it can hold a token as user info (`https://user:PAT@dev.azure.com/...`). Print only the
  parsed, sanitized names.
- **Client package**: add an optional `repository?: string` to `ListPullRequestsParams` /
  `ReviewerListOptions`, and a `sourceRefName?: string` criterion. When a repository is
  given, a project is required, and the path is
  `[project, '_apis', 'git', 'repositories', repository, 'pullrequests']`. Keep the org-wide
  fallback logic untouched for the existing callers.
- **Loader**: `ReviewTarget` gains `repository: string | null` and `branch: string | null`.
  For a repository target, load the reviewer list for that repository and, when `branch` is
  set, the active pull requests with `sourceRefName = refs/heads/<branch>`, in parallel. Branch
  pull requests go first (newest first) with a marker (for example `QueueItem.currentBranch: true`).
  The queue follows, without duplicates (same repository id + pull request id). Partial
  failure: if the branch lookup fails and the queue succeeds, show the queue and add a note.
- **Picker rows** for a branch pull request: there is no `ReviewQueueEntry` vote when you are
  not a reviewer. Build one with your vote if you are a reviewer, else vote 0, group
  `not-voted`, `isRequired: false`. Show `this branch` as the status word. Show `you` when
  `author.id` equals the signed-in user's id.
- Sanitize every Azure DevOps and git-derived string with `sanitizeTerminalText` before printing.
- Put all git access behind an injectable `RunDependencies.readRepository?: () => Promise<RepositoryContext | null>`
  (default: the real git probe with `process.cwd()`), so `run.test.ts` never shells out.

## Scope

**In scope**:
- `packages/azure-devops/src/url.ts` (or new `remote-url.ts`) + tests, `index.ts` export.
- `packages/azure-devops/src/pull-requests.ts` (repository path, `sourceRefName`) + `pull-request-list.test.ts`.
- `apps/cli/src/git-repository.ts` (create): the git probe, returning `{ remote: RepositoryRef, branch: string | null } | null` + `git-repository.test.ts` (fake runner. One test may use a real `git init` in a temp folder, skipped when git is missing).
- `apps/cli/src/args.ts` (`--no-repo`, `PickOptions.useRepository: boolean`, USAGE) + `args.test.ts`.
- `apps/cli/src/review-queue-loader.ts` (repository targets, branch pull requests, the not-saved note) + tests.
- `apps/cli/src/run.ts` (wire detection into `pick`, first-run pre-fill, empty-state text) + `run.test.ts`.
- `apps/cli/src/picker/format.ts`, `picker.ts` (heading, `this branch`, `you`) + tests.
- `apps/cli/src/main.ts` (pass the real probe), `apps/cli/README.md` (Usage, one paragraph).
- `.factory/plans/README.md` (status row).

**Out of scope**:
- The browser inbox and `--web`. A "this repository" view in the browser is a separate feature.
- Opening the branch's pull request directly without the picker (a possible later `azdiffs .`).
- Reading `.git/config` files directly. Use git, so worktrees, `includeIf` and `insteadOf` work.
- Team-assigned reviews (still deferred; `toReviewQueue` keeps direct reviewers only).

## Steps

1. **Remote parser** in the client package, with the table above as test cases.
2. **Client list options**: repository path and `sourceRefName`, with tests for the URL and query built.
3. **Git probe** in the CLI, behind a runner seam. Remote selection rules, detached HEAD, git missing.
4. **Args**: `--no-repo`. Detection is on only when no `--org`/`--project`/`--all-projects`/`--no-repo` was given.
5. **Loader + run**: repository target resolution (saved / not saved / nothing saved), branch
   pull requests first, dedupe, notes, heading and empty text, `--list` ordering.
6. **Picker formatting**: `this branch`, `you`, heading.
7. **Verification**: all gates. The manual fake run in a scratch repository. Record the live check as NOT RUN unless the owner runs it.

## Test plan

- `remote-url.test.ts` (or in `url.test.ts`): every row of the table, plus rejects GitHub,
  `file://`, a bare path, a `dev.azure.com` URL without `_git`, and an org URL. A URL with
  `user:token@` parses, and the result does not include the token.
- `pull-request-list.test.ts`: the repository path with an encoded name (`My Repo` →
  `repositories/My%20Repo`), `searchCriteria.sourceRefName`, and the existing project and
  org-wide paths unchanged.
- `git-repository.test.ts`: upstream remote preferred; `origin` next; first Azure remote
  next; GitHub-only → null; detached HEAD → branch null; runner `not-found`/timeout → null;
  the args passed include `-c core.fsmonitor=false` and never `status`/`diff`/`fetch`.
- `args.test.ts`: `--no-repo` sets `useRepository: false`; `--org`/`--project`/`--all-projects`
  also turn it off; `--no-repo` with a URL or `--web` is rejected.
- `review-queue-loader.test.ts` (model after the existing file's fake client): repository
  target calls the repository path; branch pull request first even when authored by me;
  branch pull request that is also in the queue appears once (first); branch lookup failure → queue + note.
- `run.test.ts` (model after the existing pick tests): saved org → repository heading and
  rows; unsaved org with others saved → note + default behavior; nothing saved + terminal →
  setup called with pre-filled org/project; nothing saved + no terminal → hint, exit 1; empty
  repository queue → the two lines; `--list` puts the branch pull request first; outside a
  repository → output byte-identical to today's tests.
- Gates: `bun run typecheck && bun run lint && bun run test && bun run pack:check`.

## Done criteria

- [ ] From a scratch `git init` folder with an Azure DevOps `origin` (fake Azure DevOps),
      `azdiffs --list` lists that repository's pull requests with the current branch's first.
      From a folder with no repository, output matches today's.
- [ ] `--no-repo`, `--org`, `--project`, `--all-projects` turn detection off (tested).
- [ ] No remote URL is ever printed. The git probe never runs `status`, `diff` or `fetch` (tested).
- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run pack:check` exit 0.
- [ ] `USAGE` and `apps/cli/README.md` describe the repository behavior and `--no-repo`.
- [ ] Plan row updated. The live check against skox00 is reported as run or NOT RUN.

## STOP conditions

- The repository-scoped endpoint refuses repository names live, and filtering the
  project-level list is not possible either (for example the project list is capped below the
  repository's pull requests). Report it before changing the picker contract.
- Pre-filling setup needs changes to `runSetup`'s prompts beyond passing options. Ship
  without the pre-fill (show the hint `npx azdiffs setup --org <org> --project <project>`) and report it.

## Maintenance notes

- If team-assigned reviews are added to `toReviewQueue`, the repository queue gets them for free.
- A later `azdiffs .` (open the current branch's pull request directly) can reuse
  `git-repository.ts` and the `sourceRefName` lookup.
- Reviewers should check that the not-a-repository path makes no visible change and adds at
  most one 2-second git timeout in the worst case.

## Executor notes (2026-11-28)

**Result**: implemented and verified with fakes. Live check against skox00 NOT RUN.

Adaptations:
- `parseRemoteUrl` / `RepositoryRef` live in `packages/azure-devops/src/url.ts` (next to
  `parsePullRequestUrl`, sharing its host constants and `splitPath`), tests in `url.test.ts`,
  exported from `index.ts`. Also accepts `ssh://…:22/v3/…` and percent-encoded SSH paths.
- The rule "a repository needs a project" has one owner, the path builder in
  `listPullRequestPage`: it throws `unexpected` before any request (also refuses the
  organization-wide fallback, since `unexpected` without a status is not a refusal).
- `RunDependencies.readRepository` is optional and **omitted means no detection** (not the
  real probe), so `run.test.ts` and any other embedder never spawn git. `main.ts` passes
  `readRepository({ cwd: process.cwd() })`.
- The probe runs `git -C <cwd> -c core.fsmonitor=false …` with `runProcess` from
  `@azdiffs/azure-devops/az-cli`. The four allowed commands run in parallel, so the worst
  case is one 2-second timeout. A remote whose organization fails `isValidOrganizationName`
  is ignored. When the upstream is on the chosen remote, the upstream branch name (not the
  local one) is used for `sourceRefName`.
- Branch lookup: one page of `listPullRequests` with `repository`, `status=active` and
  `sourceRefName` (no `$top`), run in parallel with the reviewer list. A failed lookup adds
  the note `<org>: could not look up the pull request for branch <b> (<reason>)`.
- `QueueItem` gained optional `currentBranch` and `authoredByMe`; `statusWord` now takes the
  `QueueItem` (it needs `currentBranch`). `this branch` is cyan (SGR 36) when color is on.
- `failureReason` says `repository <project>/<repo> not found` for a repository target.
- No-terminal first-run hint quotes a project with spaces: `--project "Big Project"`
  (Azure DevOps project names cannot hold `"`).
- Not implemented: the "repository name refused → filter the project list" fallback. It
  depends on the live check; the Git REST API takes names for `repositoryId`.

Verification (scoped, as the coordinator asked; root gates left to the coordinator):
- `packages/azure-devops`: `bun test` 214 pass; `tsc -p tsconfig.json`, `tsconfig.test.json`,
  `tsconfig.az-cli.json` exit 0.
- `apps/cli`: `bun test src/args.test.ts src/run.test.ts src/review-queue-loader.test.ts
  src/git-repository.test.ts src/picker` 120 pass (git-repository includes a real `git init`
  test, skipped without git); `tsc -p tsconfig.json` and `-p tsconfig.test.json` exit 0.
- `biome check` on every touched file: clean.
- Manual, fakes: scratch `git init --initial-branch=feature/retry` with origin
  `https://dev.azure.com/contoso/Payments/_git/payments-api`; ran the real `main()` from
  source (`bun --preload <fake-fetch> entry.ts --list`, fake `AZDIFFS_AZ_PATH`). Inside the
  clone: both requests go to `…/repositories/payments-api/pullrequests` and `!1240` (the
  branch's, authored by me) is the first line. `--no-repo` and a non-repository folder: the
  organization-wide request and output, as before. In a pty the picker shows
  `Pull requests in payments-api (3)` and `!1240 … this branch  you`.
- NOT RUN: `bun run build`, `pack:check`, `e2e` (shared output dirs), live skox00 check.
