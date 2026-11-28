# Plan 004: Make `npx azdiffs` list the pull requests waiting for your review and open the one you pick

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plan 003 is DONE: `azdiffs setup`
> saves organizations with a default project and sign-in method, `apps/cli` has
> `settings.ts`, `credentials.ts` (`credentialSourceFor`), and `prompts/promptSelect`,
> and `packages/azure-devops` has `getAuthenticatedUser` and `listProjects`.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the all-projects path uses an undocumented organization-wide listing; terminal input handling must behave on macOS, Linux, and Windows)
- **Depends on**: `.factory/plans/003-setup-and-saved-settings.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

Starting a review should not require hunting for a link. After this plan, a
reviewer types `npx azdiffs`, sees the pull requests waiting for them in the
organization and project they saved during setup, picks one with the arrow keys,
and the browser opens on it.
`npx azdiffs <pull request URL>` keeps working exactly as before for the case where
the link is already in hand.

## Current state

After Plans 001–003:

- `apps/cli` (published name `azdiffs`; Node ≥ 20; one bundled file with no runtime
  dependencies; no Bun APIs) has `args.ts` (pure argument parsing), `cli.ts`
  (entry), `server.ts`, `open-browser.ts`, `launch-key.ts`, `token-endpoint.ts`,
  `settings.ts`, `credentials.ts`, `setup.ts`, and `prompts/` (`promptText`,
  `promptSecret`, `promptSelect` with arrow keys, type-to-filter, a scrolling window,
  replaceable row rendering, injected streams, terminal restoration).
- Saved settings (`Settings`): `defaultOrganization` and, per organization,
  `project` (a name, or `null` for all projects) and a sign-in method (Azure CLI or
  PAT). `credentialSourceFor(organization, settings).getAuthorization()` returns the
  `Authorization` header value for either method.
- `azdiffs` with no URL and no saved settings runs the setup wizard in a terminal,
  then prints `Setup complete. Run: npx azdiffs`. This plan replaces that hand-off
  with the picker.
- Current behavior: `azdiffs <url>` validates the URL with `parsePullRequestUrl`,
  checks sign-in for that organization (exit 1 with guidance on failure), starts the server
  on `127.0.0.1:4747` or reuses a running instance found through `GET /api/health`,
  and opens `http://127.0.0.1:<port><toAppPath(ref)>#key=<launch key>`.
  `azdiffs` with no URL and saved settings opens the home page the same way.
- `packages/azure-devops`: `createAzureDevOpsClient({ organization, getAuthorization, fetch? })`
  (GET retries only; origin allow-list of `dev.azure.com` and `app.vssps.visualstudio.com`),
  `getAuthenticatedUser(client)` (per-organization user id from `connectionData`;
  works with both sign-in methods), `listProjects`, `getPullRequest`, `toAppPath`.
  `getProfile` and `listOrganizations` exist but need an Entra token, so this plan does not use them.
  Responses are schema-validated and mapped to the package's own types.
- `bun run pack:check` proves the packed tarball runs under plain Node.

### Azure DevOps facts (Microsoft Learn, REST 7.1)

**Listing pull requests**

`GET https://dev.azure.com/{organization}/{project}/_apis/git/pullrequests?api-version=7.1`

- `searchCriteria.status` (`active` default), `searchCriteria.reviewerId`,
  `searchCriteria.creatorId` (user id GUIDs), `$top`, `$skip`.
- The docs mark `{project}` as required. The same path without a project
  (`/{organization}/_apis/git/pullrequests`) for an organization-wide list is
  undocumented; **confirm with the live check**. Fallback: list projects with
  `GET https://dev.azure.com/{organization}/_apis/projects?$top=&api-version=7.1`
  and query each project.
- `searchCriteria.reviewerId` matches pull requests where that identity is a
  reviewer. Reviews assigned only through a team are matched by the team's id, not
  the user's, so they do not appear. That is accepted for this version.
