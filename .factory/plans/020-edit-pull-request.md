# Plan 020: The Overview can edit a pull request: title, description, work items, labels, draft or published

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 4cc428c -- packages/azure-devops/src apps/web/src/features/pr-overview apps/web/src/features/pr-merge apps/web/src/features/pr-review/components/composer.tsx apps/web/src/features/pull-request apps/web/src/i18n/messages/overview.tsx apps/web/src/i18n/messages/merge.tsx apps/web/e2e/support/mock-azure-devops.ts apps/cli/src/setup.ts`.
> Plan 016 (pending reviews) also changes `composer.tsx`; if it landed first, its changes are
> routine drift. Confirm that `updatePullRequest` in `packages/azure-devops/src/pull-requests.ts`
> is still a private one-PATCH helper, that `mergeActions` still answers
> `{ primary: null, secondary: ['abandon'], explanation: words.draft }` for a draft, that
> `Composer.send` still refuses empty text, and that `WorkItemsSection` and `LabelsSection`
> in `rail.tsx` are still read-only.

## Status

- **Priority**: P2 (roadmap B1 "Edit the pull request", plus work item links; asked for by
  the owner on 2026-12-01)
- **Effort**: L (five small writes, each with its own control, failure state and tests: two
  package modules, one new feature folder, changes to the Overview and the merge controller,
  three languages, one e2e spec, one live check section)
- **Risk**: MED. Every change is a write to a real pull request or work item that other
  people see. A description save replaces the whole text. Marking a pull request as draft
  resets reviewers' votes. Three wire facts (L1–L3 below) are settled only by the owner's
  live check.
- **Depends on**: none open. Builds on Plans 006 (composer, write errors), 007 (Overview,
  rail), 008 (merge controller, `Modal`), 009 (Markdown toolbar) and 017 (images in the
  composer and the description), all DONE. Independent of 014, 016, 018 and 019.
- **Category**: direction
- **Planned at**: commit `4cc428c`, 2026-12-01 (working tree clean)
- **Built**: 2026-12-01 against the mock; the live check (Step 0, L1–L4) is pending the
  owner. Adaptations: `Popover` in `components/ui/menu.tsx` accepts `children` as
  `(close) => ReactNode`; the composer gained a third optional prop `canSubmit` (Save is
  disabled over 4,000 characters while the text stays editable) and `footer` is a function
  of the text; `pr-edit/write-problems.ts` and `pr-edit/use-rail-edits.ts` are extra files;
  the live check section lives in `scripts/live-check-edit.ts` (like Plan 013's). In the
  work item picker, Enter does nothing until the typed text settled and its own results
  arrived (it chose an earlier search's result before). A description draft keeps the
  description it was started from (key `description-base`), so one restored after a reload is
  still compared with that text (fixed 2026-12-29: it was compared with the description as it
  was when it reopened, and could overwrite someone else's edit without asking).

## Why this matters

An author who reads their own pull request in azdiffs leaves it for every small fix: a typo
in the title, a description that needs one more line, a forgotten work item, a draft that
is ready. The Merge section even says "Publish it in Azure DevOps before completing it".
Each of those is a round trip to a slower page. After this plan the Overview edits the
title and the description in place, links and unlinks work items, adds and removes labels,
and publishes a draft or turns a pull request back into one. Reviewers stay out of scope:
adding people needs an identity search that is not verified from a browser yet.

## Decisions already made (the owner, 2026-12-01)

1. **In scope**: title, description, work item links, labels, draft and publish.
2. **Not in scope**: adding or removing reviewers (required or optional). It becomes its own
   plan after this one.

## Decisions made in planning (2026-12-01; each is one place in the code, so the owner can change it)

3. **Only the Overview edits.** The review mode's top bar keeps showing the title read-only.
4. **Offered to anyone, on active pull requests only** (published or draft). Azure DevOps
   decides who may edit; a refusal is reported in place, as the merge actions already do.
   Completed and abandoned pull requests show no edit control.
5. **Nothing is shown as saved before Azure DevOps says so.** Title, description and draft
   state render what the PATCH answered (or a re-read). Labels and work item rows show
   "Adding…" / "Removing…" until the list is read again.
6. **A save never silently overwrites someone else's edit.** Before sending a title or a
   description, azdiffs re-reads the pull request. If that field no longer equals the text
   the edit started from, nothing is sent. The editor stays open with the reviewer's text
   and says "This changed in Azure DevOps while you were editing." with two buttons:
   "Save mine anyway" (sends) and "Show theirs" (a read-only box with the current text). The
   second read costs one request per save.
7. **The description editor is the comment composer**: the same toolbar, preview, shortcuts
   and image upload (Plan 017 already draws pull request attachments in the description).
   Its text is kept as a draft (`sessionStorage`, key `description`) so a reload does not
   lose it. "Suggest change" is not offered. An empty description is allowed.
8. **Description limit: 4,000 characters** (Microsoft's documented limit), counted as
   JavaScript string length. From 3,600 the editor shows "3,812 / 4,000"; over the limit Save
   is disabled and the count turns to the danger color with the words "too long".
9. **Title**: one line (line breaks become spaces), trimmed, not empty. No client length
   limit: Microsoft does not document one, so a refusal shows Azure DevOps' own message.
10. **Work items are found three ways** in one popover, in the pull request's project:
    - empty field: the ten work items assigned to the user, most recently changed first;
    - digits (with or without `#`): that id, from any project of the organization;
    - two or more characters: titles containing the text, twenty at most, most recently
      changed first.
    Items already linked show as "Linked" and cannot be chosen. Choosing one links it at
    once and closes the popover.
