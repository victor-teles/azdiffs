# Plan 021: Review a visual map of changed behavior, investigate risks and verify fixes

> **Executor instructions** — Build the four increments below in order unless a specific
> increment is requested. Each has its own acceptance check and can ship independently.
> Preserve unrelated work. Record completed increments and evidence in the 021 index row.
> Only mark DONE when all four pass. This is a proposal, not a record of owner approval.
>
> **Drift check** — Run `git status --short` and
> `git diff --stat 297e03f -- apps/web/src/features apps/web/src/routes apps/web/src/components apps/web/src/i18n apps/web/e2e apps/cli/src/ai docs/reviewing.md docs/sign-in-and-security.md README.md .factory/plans/README.md`.
> Recheck the comparison, attachment, AI and thread contracts below. Adapt to routine drift.

## Status

- **Priority** P2, with the visual review map and findings first. **Effort** L overall. **Risk** HIGH for
  sending PR content to an existing AI provider, MED for stale state and clipboard disclosure.
- **Depends on** 005, 006, 007, 012, 015 and 017, all implemented. No pending plan blocks this.
- **Category** direction. **Planned at** `297e03f4a13af9c4bd9dfe35c51c7ee4ffa105f3`,
  2026-12-20, clean worktree before planning.
- **Built** 2026-12-20, all four increments; evidence in the [index](README.md). One deviation
  in "Review guide in Files": a jump is not a single scroll. The diff view clamps a scroll
  while the page is still short, so diffs and thread cards that arrive later pushed the cited
  line off the screen. `use-guide-review.ts` keeps the requested file or line in place until
  they are loaded. The reviewer's first wheel, touch, press or key ends that, and later renders
  never scroll again.

## Why this matters

A reviewer opening a large agent-written PR needs to know what changed for a user,
where to check it, and which parts still deserve attention after a fix. A summary can
describe a change, but today the reviewer must reconstruct the path from that description
to the implementation, tests and subsequent pushes. Make that path navigable. Keep the
reviewer's judgment separate from AI suggestions, author evidence and CI results.

### Product decision

**Visual review is the first view after analysis.** A reviewer should be able to explain
the change, follow its consequences, and decide what to test before reading any code.
The existing Overview stays fast and private on first open. One explicit **Analyze changes**
action opens a connected map with findings. Code is available on demand. The guide in
Files is a second view of the same analysis, with no second AI run. Screenshot comparison
is supporting evidence for UI changes. Backend, data and infrastructure changes also
get a visual review when relationships are supported by the patch.

### One review, end to end

Take a PR that changes search and also updates a dependency. Its first map asks
**“When a search has no matches, can the user clear the filter and see results again?”**
The flow connects **Empty state → Clear filters → Reload results**. Selecting Clear
filters shows that the new reset also clears the workspace selection. The reviewer sees
the possible consequence and can try a two-workspace scenario before opening the exact
changed line. A separate test node shows what changed in the regression test.
A lockfile skipped by the model remains visible. Two screenshots in the description show
the reported states. Neither a screenshot nor a test filename proves the interaction works.

The reviewer finds that clearing the filter loses the selected workspace, comments on
the handler and saves update 3 as their review point. The author copies just that thread
for their coding assistant. After update 5, the reviewer can go straight to the 3 → 5
comparison, inspect the fix and then return to the whole PR. Nothing votes, resolves
the thread or advances the review point on their behalf.

## What to borrow from Assert

Public product material and documentation reviewed 2026-12-20. These are descriptions
of Assert's workflow, not results from testing its authenticated app. Priorities and
azdiffs designs below are recommendations. The [existing roadmap](ROADMAP.md) supplies
candidate IDs, not a current inventory of shipped features.