- Samples wrap results as `{ value, count }` (the client's envelope helper handles both forms).
- Each item includes `pullRequestId`, `title`, `isDraft`, `mergeStatus`,
  `creationDate`, `createdBy { id, displayName }`,
  `repository { name, project { name } }`, and `reviewers[]` with
  `id`, `vote` (10 approved, 5 approved with suggestions, 0 no vote, −5 waiting for author, −10 rejected), `hasDeclined`, `isRequired`.
- `description` is truncated to 400 characters in list results; the picker does not show it.
- Rate limit: 200 TSTUs per identity per sliding 5 minutes; throttled calls return `429`.

**Identity** (from Plan 002): the user's id differs per organization and comes
from `getAuthenticatedUser(client)` for that organization.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Package check | `bun run pack:check` | passes |
| Run the built tool | `bun run build && bun run start` | the picker appears in the terminal |
| Live check (uses the operator's `az login`) | `bun run build && node apps/cli/dist/cli.js --list` | prints the operator's real review queue |

## CLI contract after this plan

```
azdiffs [pull-request-url] [options]

  pull-request-url     Open this pull request directly.
  (no url)             List pull requests waiting for your review and pick one.

      --org <name>     Look in this saved organization instead of the default (repeatable)
      --project <name> Look in this project instead of the saved default
      --all-projects   Look across the whole organization
      --list           Print the list and exit, without the interactive picker
      --web            Skip the list and open azdiffs' home page in the browser
      --tenant <t>     Microsoft Entra tenant to request the token for
  -p, --port <n>       Port to listen on (default 4747)
      --no-open        Do not open the browser; print the URL only
  -h, --help
  -v, --version
```

`azdiffs <url>` is unchanged. Everything below describes the no-URL path.

**Flow**

1. Load settings. With none saved: in a terminal, run the setup wizard and
   continue; otherwise print `Run: npx azdiffs setup` and exit 1.
2. Choose where to look: the `--org` values if given (each must be saved; otherwise
   `{name} is not set up. Run: npx azdiffs setup --org {name}` and exit 1), else the
   default organization. For each, the project is `--project`, else the saved
   default project, else all projects (also forced by `--all-projects`).
3. For each organization (at most 4 at a time): check sign-in with its saved
   method, get the user's id, then list active pull requests with
   `searchCriteria.reviewerId`. With a project, use the documented per-project
   endpoint. Without one, use the organization-wide path or its fallback (see rules).
   Show a single status line while loading (`Loading pull requests…`), only when stdout is a terminal.
4. Build the review queue (rules below) and show the picker.
5. On selection: start or reuse the server and open the browser on that pull
   request, exactly as `azdiffs <url>` does. The process then behaves as it does
   today (foreground server, or exit 0 when an instance was reused).

**Review queue rules**

- Include a pull request when the user is a reviewer, is not its author, and has not declined.
- Order: not yet voted (`vote` 0) first; then waiting for author (−5) and rejected (−10);
  then approved (10, 5). Drafts go after non-drafts within each group. Newest
  `creationDate` first within the same rank.
- One organization failing does not hide the others. Failed organizations are
  listed under the picker as `{organization}: could not load ({reason})`.

**Picker**

```
? Pull requests waiting for your review (3)
❯ payments-api  !1234  Batch tenant event processing        Ana Souza    2d
  payments-api  !1229  Fix retry backoff            draft   João Lima    4d
  web-portal    !88    Upgrade router            approved   Li Wei       1w
  ─────────────────────────────────────────────────────────────────────────
  Open azdiffs in the browser

↑↓ move · type to filter · enter open · esc quit
```

- Columns: repository, `!id`, title, a status word when relevant (`draft`,
  `conflicts`, `approved`, `waiting`, `rejected`), author, age. When more than one
  organization is shown, prefix the repository with `{organization}/`.
- The title is the only column that shrinks; truncate it with `…` so no row wraps
  at the current terminal width. Re-layout on terminal resize.
- Keys: Up/Down, PageUp/PageDown, Home/End move. Typing filters by title,
  repository, author, or id (so letters are never movement keys); Backspace edits
  the filter. Enter opens. Esc or Ctrl+C quits with exit code 0 and no server started.
- At most 10 rows are visible; the list scrolls.
- The last entry, "Open azdiffs in the browser", opens the home page (same as `--web`).
- Status is never conveyed by color alone; color is used only when stdout is a
  terminal and `NO_COLOR` is unset.
- On every exit path the terminal is restored (raw mode off, cursor shown).

**Without an interactive terminal** (stdin or stdout is not a TTY), and with `--list`:
print one line per pull request and exit 0, no picker, no server:

```
https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234	Batch tenant event processing	Ana Souza
```

(tab-separated: URL, title, author). Failed organizations go to stderr.

**Empty queue**: print `Nothing is waiting for your review.` and a hint line
(`Open a pull request directly: npx azdiffs <url>`), exit 0. No picker.

## Implementation rules relevant to this plan

- **The bundle rule still holds**: the published CLI is one file with no runtime
  dependencies and runs under Node ≥ 20.
- **Build the picker on `promptSelect` from Plan 003** (movement, filtering,
  scrolling, terminal restoration). This plan supplies the row rendering, the
  separator and the extra last entry; extend `promptSelect` rather than writing a second selector.
- Sign-in goes through `credentialSourceFor`; the picker never branches on the sign-in method.
- **Share the list logic with the future browser inbox** (Plan 008). Put it in
  `packages/azure-devops`, not in the CLI:
  - `listPullRequests(client, { project?, status?, reviewerId?, creatorId?, top?, skip? })`
  - `listPullRequestsForReviewer(client, userId, { project? })`: with a project,
    one documented per-project query. Without one: organization-wide when the live
    check shows it works, otherwise a per-project fallback over `listProjects`
    capped at 25 projects with at most 4 concurrent requests, reporting when the cap was hit.
  - `toReviewQueue(pullRequests, currentUserId)`: the pure include-and-order rules above.
- The CLI part is composed from small units with injected dependencies so it can be
  tested without a terminal or network:
  `loadReviewQueue({ targets, getClient })` where a target is `{ organization, project | null }` (fan-out and partial failure),
  `formatRow(item, width)` (pure), `runPicker({ items, input, output })` (keys → selection).
- The access token never reaches stdout, stderr, or any file. Do not add a debug
  flag that prints requests with headers.
- Azure DevOps text (titles, names) is untrusted terminal input: strip control
  characters and escape sequences before printing, so a crafted title cannot move
  the cursor, recolor, or rewrite the screen.
- Width calculation should treat wide characters (CJK, emoji) as two columns; if
  that needs a dependency, a conservative fallback (truncate earlier) is acceptable.
- No shell for any child process. Nothing from Azure DevOps is ever executed or passed to a command line.
- Ages use plain relative units (`3h`, `2d`, `1w`, `5mo`).

## Scope

**In scope**:
- `packages/azure-devops/src/`: `pull-requests.ts` (listing), `projects.ts`, `review-queue.ts`, schemas, tests
- `apps/cli/src/`: `args.ts` (new flags and the no-URL command), `review-queue-loader.ts`,
  `picker/` (`format.ts`, `picker.ts`, `sanitize.ts`), `cli.ts` wiring, tests
- `README.md` usage section; `apps/cli/README.md` if one exists
- `.factory/plans/README.md` (status row)

**Out of scope**:
- The browser inbox, "created by me", and the quick switcher (Plan 008).
- Team-assigned reviews. Remembering organizations or preferences between runs.
- Voting, commenting, or any write from the terminal.
- A full-screen terminal interface. JSON output.

## Git workflow

- Branch `factory/004-terminal-review-picker` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push, open a pull request, or publish unless instructed.

## Steps

### Step 1: Listing in the client package

Add `listPullRequests`, `listPullRequestsForReviewer`, `toReviewQueue` with unit
tests (`listProjects` exists from Plan 003). Extend
`packages/azure-devops/scripts/live-check.ts` to report whether the project-less
list endpoint works for the organization in `AZDO_PR_URL` and which fields list items carry.

### Step 2: Queue loading in the CLI

Resolve targets from settings and flags, then `loadReviewQueue`: per-organization
sign-in and user id → pull requests → `toReviewQueue`, with the concurrency cap
and per-organization error capture.

### Step 3: Picker

`sanitize.ts`, `format.ts`, `picker.ts`, to the "Picker" contract above.

### Step 4: Wire into `cli.ts`

No URL → the flow above; `--list` and non-TTY → plain output; `--web` → previous
no-URL behavior. Update `--help` text and the README.

### Step 5: Verification

Automated tests are the main evidence (see Test plan). Then, with `az login` done:
run `node apps/cli/dist/cli.js --list` and compare with the "Assigned to me" list
in Azure DevOps; run the picker in a real terminal and open one pull request.
Record in Maintenance notes whether organization-wide listing worked. Report
these as NOT RUN if `az` is missing or not logged in.

## Test plan

Unit:
- `toReviewQueue`: own pull requests excluded; declined excluded; ordering across
  vote groups, drafts, and dates; a pull request where the user is not a reviewer is excluded.
- `listPullRequestsForReviewer`: with a project → exactly one request to the
  per-project endpoint; organization-wide path; fallback path with 30
  projects queries 25, never more than 4 at once, and reports the cap; query parameters encoded.
- `loadReviewQueue`: two organizations where one fails → the other's items plus one
  failure record.
- Target resolution: default organization and its saved project; `--org` twice;
  `--project` overrides; `--all-projects` gives `null`; an organization that is not saved → the setup guidance, exit 1.
- Both sign-in methods: an Azure CLI organization and a PAT organization each send their own `Authorization` value.
- `formatRow`: fits exactly at widths 60, 80, 120; long title truncated with `…`;
  organization prefix only with several organizations; status words.
- `sanitize`: escape sequences, carriage returns, and other control characters removed from titles and names.
- `runPicker` with fake input and output streams: Down, Enter selects the second
  item; typing filters and Enter selects the first match; Backspace restores;
  Esc and Ctrl+C resolve to "quit"; the last entry resolves to "open home";
  raw mode is switched off on every exit path, including a thrown error.
- `args`: no arguments → picker command; `--org a --org b`; `--project`; `--all-projects`; `--project` with `--all-projects` → usage error; `--list`; `--web`; URL plus `--list` → usage error (exit 2).

CLI composition (no terminal, injected `fetch` and fake `az`):
- Non-TTY run prints the tab-separated lines and exits 0 without binding a port.
- Empty queue prints the two lines and exits 0.
- No saved settings: non-interactive prints `Run: npx azdiffs setup` and exits 1; interactive runs setup and then shows the picker.
- Selecting an item results in one browser-open call with the mirrored path and the key fragment.
- `azdiffs <url>` behaves exactly as before (existing tests still pass unchanged).

`bun run pack:check` still passes, and the packed tool shows the new `--help`.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] `node apps/cli/dist/cli.js` in a terminal lists the review queue, filters as you type, and opens the chosen pull request in the browser
- [ ] `node apps/cli/dist/cli.js <url>` is unchanged
- [ ] `--list` and piped output print one tab-separated line per pull request and start no server
- [ ] Quitting the picker by any key leaves the terminal usable (echo on, cursor visible)
- [ ] A title containing escape sequences is displayed as plain text
- [ ] The list logic lives in `packages/azure-devops` and has no dependency on the CLI or the terminal
- [ ] Live comparison with Azure DevOps done, or reported NOT RUN; the organization-wide listing answer recorded in Maintenance notes
- [ ] `.factory/plans/README.md` row for 004 updated

## STOP conditions

Pause and report when:

- The per-project listing does not return the user's reviews for a saved
  organization and project with a working sign-in.
- An interactive picker cannot be made reliable on Windows terminals without a
  runtime dependency that breaks the single-file bundle. Ship the plain `--list`
  output on Windows and report.

## Maintenance notes

- Organization-wide listing result (fill in during execution): works / does not work, and the fallback used.
- Plan 008's browser inbox reuses `listPullRequestsForReviewer` and `toReviewQueue`
  and adds a "created by me" list. Keep both functions free of terminal concerns.
- Team-assigned reviews are missing from the queue by design for now. Adding them
  means resolving the user's groups and querying each as `reviewerId`.
- Reviewer focus: terminal restoration on every exit path; sanitizing of remote
  text; that the no-URL path does not start a server until a selection is made;
  that `pack:check` still proves a dependency-free bundle.
- Deferred: remembering organizations, "created by me" in the terminal, JSON output, opening several pull requests at once.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (CLI 218, package 110, web 5),
`build`, `e2e` (23), `pack:check` all exit 0. The built CLI was also driven in a real
pseudo-terminal (`expect`, 100 columns) with a fake `az`, a `node --import` fake Azure
DevOps and a temporary `XDG_CONFIG_HOME`: the queue showed with columns, status words and
the rule, a title with `ESC[2J`/OSC/`ESC[31m` printed as plain text, `router` filtered to
one row, Enter served `/contoso/Web/_git/web-portal/pullrequest/88#key=…` (with
`--no-open`), and after Esc, Ctrl+C and the served run `stty -a` showed `echo` and the
cursor-show sequence was written each time. **Live comparison with Azure DevOps: NOT RUN**
(left to the coordinator: `XDG_CONFIG_HOME=<dir> node apps/cli/dist/cli.js --list`, and
`AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`, section Q5).

**Organization-wide listing result: works (confirmed live 2026-11-27 on skox00 with a PAT: `GET /{org}/_apis/git/pullrequests` returned 200 with active pull requests from two projects; the per-project fallback was not needed). Detection details below remain as implemented.** Both paths are implemented
and need no answer in advance: `listPullRequestsForReviewer` without a project calls
`GET /{org}/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=…`;
a `404`, `400` or `405` answer switches to the per-project fallback (`listProjects`,
first 25 by name, 4 at a time, `capped`/`projectsSearched`/`projectsTotal`/`failedProjects`
reported). Any other error (`401`, `403`, `429`, network) is reported as it is, never a
reason to fall back. The result's `scope` (`project` | `organization` | `projects`)
says which path ran; the live check prints it. If the live answer is that the
organization-wide path returns `200` with an incomplete list, add a capability check
instead of relying on the status code.

**Contracts for later plans (Plan 008)**

- `packages/azure-devops`: `listPullRequests(client, { project?, status?, reviewerId?,
  creatorId?, top?, skip?, signal? })` (one page; one malformed item is skipped, an answer
  with no readable item is `unexpected`); `listPullRequestsForReviewer(client, userId,
  { project?, signal? })` → `{ pullRequests, scope, projectsSearched, projectsTotal,
  capped, failedProjects }` (pages of 100 with `$skip`, at most 10 pages per scope);
  `toReviewQueue(pullRequests, currentUserId)` → `ReviewQueueEntry[] = { pullRequest,
  vote, group: 'not-voted' | 'changes-requested' | 'approved', isRequired }`;
  `compareReviewQueueEntries` (to merge several organizations); `mapWithConcurrency`
  (settled results in input order). `Reviewer` gained `hasDeclined`. None of these know
  about terminals.
- CLI: `resolveTargets(settings, { organizations, project })` and
  `loadReviewQueue({ targets, getClient, concurrency? = 4 })` → `{ items: QueueItem[]
  ({ organization, entry }), failures: { organization, reason }[], notes: string[] }`
  (`apps/cli/src/review-queue-loader.ts`); `formatRow(item, width, layout, { color })` with
  `createLayout(items, { showOrganization, now })` (`picker/format.ts`);
  `runPicker({ items, input, output, notes?, color?, now? })` → `{ kind: 'open', item } |
  { kind: 'home' } | { kind: 'quit' }` (`picker/picker.ts`).
- `promptSelect` gained `SelectItem.separatorBefore` (a rule above the entry, not drawn
  when it is the first one shown) and `notes` (lines under the help line). `truncate` in
  `prompts/terminal.ts` now counts terminal columns (`prompts/text-width.ts`: wide CJK,
  Hangul, fullwidth and emoji ranges count 2, SGR color sequences 0) and keeps color
  sequences whole, so colored and wide rows are never cut mid-sequence.

**Adaptations**

- `args.ts` has a new `pick` command (no URL, without `--web`); `serve` now means a URL
  or `--web`. `--org`/`--project`/`--all-projects`/`--list` with a URL or with `--web`
  are usage errors (exit 2), as is `--project` with `--all-projects`.
- The previous no-URL behavior moved to `--web`. The e2e servers
  (`apps/web/playwright.config.ts`, `apps/web/e2e/support/azdiffs.ts`), `pack:check`'s
  serving step and `src/dev.ts` (which adds `--web` when no URL is given) were switched
  to it; these files are outside the listed scope but had to follow the contract change.
  The old no-URL run tests now pass `--web`; the `<url>` tests are unchanged.
- `pack:check` also checks the new `--help`, and runs the packed tool piped and with
  `--list` against a preloaded fake Azure DevOps (`NODE_OPTIONS=--import …`): one
  sanitized tab-separated line, no server.
- No `picker/sanitize.ts`: the picker reuses `prompts/sanitize.ts`
  (`sanitizeTerminalText`), which already removes escape sequences, C0/C1 controls, tabs,
  CR/LF, zero-width and bidi characters. That also keeps `--list` lines free of extra tabs.
- The selection goes through the same `openPage` as `azdiffs <url>` (probe/reuse, sign-in
  check, launch key, server) and shares one `createCredentials` instance with the queue
  loading, so the Azure CLI runs once per invocation.
- "Sign-in check" per organization is the `connectionData` call that yields the user id;
  its failure becomes that organization's `could not load (…)` line.
- In list mode (piped or `--list`), stdout carries only the tab-separated lines; the
  empty-queue lines, failures and notes go to stderr. In the picker the empty-queue lines
  go to stdout. Exit 1 only when every organization failed.
- With no default organization saved (only possible after hand-editing), the first
  saved organization by name is used.
- The status word is one of `draft` > `conflicts` > the user's vote (`approved`,
  `waiting`, `rejected`). Only the status word is colored (dim, yellow, green, red).
- The home entry scrolls with the list (it is the last entry, pinned so filtering never
  hides it), rather than being fixed under the window.
- Windows: the picker uses the same `setRawMode` path as Plan 003's prompts; not
  exercised on Windows.