11. **Removing a work item link or a label asks nothing.** Both are undone by adding it
    again. **Mark as draft asks first**, because Azure DevOps resets every reviewer's vote
    when a pull request becomes a draft. Publish asks nothing (Azure DevOps does not either).
12. **Labels are free text.** There is no documented endpoint that lists a project's pull
    request labels, so there are no suggestions. A label already on the pull request
    (compared without case) is not sent again.
13. **Draft actions live in the merge control.** For a draft, "Publish" is the primary
    action (it replaces today's dead end). For an active, published pull request without
    auto-complete, "Mark as draft" joins the secondary menu.
14. **Work item writes never sign the user out.** Every work item call uses
    `clientFor(organization, { keepSessionOnUnauthorized: true })`, as the titles read does
    today: a PAT without the Work Items scope answers 401, sometimes without CORS headers,
    and that says nothing about the sign-in.
15. **The PAT scope list in `azdiffs setup` changes** from "Work Items: Read (optional: shows
    work item titles)" to "Work Items: Read & write (optional: shows work item titles and
    lets you link work items)".

## Product contract (after this plan)

All controls below exist only when `pullRequest.status === 'active'`.

### Title

- Next to the title, an icon button "Edit title" (`PencilIcon`, `aria-label` and `title`,
  `data-testid="edit-title"`). Pressing it replaces the heading with a text field holding
  the title (focused, text selected), "Save" and "Cancel". Enter saves, Esc cancels and
  puts focus back on the pencil. The `#id` stays next to the field.
- Save with an unchanged or blank title: unchanged closes without a request; blank shows
  "A title is required." and sends nothing.
- While saving, the field and buttons are disabled and Save reads "Saving…". On success the
  heading shows the answered title. On failure the field stays open with the text and the
  problem below it (`role="alert"`).

### Description

- The Description section gets a button "Edit" at its top right (`data-testid="edit-description"`;
  "Add a description" when there is none). It replaces the rendered description with the
  composer (`data-testid="description-composer"`), submit label "Save". Cancel with changed
  text asks before discarding, as every composer does.
- A draft from before a reload reopens the editor with that text.
- Decisions 6, 7 and 8. On success the section shows the saved description.

### Work items (side rail)

- The section head gets an icon button "Link a work item" (`data-testid="link-work-item"`).
  It opens a popover (`role="dialog"`, labelled "Link a work item") with a search field and a
  list (`role="listbox"`; arrow keys move, Enter chooses, Esc closes and returns focus).
  Each option shows `#id`, the title, and `type · state`.
- States of the list: loading, "No work items found.", "Type an id or part of a title.", and
  the access message below when Azure DevOps refuses the search.