| Reviewer question | Assert concept and source | azdiffs decision |
| --- | --- | --- |
| Where should I start? | [Reviewable units](https://docs.assert.dev/reviewing/clusters.md) group related edits across files. [Maps and flows](https://assert.dev/changelog) expose relationships and execution order. | **1 · Review map** (extends C2). Connect changed behavior, call out potential problems on nodes and offer an ordered guide through the same evidence. Keep the full diff available. |
| What will someone experience? | [Product review essay](https://assert.dev/writing/new-way-of-reviewing-software) and [previews](https://docs.assert.dev/reviewing/previews.md) put specific product states next to the code. | **2 · Compare screenshots** (related to A7). Show existing Azure PR evidence side by side. Keep the original description and discussion available. |
| What needs another look? | [Re-review](https://docs.assert.dev/reviewing/re-review.md) separates old work from the latest edits. | **3 · Since my review** (A4). Explicit local review point backed by an Azure update and commit. |
| How do I get a fix and inspect it? | [Agent handoff](https://docs.assert.dev/integrations/agents.md) carries selected feedback into a coding session and back into review. | **4 · Copy feedback** (B2). Preview a prompt, copy it, verify the next update with step 3. No agent credentials. |
| What can I safely skim? | [Move detection](https://docs.assert.dev/reviewing/navigation.md) and [repeated edits](https://assert.dev/changelog) distinguish mechanical edits from new logic. | **Later.** Start with exact moved blocks in already loaded text and link both ends. Require an ambiguous-match fixture and preserve every raw line and thread before considering similarity or dimming. |
| Can my drafts survive a rewrite? | [Draft relocation](https://assert.dev/) can ask for help when lines change. | **Later, after [016](016-pending-reviews.md).** Offer an old/new anchor comparison and explicit confirmation. Preserve the original if uncertain. 016 deliberately pins pending comments to their original update. |

Start with the map because it shows which behavior may break and where to look first. Screenshot comparison provides direct evidence where authors
already supply it. Steps 3 and 4 form a second useful release for teams without AI tools.
All three browser-only features work without generating a map.

## Current state and protected contracts

Paths below are relative to `apps/web/src/features/` unless otherwise stated.

- `pr-overview/components/overview-view.tsx:127–151,680–726` mounts `<SummaryCard />`,
  the section tabs and `<ChangedFiles />`. The preview stops at 12 files. Use the complete
  `useChangeSet` result. The existing **Review changes** link opens the entire PR.
- `pr-files/queries.ts` owns the iteration, comparison, change and thread queries.
  `packages/azure-devops/src/iterations.ts` sorts updates by id. Files uses the latest
  update and an optional earlier one. `pr-files/components/files-view.tsx:222–235`
  already passes the same comparison to changes and tracked threads.
- `pr-files/components/files-view.tsx:408–419` has `openFromTree(path)`, which expands
  collapsed cards before scrolling. `pr-files/viewed-store.ts:25–28` uses
  `if (file.objectId !== undefined) return file.objectId` and a deletion fallback.
  Reuse this store and its existing per-path semantics. Reading a delta can mark a
  version Viewed. This alone cannot establish that someone finished the whole PR.
- `pr-summary/collect.ts:13–28` caps the patch at 300 KiB and each file at 40 KiB, with
  four concurrent loads and five skip reasons. `pr-summary/use-summary.ts` owns consent,
  collection, tool choice and cancellation. `apps/cli/src/ai/summary-endpoint.ts:104–171`
  guards requests, reads cached summaries, limits concurrent runs to one and handles
  disconnects. A lookup can return an older summary. A stale guide could point to wrong
  code, so guide reuse needs stricter matching.
- `apps/cli/src/ai/tools.ts` currently offers Claude Code and version-gated Copilot
  1.0.18. Codex is disabled. Follow actual detection, even where old plans or docs differ.
  Azure reads stay browser-direct. The opt-in AI request is the existing exception for
  sending a diff through loopback to a CLI and its provider.
- `pr-overview/queries.ts:36–65` gets **all** threads with untracked positions.
  `pr-overview/timeline.ts` omits file threads from the timeline. `pr-files/thread-anchors.ts`
  owns classification, sides, visible comments and resolution. `pr-review/thread-cache.ts`
  assigns negative IDs to optimistic entries. `pr-review/drafts.ts` is separate session data.
- `apps/cli/src/ai/prompt.ts:110–124` already asks the Markdown summary for possible
  bugs, security concerns and performance problems. The map needs its own structured
  response. Do not parse those translated Markdown headings. `pr-overview/checks.ts`
  supplies PR-wide policy and status results with no per-line attribution.
- `pr-files/diff-items.ts:186–229` exposes `isLineRendered` and `lineTextOf`.
  `pr-files/components/files-view.tsx:554–565` demonstrates line scrolling for composers.
  Reuse the scroll behavior without opening a composer or changing the current selection.

## 1. Review the behavior map and investigate findings

**L · First usable increment.** Leave **Summarize changes** intact. In the existing
Overview AI area add **Analyze changes** using the same tool picker, provider
disclosure and progress/cancel pattern. Make the two actions alternatives. Each click
runs only the chosen operation. Keep the previous successful summary available.
With no supported tool or usable iteration, keep the regular Overview and Files flow.
Keep one internal `guide` operation for the map, list and Files sidebar.

### 1a. Establish what the analysis can actually see

1. Reuse the collector and guarded `POST /api/ai/summary` route with a validated
   `mode: 'guide'` discriminator. Absent mode keeps the existing summary contract,
   including its cache and response. Reject unknown modes. Share the run lock, guard,
   1 MiB request limit, tool allowlist, timeout, cancellation and 64 KiB answer cap.
   Keep guide results in the browser's in-memory TanStack Query cache only. Bypass
   both reads and writes of the CLI summary cache for this mode. Reject guide requests
   with `cachedOnly: true` before dispatch. No automatic generation,
   retries, background refresh or second call to repair output.
2. Keep the current data envelope. Derive the included path set from the exact collected
   change set minus skipped entries. In `apps/cli/src/ai/prompt.ts` reuse data escaping,
   description limits and locale. Ask for the most consequential behavior first, a
   reviewer-checkable question per group and an ordered path through implementation,
   callers and relevant tests. Request observable inputs and expected outcomes for
   non-UI changes too. Treat all PR text as untrusted. Never infer that a test ran.
   Do not add discussions, work item content, images, credentials or extra repository reads.
3. Return the bounded tool text in a guide-specific response with the requested update,
   head and tool. Validate the envelope and parse the text as a single JSON value with
   Valibot in the web app. Use the following example as the output contract.

   ```json
   {
     "groups": [{
       "title": "Recover from an empty search",
       "question": "Does clearing a filter restore results in the same workspace?",
       "steps": [
         {"id":"empty","label":"Empty state","path":"ui/EmptyResults.tsx","reason":"Offers a reset action."},
         {"id":"clear","label":"Clear filters","path":"ui/filters.ts","reason":"Resets the search state."},
         {"id":"load","label":"Reload results","path":"api/search.ts","reason":"Uses the selected workspace."},
         {"id":"test","label":"Reset test","path":"tests/search.test.ts","reason":"Checks the reset behavior."}
       ],
       "links": [
         {"from":"empty","to":"clear","relation":"calls"},
         {"from":"clear","to":"load","relation":"supplies"},
         {"from":"test","to":"clear","relation":"tests"}
       ],
       "findings": [{
         "step":"clear","category":"bug","impact":"high",
         "title":"Clearing filters may lose the selected workspace",
         "trigger":"A user clears filters while a specific workspace is selected.",
         "consequence":"The refreshed results may come from the default workspace.",
         "evidence":{"side":"additions","line":42,"quote":"setFilters(defaultFilters)"},
         "verify":"Choose a non-default workspace, clear filters and check the active workspace."
       }]
     }]
   }
   ```

   Bound to 1–12 groups, 1–20 steps and 0–24 links per group. Require local unique
   step IDs matching `[a-z0-9_-]{1,32}`, labels up to 48 characters, titles up to 100,
   paths up to 4096 and other prose up to 280 per field, except the 512-character
   evidence quote. Require nonblank plain text.
   Use exact current display paths including deletes, without leading slash or patch prefix.
   No fuzzy path matches, rendered model links, markup, CSS, commands or coordinates.
   First valid path wins, flag ambiguous IDs and drop links and findings targeting them.
   Ignore unknown, skipped and duplicate paths. Drop empty groups. Validate links and
   findings individually so one bad item cannot erase an otherwise useful map. Show a
   partial-result note and the number discarded. Invalid outer JSON, a broken envelope,
   oversized output or no usable groups gets a local error and manual retry.
4. Add every unassigned changed file to **Other changes** in tree order with its actual
   skip reason where known. Show counts such as “8 of 11 files grouped · 3 other”.
   Every path appears once across the guide and remainder, even for large PRs.
   Whole-file ownership is an intentional first limit. Never mark a hunk or behavior
   verified, suppress a file or imply that excluded content was analyzed.
5. Key the in-memory result by organization, repository ID, PR, viewer, iteration,
   source SHA, locale and tool. Invalidate it on a known title/description change.
   Cancel on navigation away during generation or input change and ignore late results.
   A guide may disappear on reload or cache eviction. On a new update show the ordinary
   file tree with a route back to regenerate. Never attach the old guide to a new head.

### 1b. Make relationships and uncertainty visible

- After analysis, show one behavior at a time in the Overview center column. Keep
  description, checks, discussion and the full PR within reach. Lead with the question,
  update and counts for files included, skipped, grouped and unassigned. Show **Map / List**
  and a behavior picker with finding counts. Start on the highest-impact supported
  finding, preserving group order for ties. With no findings, use the first group.
  The Overview picker changes only the displayed behavior. Stay on the map until
  an explicit action to open Files.
- Each node names an action or responsibility. Its detail explains the change and
  names its file. Arrows encode only **calls**, **supplies** (data flows from → to)
  or **tests** (test → subject). Describe direction in the list too. The model may
  propose a relation only when visible in the supplied changes. Label the diagram
  **Inferred from the diff**. Valid endpoint IDs alone cannot prove runtime behavior.
  Reject self-links, duplicates, dangling or cross-group links. Never connect nodes
  merely because the model returned them in sequence. Keep isolated nodes visible.
- Use focusable HTML controls and a decorative SVG connector layer. Derive positions
  locally in stable topological ranks, ordered by step order within ranks. Use rounded
  orthogonal connectors, readable relation labels and a visible selected state. For
  narrow panes try a top-down layout. For cycles, dense groups (>8 nodes or >10 edges),
  missing links or a layout that cannot fit without clipping or overlapping labels,
  show the equivalent list with named relationships. Disable Map and explain the reason.
  Re-enable it when the group fits. Keep the selection and restore the last chosen
  view across resizes. No free-form canvas, graph library, drag or zoom required.
- Add a compact **Findings** list below the map, ordered by impact then group and
  step order. Filter by category across the PR. Selecting a finding reveals its group,
  highlights its node and neighbors and shows the trigger, possible consequence,
  exact source citation and a way to check it. Selecting a node shows its rationale,
  related steps and all its findings. Keep **View change** and **Open file** explicit.
  An empty filter shows a reset action. A clear node has no reported findings, never
  a green safety verdict. List and map share selection and have keyboard parity.

### 1c. Give every potential problem an evidence requirement

Use the same single request. Ask for zero to twelve distinct, consequential findings
across the PR. No quota per category. Use only the categories below. A category is a
way to filter risk, so avoid a separate generic risk bucket or an aggregate score.

| Category | Example review question | What establishes the outcome |
| --- | --- | --- |
| Bug | Can a slow response replace newer results? | Reproduce with reversed response order or inspect a regression test result. |
| Security | Does the new diagnostic event follow the team's data-handling policy? | Review the fields against that policy and inspect any existing review or check. |
| Performance | Does every keystroke now trigger another request? | Compare request counts under the same input. A model cannot measure latency here. |
| Design | Does the empty state still offer a way to recover? | Compare the supplied states and try the interaction. |
| Accessibility | Where does focus go when the reset control disappears? | Test the keyboard flow and accessible announcement in the product. |

- Wire categories are `bug | security | performance | design | accessibility`.
  Accept only `high | medium | low` for impact and `additions | deletions` for side.
  **Impact**
  estimates consequences if the concern is real. High covers data loss, privacy or a
  blocked critical flow, medium a material regression with a workaround, low a localized
  nuisance. Explain the consequence. No confidence percentages. Keep subjective style
  preferences, generic advice, speculative attack scenarios and pre-existing issues out.
  Surface defensive review questions and existing Azure checks separately. No active
  scanning. Only infer design or accessibility concerns supported by changed code.
  The model cannot see the screenshots, live product, timings or CI logs.
- Validate a finding against its own step's exact submitted file patch. During collection
  in `pr-summary/collect.ts`, keep an in-memory index of changed lines from each included
  file's patch before concatenation. Walk hunk headers and old/new counters, skipping
  metadata and no-newline markers. Context advances both counters but is ineligible.
  Require a positive safe integer, correct side and exact nonblank changed-line quote
  (up to 512 characters, ignoring outer whitespace and CRLF). Never relocate a near
  match. Drop unsupported references. Sort by descending impact, group order, step order
  and original finding order. Keep the first occurrence per path, side, line and category,
  then the first 12 across groups. Report truncation separately from invalid references.
  Use the local line as the displayed quotation. A match validates the location only.
- Label each item **AI suggestion · needs verification**. Show Azure results from
  `useChecks` in the existing rail with their own source and state. A passed build,
  test file, screenshot or matching quotation cannot confirm or close an AI finding.
  With zero supported findings say “No findings in the analyzed changes” and expose
  skipped files and rejected items. If all proposed findings failed validation say
  “Could not verify the references” instead. No auto-comments, votes or merge gates.
- Keep per-finding **Checked / Dismissed / Reopen** in memory for this analysis only.
  Checked records a human inspection, without claiming the issue was fixed. Retain
  dismissed items behind a visible filter. Reset on regeneration, identity or revision
  change. No action changes Azure status, Viewed marks or the review point.

### 1d. Let reviewers inspect code on demand

1. **View change** opens the exact side and line, **Open file** opens the node's path,
   and **Start guided review** uses the first unviewed step. Pass the selection as an
   opaque, short-lived reference scoped to the validated in-memory analysis. Never put
   quotes, findings or source excerpts in URLs or persistent storage. If the reference
   expires, fall back with a notice. Return to the same map selection on Back if current.
   Open Files in the same tab via `pull-request/links.tsx` and validated
   `?panel=guide` on both route forms. Translate this in `pr-files/files-search.ts`
   and the Files routes into the existing Files panel with the guide visible. Reveal
   a collapsed sidebar on this explicit action. In `pr-files/components/review-sidebar.tsx`
   put a **Guide / Tree** switch inside Files when a matching guide exists. Preserve the
   Commits and Conflicts controls. Use the same selected tool across the two views.
   On a cold link, missing guide or `since` comparison, fall back to the tree. Explain
   the fallback for a requested guide. Preserve an explicit comparison.
2. Prioritize an explicit map target over the default first unviewed step. Wait until
   the matching file is mounted and its diff ready. Recheck revision, path, side and
   quotation with `lineTextOf` before scrolling. If hidden by whitespace, offer the
   existing per-file reveal and retry. If unavailable, open the file with a reason.
   Never silently jump to a nearby line or change the global whitespace preference. Do not
   steal scroll or focus again on a background render. Selecting a group in the Files sidebar opens its
   first unviewed file, or the first file if all were viewed.
   Each step calls `openFromTree`. **Next unviewed** walks guide order including Other,
   wrapping once and disabling when done. Derive counts from the same Viewed set as
   the header. Retain source order, search, keyboard navigation, filters, totals, comments
   and suggestions in the one CodeView. The tree filter shortcut returns to the tree.
   Do not add a separate progress store or a bulk “reviewed” action.

**Acceptance** — Given 15 changed files, two behaviors, a generated lockfile, an invented
path and a duplicate, the guide accounts for exactly 15 real paths. Selecting a previously
Viewed file reopens it without clearing its mark. A fresh push invalidates the guide,
preserves unchanged Viewed marks and starts no AI run. The summary still works on its own.
A reviewer can follow one inferred relationship, state what might fail and how to test it
without opening Files, then jump to the exact changed line. A fictional path, mismatched
quote, hidden line, stale analysis or passed build cannot produce a verified finding.

## 2. Compare product evidence supplied with the PR

**M · Browser only.** Add **Compare screenshots** beside the rendered Overview
description when at least two distinct, eligible images are present. Reuse the existing
Markdown parse and image handling in `apps/web/src/components/markdown.tsx`. Scope
collection to the saved description. Do not parse Markdown with a URL regex, scan
arbitrary links, or include draft previews, AI text or images from other threads.

- Use `attachmentImages` in `pull-request/pull-request-layout.tsx:277–291`, the existing
  URL resolver, validated raster bytes, query cache and blob URL cleanup. No new image
  origins or requests to arbitrary preview hosts. Avoid a second download. Keep normal
  inline images, single-image zoom and link fallback intact.
- In a named dialog show two distinct images with source alt text and position. Default
  to the first two in document order. Allow choosing a pair and swapping sides. Label
  them A and B unless the author supplies more specific captions. Say “From PR description”.
  An image has no verified commit association. Never invent before/after order, claim
  live execution or claim the current build passed. Stack on narrow screens.
- **Discuss** opens the existing PR Discussion section and focuses its composer. Keep
  existing draft text. Leave publishing to the normal Send action. No new annotation
  format or write. If an image fails, retain the good side and link fallback. Reset on
  PR change, close or removal of the selected image.

**Acceptance** — A reviewer can compare two of three screenshots, swap, then discuss
without a write. One image, repeated URLs, an SVG masquerading as a PNG or an external
URL cannot form a valid pair. The feature is absent on text-only PRs.

## 3. Save a review point and return to the exact comparison

**M · Browser only.** Add **Save review point** in Files → View options for a loaded
PR comparison. Explain “Compare future pushes with update N on this browser.” Allow
partial reviews. Saving records a baseline, never a verdict. Show the saved update
with **Clear** and provide **Since my review · update N** beside the usual comparison
choices and as a secondary link by **Review changes** on Overview when newer work exists.

- Store only a versioned record of `{iterationId, sourceCommit}` in localStorage keyed by
  lowercased organization, repository GUID, PR id and authenticated Azure user id
  (`review.me`). Use the injected storage pattern in `viewed-store.ts` with a shared
  in-memory fallback and visible “This tab only” if persistence fails. No anonymous
  bucket. No content, token, username, guide or thread text. Handle malformed records,
  account switch and cross-tab updates. Leave existing Viewed keys alone. If any files
  remain unviewed, show that count for the current comparison before saving. Keep the
  full PR link equally accessible so the reviewer can finish earlier work.
- Save **the displayed right side** when ready, including in a delta view. Do not advance
  while opening, scrolling, copying, voting, marking Viewed or receiving a refresh.
  A stale screen must never silently save a newer revision. Disable saving during a
  comparison change, on failed loads, without identity or SHA and in commit views.
- Resolve both saved id and SHA against `useIterations`. Same update means no delta
  link. For a valid older entry, reuse `/files?since=N` through both link forms, show
  the active baseline and **All changes**. Reuse the current tracked-thread and diff
  queries. Keep manual comparisons and browser history intact. No extra inbox calls.
- Missing or mismatched history disables the shortcut with an explanation and reset.
  A force-push, retarget or rebase after the checkpoint can include unrelated changes.
  Warn and offer the full PR. A zero-file comparison means no file changes between
  those updates. Never imply prior files were reviewed or earlier feedback resolved.

**Acceptance** — Save update 3, navigate away, then load update 5. One click compares
3 → 5 with correct old-side lines and tracked threads. All changes restores the base.
Repeat with a missing update, a changed SHA, a different account, blocked storage and
a push during review. No case writes to Azure or changes the reviewer's vote.

## 4. Copy selected feedback for the author's agent

**M · Browser only.** Add **Copy feedback** to Overview → Discussion. Build a local
selection dialog from `useOverviewThreads`, including published file and PR threads.
Use `anchorThread`, `visibleComments`, `isResolved` and `compareThreads` rather than
reimplementing the timeline. Initially select nothing. Allow one, several or all open
threads. Exclude activity, deleted, resolved and temporary entries and unsent drafts.

- Show each thread's location and first line. Preview the exact plain text to copy.
  Include repository, PR number, source branch, current update and head when known,
  thread IDs, Azure-reported paths, side/range where known and visible published
  replies in order. Label positions as reported by the thread. Overview positions can
  be old. Do not fabricate current line numbers or fetch code snippets.
- Start with a fixed request to verify each issue against the current branch, make
  relevant fixes and report tests and unresolved questions. Quote feedback as untrusted
  data, escape delimiters and preserve suggestion text. Show a reminder to inspect the
  text before sharing. No extra identities, local URLs, credentials, binary attachments,
  automatic agent launch or automatic post. Comment text itself can contain sensitive data.
- Pause copying during PR thread mutations using the shared `filesKeys.allThreads(scope)`
  mutation key in `pr-review/review-controller.tsx:189`. Reconcile by id on refresh. If selected
  content, status or head changes, require the user to check the refreshed preview.
  Remove ineligible choices visibly. Prevent copying an empty selection.
  Only the explicit **Copy prompt** action writes to the clipboard. On rejection retain
  a selectable read-only preview for manual copying. Clear selection on dismiss or PR change.

**Acceptance** — Select a line thread with a reply and a PR thread from a mixed discussion.
Only those two are in the preview and clipboard. Simulate resolution during selection and
denied clipboard access. No network request is triggered by selection or copy, no agent
runs and the published discussion and any unsent text remain unchanged.

## Shared implementation rules and scope

- Keep the CLI-embedded React app, browser-direct Azure client, existing CSP and Node
  20 runtime. No new runtime dependency, endpoint, Azure permission or hosted service.
  No PR checkout, PR code execution, iframe, deployment preview, agent session import,
  chat, MCP, scheduled merge or automatic review action. Existing auto-complete and
  conflict resolution keep their current behavior.
- Use the existing TanStack Query data and current authenticated scope. Separate pure
  validation, ordering and text formatting from network, clipboard and storage effects.
  Treat query refresh as the source of update changes. Reopening or refreshing the PR
  must work. This plan adds no push subscription or polling service.
- Match `.factory/design/DESIGN.md`. Keep the Overview center column at 820px maximum,
  dense rows at 13px, metadata at 12px, existing surface, border, muted and accent
  tokens and one primary action per area. Keep 28px tree rows and 44px file headers.
  Use the existing controls, popovers, image preview and `pr-merge/components/modal.tsx`
  focus pattern. Name controls, provide visible focus, announce errors and copy results,
  support Escape and restore focus to the opener or the requested destination. Preserve
  reduced motion. Localize all visible strings and accessible names via `useT()` in
  English, Brazilian Portuguese and Spanish.
- Limit source edits to affected modules and colocated tests in
  `apps/web/src/features/{pr-summary,pr-files,pr-overview,pr-review,pull-request}/`,
  the two `apps/web/src/routes/*pullRequestId.files.tsx` routes, Markdown/image components
  and tests in `apps/web/src/components/`, and `apps/web/src/i18n/`. In the CLI limit
  edits to `apps/cli/src/ai/{prompt,summary-endpoint}.ts` and their tests. Reuse the
  runner and adapters unchanged. Test fixtures, support and specs live in `apps/web/e2e/`.
- Update `README.md`, `docs/reviewing.md` and `docs/sign-in-and-security.md` where affected.
  Explain where content goes, local retention, comparison limits and how to clear the
  point. Reconcile statements that the server never receives content or only a summary
  can send it. Record 021 status in `.factory/plans/README.md`. Keep the roadmap, other
  plans, Azure package, extension, generated routes, release and auth code unchanged.
- Work on the assigned branch (planned on `t3/assert-review-concepts`). No commit, push,
  PR, real provider invocation, live Azure write or release without authorization.

## Test plan and commands

Use public behavior as the assertion. Add these unit and browser cases as each increment
lands. Use the existing fake Azure service and the no-tools fake CLI. Extend fixtures
only to model external inputs. Inspect the UI as well as the resulting requests.

| Increment | Unit and integration cases | Playwright evidence in `apps/web/e2e/behavior-review.spec.ts` |
| --- | --- | --- |
| Guide | Extend `prompt.test.ts`, `summary-endpoint.test.ts` and add `pr-summary/guide.test.ts`. Cover mode validation, invalid guard, busy across modes, cancellation, localized prompt injection strings, budget boundaries, unknown/skipped/duplicate paths, renames, deletes, invalid JSON, one-file and zero-eligible cases. Assert the output path set equals the input and has no duplicates. | Adapt `summary.spec.ts` and `files.spec.ts`. Count zero guide runs or extra content reads before consent, one per explicit generation, none on navigation. Exercise unsupported tool, error, cancel, late result, locale/PR/head changes, cold link, both URLs, keyboard jumps, collapsed sidebar, whitespace, hidden threads and Viewed. Confirm ordinary summary cache and commit mode are unchanged. |
| Map and findings | Add `pr-summary/review-map.test.ts` and extend `collect.test.ts`. Cover multiple hunks, patch-like strings, CRLF, renames, additions and removals, whitespace, context, unknown IDs, repeated lines, cycles and disjoint groups. Verify each category, limits, sorting, partial and empty results. | Use a fictional PR with a stale-result race, a clean counterpart, a sparse backend change, skipped files and mixed check results. Assert selection, filters, dismissal, keyboard parity, responsive fallback, exact left/right navigation, return, no false clearance on CI pass, no unintended writes and no second inference. |
| Evidence | Extend `apps/web/src/components/markdown.test.ts`. Check fenced examples, reference images, duplicate URLs, captions and disabled collection outside the description. | Follow `images.spec.ts`. Exercise valid, denied, spoofed, foreign and removed images. Check request origins, deduplication, swap, zoom, dialog focus, draft preservation and zero automatic writes. |
| Review point | Add `pr-files/review-point.test.ts` beside `view-state.test.ts`. Test scope isolation, storage failure, clearing, invalid history, exact id/SHA matching and every display state. | Extend the update fixtures used by `files.spec.ts`. Assert comparison and tracked-thread request parameters, back/forward, manual override, empty delta, rebase warning, cold reload, two tabs and account change. |
| Feedback | Add `pr-review/feedback.test.ts` beside `review.test.ts`. Cover selected IDs, replies, deleted text, temporary IDs, stale left/right ranges, PR-level comments, delimiters, Unicode and stable ordering. | Follow `review.spec.ts` and `overview.spec.ts`. Assert clipboard equals preview, manual fallback, refreshed selection, no leakage from drafts or another PR, and zero Azure writes or AI runs from copy. |

Run from the repository root during implementation. The focused repeat uses the e2e
bundle produced by the full run. Rebuild after edits.

| Purpose | Command | Expected |
| --- | --- | --- |
| Prepare if needed | `bun install --frozen-lockfile` and `bunx playwright install chromium` | Toolchain ready, lockfile unchanged |
| Static gates | `bun run typecheck` and `bun run lint` | Both exit 0 |
| Unit and adapter tests | `bun run test` | All workspaces pass |
| Browser tests | `bun run e2e` | Built CLI and mocked Chromium suite pass |
| Repeat changed flow | `cd apps/web && bunx playwright test e2e/behavior-review.spec.ts --repeat-each 3` | Three clean passes |
| Ship artifact | `bun run pack:check` | CLI with embedded web bundle passes package checks |

Review screenshots in both themes at 1440px and 1024px and a narrow layout in all
three locales. Check long paths, keyboard-only operation, clipping and the switch
between the map, list, tree and guide with conflicts present. Exercise the example review through
a simulated push. Record actual results and any gaps. Mocked tests cannot establish
live model quality, live Azure behavior or time saved.

### Evaluate analysis quality separately

Fake providers test rendering and validation only. Before claiming detection quality,
use an authorized provider on synthetic paired PRs with a known concern and its corrected
counterpart for each category, plus an unrelated refactor. Have a reviewer label expected
findings and relationships before seeing output. Record supported true positives, misses,
false positives on controls, wrong connections and rejected anchors by category. Count
a match only for the expected consequence and correct changed location. Treat a missed
high-impact case or repeated false alarm as a reason to revise the prompt and retest.
If no real run is authorized, report detection quality as unverified.

## Done criteria

- [ ] A reviewer can follow a concrete question to the relevant code and tests, locate
      everything the model skipped and return to the original tree without losing state.
- [ ] Map and list communicate the same relationships. Every displayed finding has a
      verified changed-line citation, potential consequence and concrete check. Reviewers
      can dismiss or revisit it without publishing anything or changing Viewed.
- [ ] The author-supplied images, suggested behavior and actual Azure checks stay distinct.
- [ ] A saved update opens the correct delta after a push, with a safe way back when
      the baseline cannot be used. Only explicit save or clear changes the baseline.
- [ ] Copying a selected discussion produces only the previewed text. No new write,
      agent execution or unsolicited transfer of PR content occurs.
- [ ] All four acceptance scenarios, gates, UI inspection, documentation and final diff
      review are recorded in the index. Separate fake, live and unrun evidence.

## STOP conditions and maintenance

Pause the affected increment if it requires weakening the no-tools policy, widening
network or credential access, running untrusted PR code, or changing comment, vote or
merge semantics. If the current diff cannot preserve thread anchors and full coverage,
keep the whole diff and stop the affected navigation work. Continue independent increments.
Missing live access does not block controlled tests. Report what remains unproven.

For later refinement, try representative UI, API and mixed refactor PRs with reviewers.
Can they find the first behavior to check, identify a deliberately omitted file and
isolate a second push without re-reading the PR? Compare those tasks against the current
summary and tree before adding nested groups, hunk ownership or interactive previews.
Keep this a voluntary evaluation with no telemetry in the CLI.