- Each linked row gets an icon button "Remove link to #123" (`data-testid="unlink-work-item"`).
- The section is shown even with no linked items (today's "No linked work items." stays).
- A refused write shows under the list, `role="alert"`: the standard write wording, and when
  the refusal is a 401, a 403 or a network failure: "Your sign-in may not have Work Items:
  Read & write access." (with a PAT: "Your token may be missing Work Items: Read & write.").

### Labels (side rail)

- The section is always shown for an active pull request: the chips, or "No labels.".
- The head gets an icon button "Add a label" (`data-testid="add-label"`) opening a popover
  with one text field and "Add" (Enter adds, Esc closes). Each chip gets a button
  "Remove label {name}" (`data-testid="remove-label"`).
- For completed and abandoned pull requests the section behaves as today (hidden when empty,
  no controls).

### Draft and publish (merge control: top bar button and the rail's Merge section)

| Pull request | Primary | Secondary | Explanation |
| --- | --- | --- | --- |
| draft | **Publish** | Abandon | "This is a draft. Publish it to ask for reviews and complete it." |
| active, auto-complete set | Cancel auto-complete (as today) | Abandon | as today |
| active, conflicts | Resolve conflicts (as today) | **Mark as draft**, Abandon | as today |
| active, required checks not passed | Set auto-complete (as today) | **Mark as draft**, Abandon | as today |
| active, ready | Complete (as today) | Set auto-complete, **Mark as draft**, Abandon | as today |

- "Mark as draft" opens a dialog (the `Modal` used by Abandon): title "Mark #123 as draft?",
  text "Reviewers' votes are reset, and it cannot be completed until it is published
  again.", buttons "Cancel" and "Mark as draft".
- Both writes go through the merge controller's lock: one request per confirmation.

### What is sent

| Action | Request (all `api-version=7.1`, on `https://dev.azure.com/{organization}`) |
| --- | --- |
| Save title / description | `GET /{project}/_apis/git/pullrequests/{id}` (decision 6), then `PATCH /{project}/_apis/git/repositories/{repositoryId}/pullRequests/{id}` with `{"title": …}` or `{"description": …}` (only the edited field) |
| Publish / mark as draft | the same `PATCH` with `{"isDraft": false}` / `{"isDraft": true}` |
| Add label | `POST …/pullRequests/{id}/labels` with `{"name": …}` |
| Remove label | `DELETE …/pullRequests/{id}/labels/{name}` |
| Search work items | `POST /{project}/_apis/wit/wiql?$top=20` with `{"query": …}`, then the existing `POST /_apis/wit/workitemsbatch` for titles |
| Link work item | `PATCH /_apis/wit/workitems/{workItemId}` with `Content-Type: application/json-patch+json` and `[{"op":"add","path":"/relations/-","value":{"rel":"ArtifactLink","url":"vstfs:///Git/PullRequestId/{projectId}%2F{repositoryId}%2F{pullRequestId}","attributes":{"name":"Pull Request"}}}]` |
| Unlink work item | `GET /_apis/wit/workitems/{workItemId}?$expand=relations`, then `PATCH` the same path with `[{"op":"test","path":"/rev","value":{rev}},{"op":"remove","path":"/relations/{index}"}]` |

**Unchanged**: comments, votes, completion, auto-complete, abandon and reactivate; the
`PullRequest` type's existing fields; the Content-Security-Policy and `ALLOWED_ORIGINS`
(every new request goes to `dev.azure.com`); the Files, Commits and Conflicts tabs.

### New user-visible strings (English; add Brazilian Portuguese and Spanish the same way)

`apps/web/src/i18n/messages/overview.tsx`:

| Key | English |
| --- | --- |
| `edit.editTitle` | `Edit title` |
| `edit.titleLabel` | `Pull request title` |
| `edit.titleRequired` | `A title is required.` |
| `edit.save` / `edit.saving` / `edit.cancel` | `Save` / `Saving…` / `Cancel` |
| `edit.editDescription` / `edit.addDescription` | `Edit` / `Add a description` |
| `edit.descriptionLabel` | `Pull request description` |
| `edit.count` | `(length: string, limit: string) => \`${length} / ${limit}\`` |
| `edit.tooLong` | `too long` |
| `edit.changedElsewhere` | `This changed in Azure DevOps while you were editing.` |
| `edit.saveAnyway` / `edit.showTheirs` / `edit.theirs` | `Save mine anyway` / `Show theirs` / `Current text in Azure DevOps` |
| `workItems.link` | `Link a work item` |
| `workItems.searchLabel` / `workItems.searchPlaceholder` | `Search work items` / `Id or title` |
| `workItems.assignedToYou` | `Assigned to you` |
| `workItems.searching` / `workItems.noResults` / `workItems.searchHint` | `Searching…` / `No work items found.` / `Type an id or part of a title.` |
| `workItems.linked` | `Linked` |
| `workItems.unlink` | `(id: number) => \`Remove link to #${id}\`` |
| `workItems.linking` / `workItems.unlinking` | `Linking…` / `Removing…` |
| `workItems.writeNoAccess` / `workItems.writeNoAccessPat` | `Your sign-in may not have Work Items: Read & write access.` / `Your token may be missing Work Items: Read & write.` |
| `labels.none` | `No labels.` |
| `labels.add` / `labels.addButton` / `labels.nameLabel` | `Add a label` / `Add` / `Label name` |
| `labels.remove` | `(name: string) => \`Remove label ${name}\`` |
| `labels.alreadyAdded` | `Already on this pull request.` |
| `labels.adding` / `labels.removing` | `Adding…` / `Removing…` |

`apps/web/src/i18n/messages/merge.tsx`: `actions.publish` = `Publish`,
`actions['mark-draft']` = `Mark as draft`, `explanations.draft` changes to the text in the
table above, and a new `markDraft` group like `abandon`: `title: (id) => \`Mark #${id} as draft?\``,
`note`, `cancel`, `confirm: 'Mark as draft'`, `working: 'Marking…'`.

Portuguese follows the owner's voice (short, colloquial): "Editar título", "Salvar",
"Isso mudou no Azure DevOps enquanto você editava.", "Vincular item de trabalho",
"Publicar", "Marcar como rascunho".

## Current state

- `packages/azure-devops/src/pull-requests.ts:520-541` — the private PATCH helper every new
  pull request write reuses:

  ```ts
  async function updatePullRequest(
    client: AzureDevOpsClient,
    scope: PullRequestScope,
    body: Readonly<Record<string, unknown>>,
  ): Promise<PullRequest | null> {
    const response = await client.json({
      method: 'PATCH',
      path: [scope.project, '_apis', 'git', 'repositories', scope.repositoryId, 'pullRequests', scope.pullRequestId],
      body,
      ...(scope.signal === undefined ? {} : { signal: scope.signal }),
    })
    const parsed = v.safeParse(PullRequestSchema, response.data)
    return parsed.success ? toPullRequest(parsed.output) : null
  }
  ```

  Its callers (`abandonPullRequest`, `reactivatePullRequest`, …) are one-line wrappers. A
  `null` answer means "written, but re-read it". `PullRequest` already has `title`,
  `description`, `isDraft`, `labels: string[]` (active label names) and
  `repository: { id, name, projectId, projectName }`.
- `packages/azure-devops/src/work-items.ts` — `listPullRequestWorkItems` (ids linked to the
  pull request) and `getWorkItems` (titles through `POST ['_apis','wit','workitemsbatch']`,
  an organization-level path). New work item functions go here.
- `packages/azure-devops/src/client.ts` — `client.json({ method, path, query, body, contentType })`.
  A request body is JSON-stringified unless it is a string with another `contentType`, so a
  JSON Patch is sent with `body: JSON.stringify(operations)` and
  `contentType: 'application/json-patch+json'`. Non-GET requests are never retried. Each
  path segment is percent-encoded, so a label name is one safe segment.
- `packages/azure-devops/src/index.ts` — the package's exports; every new function and type
  is added here.
- `apps/web/src/features/pr-overview/components/overview-view.tsx` — `OverviewHeader`
  (lines 152-223) renders the title as an `h1`; `Description` (347-387) renders
  `<Markdown source={pullRequest.description} />` with a collapse for long text. The page has
  a `ReviewController` (`review`) whose `drafts` and `images` the composer needs.
- `apps/web/src/features/pr-overview/components/rail.tsx` — `WorkItemsSection` (335-415) and
  `LabelsSection` (419-436, returns `null` without labels). Both are read-only.
  `RailSection` (`parts.tsx`) takes `title`, `testId`, `aside`, `children`.
- `apps/web/src/features/pr-overview/queries.ts` — `useWorkItems(scope)` with key
  `overviewKeys.workItems(scope)`; it already uses `keepSessionOnUnauthorized` and treats
  401, 403 and network failures as "may not read work items" (`isWorkItemAccessProblem`).
- `apps/web/src/features/pr-merge/merge-actions.ts` — the pure table of merge actions;
  `merge.test.ts` has one case per row. `components/merge-controls.tsx` — `MergeProvider`
  owns the single write lock, the `Write` union, `store(updated)` (puts the answered pull
  request in the cache and invalidates it), `explain(error)`, and the `AbandonDialog`.
- `apps/web/src/features/pr-review/components/composer.tsx` — `Composer` props include
  `drafts`, `draftKey`, `initialText`, `submitLabel`, `onSubmit`, `onCancel`, `busy`,
  `problem`, `images`, `suggestion`. `send` returns early when the text is empty.
- `apps/web/src/features/pr-review/write-errors.ts` — `describeWriteError(error, { repository, method })`
  answers `{ kind: 'sign-in' }` or `{ kind: 'message', message }`. Reuse it for every new write.
- `apps/web/src/features/pull-request/queries.ts` — `pullRequestKeys.detail(location)`; the
  pull request refreshes every 60 s and on window focus.
- `apps/web/src/features/inbox/queries.ts` — `inboxKeys.list(...)`, keys starting with
  `['inbox', …]`; the sidebar shows pull request titles from these lists.
- `apps/web/src/components/ui/menu.tsx` — `Popover` (non-modal dialog, Esc and outside press
  close it) and `MenuButton`. `apps/web/src/features/inbox/components/quick-switcher.tsx` —
  the exemplar for a search field driving a keyboard-operated list.
- `apps/web/e2e/support/mock-azure-devops.ts` — the fake Azure DevOps. `write()` handles
  `PATCH` of the small pull request for `status`, `autoCompleteSetBy`, `completionOptions`
  only; it records every non-GET request to the pull request in `mock.writes`. The work
  items batch is matched by `isWorkItemsBatch`. There is no handler for labels,
  `wit/workitems/{id}` or `wit/wiql`.
- `apps/cli/src/setup.ts:45-49` — `PAT_SCOPES`, printed by `azdiffs setup`.
  `docs/sign-in-and-security.md:68-71` names the same scopes.

### Azure DevOps facts

| # | Fact | Source |
| --- | --- | --- |
| F1 | `PATCH …/pullrequests/{id}` can update "Status, Title, Description (up to 4000 characters), CompletionOptions, MergeOptions, AutoCompleteSetBy.Id, TargetRefName". Other properties are refused or silently ignored. Scope `vso.code_write`. | Learn, Pull Requests - Update, read 2026-12-01 |
| F2 | `isDraft` is in that page's request body table ("Draft / WIP pull request") but not in the updatable list. Microsoft documents `az repos pr update --draft true`, and the Azure CLI sends `isDraft` in this PATCH. | Learn (same page; "Create pull requests" page), read 2026-12-01. **Unverified against the service: L1** |
| F3 | "Marking a PR as draft removes all existing votes." | Learn, "Create pull requests", read 2026-12-01 |
| F4 | `POST …/pullRequests/{id}/labels` with `{ "name" }` answers 200 with `{ id, name, active, url }`. `DELETE …/labels/{labelIdOrName}` answers 200. Version `7.1` (not preview). Scope `vso.code_write`. | Learn, Pull Request Labels - Create / Delete, read 2026-12-01 |
| F5 | `GET …/pullrequests/{id}` includes `labels`. | Assumed by today's `PullRequestSchema`; the fixture has it. **Unverified live: L2** |
| F6 | `PATCH …/_apis/wit/workitems/{id}` takes `application/json-patch+json`; relations are added with `add /relations/-` and removed with `test /rev` + `remove /relations/{index}`. Scope `vso.work_write`. | Learn, Work Items - Update (examples "Add a link", "Remove a link"), read 2026-12-01 |
| F7 | A pull request link is a relation `rel: "ArtifactLink"`, `attributes.name: "Pull Request"`, `url: vstfs:///Git/PullRequestId/{projectId}%2F{repositoryId}%2F{pullRequestId}`. | The Azure CLI's `az repos pr work-item add`, from memory of its source; not re-read. The Update page shows the same artifact id with `/` instead of `%2F`. **Unverified: L3** |
| F8 | `GET …/_apis/wit/workitems/{id}?$expand=relations` answers `rev` and `relations: [{ rel, url, attributes }]`. Scope `vso.work`. | Learn, Work Items - Get Work Item, read 2026-12-01 |
| F9 | `POST /{project}/_apis/wit/wiql?$top=n` with `{ "query" }` answers `workItems: [{ id, url }]`. Scope `vso.work`. | Learn, Wiql - Query By Wiql, read 2026-12-01 |
| F10 | Browser preflights for `PATCH /_apis/wit/workitems/{id}`, `POST …/wit/wiql` and `DELETE …/labels/{name}` answer 200 with `access-control-allow-origin: *`, methods `OPTIONS,GET,POST,PATCH,PUT,DELETE`, headers `authorization,content-type,x-tfs-fedauthredirect`. | `curl -X OPTIONS` without credentials, 2026-12-01 |
| F11 | A PAT without the Work Items scope gets 401 on work item calls, without CORS headers, so the browser reports a network failure. | Plan 007's live check (the titles read) |
| F12 | Azure CLI and Entra tokens carry `user_impersonation`, which includes work item writes. A PAT needs **Work Items: Read & write**. | Plan 018, decision 5 |

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install (the worktree may have no `node_modules`) | `bun install` | exit 0, `bun.lock` unchanged |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint + format | `bun run lint` (fix with `bun run lint:fix`; it also reformats unrelated JSON/Markdown, so restore files outside scope afterwards) | exit 0 |
| Unit tests | `bun run test` | all pass |
| Package tests | `cd packages/azure-devops && bun test` | all pass |
| Browser install (once) | `bunx playwright install chromium` | exit 0 |
| Browser tests | `bun run e2e` | all pass (builds the e2e bundle first) |
| One spec, repeated | `cd apps/web && bunx playwright test e2e/edit.spec.ts --repeat-each 3` (after `bun run e2e` built the bundle) | all pass |
| Package check | `bun run pack:check` | passes |
| Live check (owner only, Step 0) | `AZDO_ONLY=edit AZDO_ALLOW_WRITES=1 AZDO_PAT=<token> AZDO_PR_URL=<url> AZDO_WORK_ITEM_ID=<id> bun run live-check` in `packages/azure-devops` | prints L1–L3 |

## Implementation rules relevant to this plan

- **Package API** (exported from `packages/azure-devops/src/index.ts`; each write is one
  request, sent once):

  ```ts
  // pull-requests.ts
  export const PULL_REQUEST_DESCRIPTION_LIMIT = 4000
  /** Sends only the fields given. Throws 'unexpected' for no field, a blank title, or a description over the limit. */
  export async function updatePullRequestText(client, { title?, description?, ...scope }: PullRequestScope & { title?: string; description?: string }): Promise<PullRequest | null>
  export async function setPullRequestDraft(client, { isDraft, ...scope }: PullRequestScope & { isDraft: boolean }): Promise<PullRequest | null>

  // labels.ts (new)
  export async function addPullRequestLabel(client, { name, ...scope }): Promise<{ id: string; name: string }>
  export async function removePullRequestLabel(client, { name, ...scope }): Promise<void>

  // work-items.ts
  export interface PullRequestArtifact { projectId: string; repositoryId: string; pullRequestId: number }
  export function pullRequestArtifactUrl(ref: PullRequestArtifact): string            // the %2F form
  /** True for either spelling (`/` or `%2F`), compared without case. */
  export function isPullRequestArtifactUrl(url: string, ref: PullRequestArtifact): boolean
  export function workItemSearchQuery(text: string): string                          // pure WIQL builder
  export async function searchWorkItems(client, { project, text, top = 20, signal }): Promise<number[]>
  export async function linkWorkItem(client, { workItemId, ...ref, signal }): Promise<void>
  /** 'not-linked' when the work item has no relation to this pull request. */
  export async function unlinkWorkItem(client, { workItemId, ...ref, signal }): Promise<'unlinked' | 'not-linked'>
  ```

- **WIQL is built in one pure function and nothing else concatenates user text.**
  `workItemSearchQuery('')` →
  `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me ORDER BY [System.ChangedDate] DESC`.
  With text → `… WHERE [System.TeamProject] = @project AND [System.Title] CONTAINS '{text}' ORDER BY [System.ChangedDate] DESC`,
  where `{text}` is trimmed, cut to 100 characters, and has every `'` doubled. Control
  characters are replaced by a space. The id lookup does not use WIQL: it calls the existing
  `getWorkItems({ ids: [n] })` (a missing id is simply left out by `errorPolicy: omit`).
- **Link and unlink.** `linkWorkItem` sends the one `add` operation of the contract.
  `unlinkWorkItem` reads the work item with `$expand=relations`, finds the first relation
  with `rel === 'ArtifactLink'` and `isPullRequestArtifactUrl(url, ref)`, and sends
  `test /rev` plus `remove /relations/{index}`. When the PATCH fails with status 400, 409 or
  412, it reads again and retries **once** if the revision changed and the relation still
  exists. No relation → `'not-linked'` and no write.
- **"Already linked" is decided by reading, never by parsing an error message** (Azure
  DevOps words errors in the browser's language). After any failed link, the page re-reads
  the pull request's work items; if the id is now there, the outcome is success.
- **One feature folder for the editors**: `apps/web/src/features/pr-edit/`.
  - `edit-text.ts` (pure, tested): `normalizeTitle(text)` (line breaks to spaces, trim),
    `descriptionCount(text)` → `{ length, limit, near: length >= 3600, over: length > limit }`,
    `parseWorkItemQuery(text)` → `{ kind: 'mine' } | { kind: 'id'; id: number } | { kind: 'title'; text: string } | { kind: 'hint' }`
    (one character that is not a digit is a hint; `#12` and `12` are ids).
  - `use-save-text.ts`: the save of decision 6. Input `{ field: 'title' | 'description', base, next, force }`.
    It re-reads with `getPullRequest`; if the field differs from `base` and `force` is false
    it answers `{ kind: 'changed', theirs }` without writing. Otherwise it calls
    `updatePullRequestText`, puts the answer in the cache (`pullRequestKeys.detail`), or
    invalidates the key when the answer is `null`, and invalidates `['inbox']`. A ref lock
    plus `retry: false`, as in `MergeProvider`. Compare the description as Azure DevOps
    returns it (no trimming); compare the title after `normalizeTitle`.
  - `components/title-editor.tsx`, `components/description-editor.tsx`,
    `components/work-item-picker.tsx`, `components/label-editor.tsx`.
- **Composer seam**: two optional props, both off by default so every existing caller is
  unchanged: `allowEmpty?: boolean` (send with empty text) and `footer?: ReactNode`
  (rendered next to the buttons; the description editor passes the character count). The
  description editor decides "over the limit" itself and passes `busy` semantics unchanged:
  when over, it renders the composer with a `problem` and ignores `onSubmit`. If a third
  prop is needed, prefer a wrapper over more composer options.
- **Draft key**: the description editor uses the review controller's draft store with the
  key `description`. `grep -n "PULL_REQUEST_COMPOSER_KEY" apps/web/src/features/pr-review/anchors.ts`
  shows where anchor keys are declared; add `DESCRIPTION_DRAFT_KEY` next to it and make sure
  it cannot collide with a thread or anchor key.
- **Rail sections stay presentational.** `WorkItemsSection` and `LabelsSection` get optional
  props for the controls (`onLink`, `onUnlink`, `pending`, `problem`, `picker`, …); the
  Overview passes them only for an active pull request. The mutations live in
  `features/pr-edit` hooks that invalidate `overviewKeys.workItems(scope)` (work items) or
  the pull request key (labels).
- **Draft actions extend the merge controller**, not a new one. `MergeAction` gains
  `'publish'` and `'mark-draft'`; `mergeActions` follows the contract's table; the `Write`
  union gains `{ action: 'publish' | 'mark-draft' }`, sent with `setPullRequestDraft`;
  `run('publish')` calls the simple path, `run('mark-draft')` opens the new dialog (copy
  `AbandonDialog`). Both end in `store(updated)`.
- **Errors**: `describeWriteError` for every write. `kind: 'sign-in'` shows the existing
  sign-in wording used by the merge section (`messages().merge.status.signInRejected`). For
  work item writes add the access sentence of the contract when the error is `unauthorized`,
  `forbidden` or `network`.
- **Accessibility**: every icon-only control has `aria-label` and `title`. Editors move
  focus in on open and back to their opener on close. Problems are `role="alert"`; "Saving…",
  "Adding…" are `role="status"`. The work item list is a listbox with `aria-activedescendant`
  on the field (follow `quick-switcher.tsx`).
- **Design** (`.factory/design/DESIGN.md`): tokens, not literal colors; 13px dense UI, 12px
  metadata; controls 28–32px high with `rounded-[7px]`; popovers use `Popover` from
  `menu.tsx`; one primary button per place (Save in an editor is `PRIMARY`, as in the
  composer). The title field keeps the heading's 28px/600 type so the page does not jump.
- **Strings** in `overview.tsx` and `merge.tsx` for `en`, `ptBR`, `es`;
  `Translation<typeof en>` makes a missing key a type error.
- **Mock** (`apps/web/e2e/support/mock-azure-devops.ts`): the pull request `PATCH` also
  applies `title`, `description` and `isDraft` (`isDraft: true` resets every reviewer's vote
  to 0, as F3 says); `POST`/`DELETE …/labels` change `state.pullRequest.labels`; new state
  `workItemLinks` (ids; seed it from today's `workItemRefs()`), which `…/workitems` answers;
  handlers for `GET` and `PATCH /_apis/wit/workitems/{id}` (relations built from
  `workItemLinks`, `rev` incremented by writes, a 400 when `test /rev` does not match) and
  `POST …/wit/wiql`. Record these in a new `mock.workItemWrites` list. New scenario fields:
  `workItemWriteFailure: 'forbidden' | 'unauthorized-no-cors' | null`, `wiqlIds: number[]`,
  `changeBeforeSave: { title?: string; description?: string } | null` (applied when the page
  re-reads the pull request, to test decision 6).
- Follow the files' style: comments explain why, messages from `useT()`, Biome formatting.

## Scope

**In scope**:

- `packages/azure-devops/src/pull-requests.ts`, `work-items.ts`, `labels.ts` (create),
  `index.ts`, and tests: `writes.test.ts` (pull request and label writes),
  `work-items.test.ts` (create)
- `packages/azure-devops/scripts/live-check.ts` (the `AZDO_ONLY=edit` section)
- `apps/web/src/features/pr-edit/**` (create), with `edit-text.test.ts`
- `apps/web/src/features/pr-overview/components/overview-view.tsx`, `rail.tsx`,
  `apps/web/src/features/pr-overview/queries.ts` (only if a key or helper must be exported)
- `apps/web/src/features/pr-merge/merge-actions.ts`, `merge.test.ts`,
  `components/merge-controls.tsx`
- `apps/web/src/features/pr-review/components/composer.tsx` (the two optional props),
  `apps/web/src/features/pr-review/anchors.ts` (the draft key)
- `apps/web/src/components/ui/icons.tsx` (a plus and a small cross icon, if missing)
- `apps/web/src/i18n/messages/overview.tsx`, `merge.tsx`
- `apps/web/e2e/edit.spec.ts` (create), `apps/web/e2e/support/mock-azure-devops.ts`,
  `apps/web/e2e/merge.spec.ts` (the draft test's expectations),
  `apps/web/e2e/fixtures/**` (work item search fixtures, if needed)
- `apps/cli/src/setup.ts` (`PAT_SCOPES`), its test if it asserts the list
- `docs/reviewing.md` (a section "Editing a pull request"), `docs/sign-in-and-security.md`
  (the scope sentence), `README.md` (one bullet), `.factory/design/DESIGN.md` (Overview
  layout and the new controls)
- `.factory/plans/README.md` (status only)

**Out of scope** (do not touch):

- Reviewers: adding, removing, required or optional (decision 2).
- Changing the target branch (`targetRefName`), creating pull requests, editing from the
  review mode's top bar.
- Label suggestions; creating or editing work items; work item links other than this pull
  request's.
- `apps/cli/src/server.ts` (the CSP) and `ALLOWED_ORIGINS` in `client.ts`: no new host is
  needed.
- The comment write functions and `review-controller.tsx` beyond passing its `drafts` and
  `images` to the description editor.
- `apps/web/src/features/pr-summary`: the AI summary is not refreshed by an edit.

## Git workflow

- Work on the current branch unless the operator names another. Commit subjects are
  imperative sentences without a prefix ("Add whitespace filtering and review roadmap plans").
- Commit only if the operator asked. Do not push or open a pull request unless told to.

## Steps

### Step 0: Live check (needs the owner; do it first, it can change Steps 1 and 3)

Ask the owner before any write. Use the owner's test organization `skox00`, pull request 32
(the owner's own, no reviewers, so the vote reset of L1 harms nobody) and a scratch work
item the owner names. Use a PAT with **Code (Read & write)** and **Work Items (Read &
write)**, given through the private secret card (file delivery), never in chat, and a
throwaway config directory deleted afterwards. Add the section to `live-check.ts` behind
`AZDO_ONLY=edit` and `AZDO_ALLOW_WRITES=1` (refuse without both). Every probe restores what
it changed.

1. **L1 draft**: `PATCH { isDraft: true }`, read, then `PATCH { isDraft: false }`, read.
   Record both answers' `isDraft`.
2. **L2 labels**: `POST labels { name: 'azdiffs-probe' }`; `GET pullrequests/{id}` and record
   whether `labels` contains it; `DELETE labels/azdiffs-probe`.
3. **L3 work item link**: read the scratch work item's relations (record the exact `url` of
   an existing pull request link if it has one); `PATCH` the `add` with the `%2F` url at the
   organization-level path; `GET …/pullRequests/32/workitems` and record whether the id is
   listed; then unlink with `test /rev` + `remove`. Record the statuses.
4. Title and description: `PATCH { title }` with a suffix and back; the same for
   `description`. Record that the answer carries the new text.
5. Write the answers into this plan's facts table with the date.

If the owner is not available, continue with Steps 1–6 against the mock, report L1–L3 as
unverified, and leave the plan row as `DONE — live check pending`.

### Step 1: The package

The functions of "Package API", their exports and tests. `isDraft` and the artifact url
shape follow Step 0's answers when they exist.

**Evidence**: `cd packages/azure-devops && bun test` → all pass.

### Step 2: Title and description

`edit-text.ts`, `use-save-text.ts`, the two editors, the composer's two props, the wiring in
`overview-view.tsx`.

**Evidence**: on the mocked pull request, editing the title sends one GET and one PATCH with
only `title`; the heading and the sidebar row show the new title.

### Step 3: Work items and labels

The picker, the label editor, the rail sections' new props, the mutation hooks.

### Step 4: Draft and publish

`merge-actions.ts`, its table tests, the controller and the dialog, the strings.

### Step 5: Mock and browser tests

Extend the mock, write `apps/web/e2e/edit.spec.ts` (Test plan), update the draft test in
`merge.spec.ts`.

### Step 6: Documentation and gates

`PAT_SCOPES`, the docs and DESIGN.md listed in Scope. Run every command in "Commands you
will need".

## Test plan

**Package** (`packages/azure-devops/src`; model on `writes.test.ts`, which fakes `fetch`):

1. `updatePullRequestText`: sends only `title`, only `description`, or both; refuses no
   field, a blank title and 4,001 characters without a request; a `null` parse answer.
2. `setPullRequestDraft` sends `{ isDraft }` only.
3. Labels: the POST body and path; the DELETE path percent-encodes a name with a space and a
   slash; a 204 or empty 200 does not throw.
4. `workItemSearchQuery`: empty text, plain text, a quote (`O'Brien` → `O''Brien`), a control
   character, 150 characters cut to 100; the query never contains an unescaped `'` from input.
5. `pullRequestArtifactUrl` / `isPullRequestArtifactUrl`: both spellings, different case,
   another pull request id (false), another repository (false).
6. `linkWorkItem`: method, organization-level path, `Content-Type: application/json-patch+json`,
   the exact body.
7. `unlinkWorkItem`: picks the right index among other relations; sends `test /rev` with the
   read revision; `'not-linked'` sends nothing; a 409 followed by a changed revision retries
   once and no more.
8. `searchWorkItems`: `$top`, the project in the path, ids parsed from `workItems`.

**Unit, web**: `edit-text.test.ts` (`normalizeTitle`, `descriptionCount` at 3,599 / 3,600 /
4,000 / 4,001, `parseWorkItemQuery` for `''`, `'7'`, `'#12'`, `'a'`, `'ab'`, `' 12 '`);
`merge.test.ts` gets one case per changed row of the table (draft → publish primary; ready →
mark-draft in secondary; auto-complete set → no mark-draft; completed and abandoned
unchanged).

**e2e** (`apps/web/e2e/edit.spec.ts`; model on `overview.spec.ts` and `merge.spec.ts`):

1. Title: edit, Enter → one GET and one PATCH `{ title }`; heading and sidebar row updated.
   Esc cancels with no request and returns focus to the pencil. Blank shows the message.
2. Description: Edit → the composer holds the Markdown source; toolbar and preview work;
   Save sends `{ description }` only; the section renders the new text. An empty description
   can be saved and shows "No description provided.".
3. Description draft survives a reload and reopens the editor; Cancel asks before discarding.
4. 4,001 characters: the count shows, Save is disabled, no request.
5. Decision 6: with `changeBeforeSave`, Save sends no PATCH and shows the notice; "Show
   theirs" shows the other text; "Save mine anyway" sends the PATCH.
6. A refused save (403): the editor stays open with the text and the repository wording.
7. Work items: the empty picker lists "Assigned to you"; typing `#` and a fixture id that is
   not linked (the linked ones are `WORK_ITEM_IDS`, 4101 and 4102) finds that id; typing
   a title searches (one WIQL request after the debounce, not one per key); a linked item
   shows "Linked" and cannot be chosen; choosing one sends the JSON Patch and the row appears.
8. Unlink: GET with relations, then the `test` + `remove` PATCH; the row disappears.
9. Work item write refused without CORS headers: the access message shows, the sign-in
   state stays signed in (the pull request is still readable), nothing is linked.
10. Labels: add (POST, chip appears), duplicate in another case (no request, "Already on
    this pull request."), remove (DELETE with the encoded name).
11. Draft: "Publish" sends `{ isDraft: false }` once and the status pill reads Active.
    "Mark as draft" asks first; Cancel sends nothing; confirm sends `{ isDraft: true }`, the
    pill reads Draft and the reviewers show no vote.
12. Completed and abandoned pull requests show no edit control anywhere.
13. Keyboard only: open each editor, operate it and close it; focus returns to its opener.
14. Both color schemes render the editors (`emulateMedia`, as the existing scheme loops do),
    and `problems.list` is empty in every test.

## Done criteria

- [ ] Title and description are edited in place on the Overview and show what Azure DevOps
      answered (e2e 1, 2).
- [ ] A save never overwrites a field that changed meanwhile without an explicit second
      press (e2e 5).
- [ ] A description over 4,000 characters is never sent (package 1, e2e 4).
- [ ] Work items are found by id or title, linked and unlinked (e2e 7, 8); a refusal never
      signs the user out (e2e 9).
- [ ] Labels are added and removed (e2e 10).
- [ ] A draft can be published and an active pull request marked as draft, with a
      confirmation only for the latter (e2e 11; `merge.test.ts`).
- [ ] No user text reaches WIQL unescaped (package 4).
- [ ] Every new write is sent at most once per action (e2e: double click in tests 1, 10, 11).
- [ ] `git diff --stat 4cc428c -- apps/cli/src/server.ts apps/web/src/features/pr-summary`
      prints nothing, and `ALLOWED_ORIGINS` is unchanged
      (`git diff 4cc428c -- packages/azure-devops/src/client.ts` prints nothing).
- [ ] `ptBR` and `es` have every new string; `bun run typecheck` exits 0.
- [ ] `bun run lint`, `bun run test`, `bun run e2e`, `bun run pack:check` exit 0, and the new
      spec passes three times in a row.
- [ ] L1–L3 are recorded from the live check, or reported as pending.
- [ ] `docs/reviewing.md`, `docs/sign-in-and-security.md`, the README bullet, DESIGN.md and
      `PAT_SCOPES` describe the feature.
- [ ] No file outside "In scope" is modified (`git status --short`).
- [ ] Plan row updated in `.factory/plans/README.md`.

## STOP conditions

- **L1: Azure DevOps ignores or refuses `isDraft` in the PATCH.** Do not look for another
  route. Ship the rest, keep today's draft explanation, and report.
- **L2: the pull request read does not carry labels.** Add a labels read
  (`GET …/pullRequests/{id}/labels`, Pull Request Labels - List) as its own query and say so
  in the report; that is an in-scope adaptation, not a stop. Stop only if neither read
  returns a label that was just added.
- **L3: the work item link is refused in both url spellings**, or the linked item does not
  appear in `…/pullRequests/{id}/workitems`. Ship without work item writes and report the
  exact answers.
- **A work item write needs a host other than `dev.azure.com`**, or a change to the CSP or
  `ALLOWED_ORIGINS`. Report first.
- **A refused work item call signs the user out** in a path `keepSessionOnUnauthorized` does
  not cover. Never ship that.
- **The overwrite check cannot be made reliable** (for example Azure DevOps normalizes the
  description on save, so a re-read never equals what was sent). Report what differs before
  loosening the comparison.

A changed excerpt, a renamed helper or a failing test of your own is a reason to adapt and
recheck, not to stop.

## Maintenance notes

- **Reviewers should check**: `workItemSearchQuery` (the only place user text meets WIQL);
  that every work item call keeps the session on a refusal; that the description editor
  cannot send while over the limit; that `mergeActions` never offers "Mark as draft" while
  auto-complete is set.
- **Plan 016 (pending reviews)** changes the composer too. The description editor uses the
  composer only through its props, so the two meet in `ComposerProps`.
- **The reviewers plan (next)** will need an identity search. `GET https://vssps.dev.azure.com/{organization}/_apis/identities?searchFilter=General&filterValue=…`
  is documented (scope `vso.identity`), but that host is in neither `ALLOWED_ORIGINS` nor the
  CSP, and its browser and PAT behavior is unverified. The add itself is the documented
  `PUT …/reviewers/{id}` azdiffs already uses for votes.
- **Later**: label suggestions from the labels seen in the inbox lists; editing the target
  branch; refreshing the AI summary after a description edit; work item links to commits.
