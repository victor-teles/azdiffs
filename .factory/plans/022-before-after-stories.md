# Plan 022: Understand each changed behavior as a before/after story, and read only the code that needs it

> **Executor instructions** — Build the three increments in order. Each ships on its own and has
> its own acceptance check. Preserve unrelated work. Record finished increments and evidence in
> the 022 row of the [index](README.md), saying which checks ran against mocks and which ran
> live. Mark DONE only when all three pass.
>
> **Drift check** — Run `git status --short` and
> `git diff --stat ee748cf -- apps/web/src/features/pr-summary apps/web/src/features/pr-files apps/web/src/features/pr-overview apps/web/src/i18n apps/web/e2e apps/cli/src/ai docs .factory/plans/README.md`.
> If the guide reader, its session store or the prompt changed, recheck "Current state" first.

## Status

- **Priority** P1. **Effort** L (increment 1: L, 2: S, 3: M).
- **Risk** HIGH for increment 1: it changes a prompt that takes untrusted text, makes the AI run
  longer, and shows claims to people who may not read the code. LOW for 2, MED for 3.
- **Depends on** 021 (committed at `ee748cf`), and through it 005, 007, 012 and 017.
- **Category** direction. **Planned at** `ee748cf`, 2026-12-21.
- **Superseded in part** by [023](023-simpler-review.md): the story is now a secondary view, and
  **Read this in code**, the evidence and the answers are gone.
- **Mock** [`022-before-after.html`](../design/mocks/022-before-after.html): a real answer, shortened, for the
  public pull request victor-teles/azdiffs#5, in azdiffs' look. Open it in a browser. It shows all
  three increments together.
- **Built** 2026-12-21, all three increments, on t3/assert-review-concepts; evidence in the
  [index](README.md). What differs from the text below:
  - A beat may go from an actor to itself (one actor does something alone). It has a label and no arrow.
    Real answers used this often: dropping those stories lost 3 of 4 in one run.
  - The page's length limits are a little over the prompt's, because a tool miscounts by a character
    or two. One story was lost to a single character.
  - `shared` also needs the same explanation and outcome, not only the same actors and message.
  - **Ask the author** with another unsent comment stays where it is and offers **Open it**.
  - Evidence and answers also show for a behavior without a story. Screenshots are offered only while
    the Description section is open, which has already loaded them.
  - The question asked is a comment draft, so it reaches `sessionStorage` like any other draft.
  - A comment box that opens with text now has its caret at the end. This applies to every comment and
    description editor, not only to **Ask the author**.
  - **390px is not met for the window.** The inbox beside the Overview has a fixed width and leaves the
    card 66px there, as it did before this plan. The story was checked in a card of about 326px,
    in a 650px window. A phone layout needs a change to the page's shell.

## Why this matters

Plan 021 shows which files a behavior goes through and what may be wrong. Its steps are still
files, so a reviewer who wants to know *what is different now* has to open code. This plan answers
that question first: the same concrete example told twice, before the change and after it. It then
names the few lines that a person should still read, with the reason.

After this plan, a reviewer can go through a pull request like this:

1. Read what happened before and what happens now, for each behavior.
2. Try it, or see which tests and screenshots go with it.
3. Answer: it looks right, I tried it, or ask the author.
4. Open code only for the lines under **Read this in code**, or wherever they want.

The aim is less *required* code reading. The page must never say that unread code is safe.

### Where the idea comes from

The owner's `explicacao-visual` and `explicacao-visual-motion` skills explain a change as one
example that travels through a few actors, one step at a time. Take that way of telling, not
their code: they need Python, Chrome, ffmpeg and Node 22, and their input accepts raw SVG markup,
which azdiffs cannot accept from an answer about untrusted text. A 59-second video made with them
for PR #7 was also slower to take in than a page the reviewer steps through.

## Decisions

The owner asked for azdiffs' own look. The rest are planning decisions, open to change.

| Decision | Choice | Reason |
|---|---|---|
| Look | azdiffs' tokens, type and controls. No notebook style | Owner, 2026-12-21 |
| AI runs | Stories come in the same **Analyze changes** answer. One click, one send | No new disclosure, cache or wait per behavior. Measured below |
| Waiting | The guide's limit goes from 3 to 5 minutes. The summary keeps 3 | Measured runs took up to 157 s |
| Number of stories | One per behavior, for the first 6 behaviors | One story per pull request left out other changes: two runs on PR #6 chose different ones |
| First view | **Story** when the behavior has one, else the map as today | The story answers the first question; the map shows where |
| Playback | The reviewer steps through it. No autoplay | Reading speed differs, and nothing is hidden behind motion |
| Bad story | Dropped alone. The behavior keeps its map and findings | Same rule as a bad finding today |
| Answers | In memory only. Never a vote, a comment or a Viewed mark | Same rule as finding marks today |

## What was measured

Real Claude Code runs (Opus 5.6, schema enforced) on this repository's public pull requests,
2026-12-21, with the prompt text in this plan:

| Patch | Time | Time without stories |
|---|---|---|
| 59–61 KB (PRs #5 and #6, two runs each) | 76, 92, 104 and 147 s | 56–113 s across the Plan 021 runs |
| 219 KB (PR #6) | 157 s | |

- All 5 answers were usable, 16–31 KB (the cap is 64 KiB). 26 of 27 behaviors had a story.
- 141 beats: 52 cited a changed line correctly, 1 cited a wrong line, 88 cited none. No text was
  too long and no actor id was wrong.
- 15 "must read" lines, all found in the diff. About 3 pointed to a comment or help text, so the
  prompt below asks for code only. That sentence is **not tested yet**.

**Not known:** whether the stories are right or useful to reviewers, how a full 300 KB patch
behaves, and any result with Copilot or a live Azure DevOps pull request. Six in ten beats are
inferred, so the page has to make that visible (see "Say what is inferred").

## Current state

Paths are relative to `apps/web/src/features/` unless they start with `apps/`.

- `apps/cli/src/ai/prompt.ts`: `GUIDE_FORMAT` shows each object one level at a time on purpose,
  because one nested template gave broken JSON in 5 of 7 answers. `GUIDE_SCHEMA` repeats the shape
  without length limits. `BLOCK_TAG` keeps pull request text inside `<pull_request>`.
- `apps/cli/src/ai/run-tool.ts:153`: one `SUMMARY_TIMEOUT_MS = 180_000` for both modes, used at
  line 185. `MAX_ANSWER_BYTES` is 64 KiB. `summary-endpoint.ts:173` calls `summarize(tool, prompt,
  signal, schema)` and passes the schema only for `mode: 'guide'`.
- `i18n/messages/summary.tsx:37,82,125` says "3 minutes" in three languages, and
  `pr-summary/summary-text.test.ts:47` checks it.
- `pr-summary/guide.ts`: `buildGuide` reads groups, steps, links and findings one by one with
  Valibot and counts what it drops. `prose(max)` collapses spaces and refuses control and
  bidirectional characters. `citedLine()` returns the diff's own line, or null when the quote is
  not exactly that line. `MAX_GUIDE_BYTES` must match the server's cap.
- `pr-summary/guide-store.ts`: `GuideSession` holds `view: 'map' | 'list'` and the marks, in memory
  and per record. `GuideTarget` is a finding id, a file or `start`.
- `pr-summary/review-map-view.tsx`: `BehaviorView` owns the Map/List buttons and `useWidth`.
  `review-map-card.tsx` draws the card, the behavior picker and `<Findings />`.
- `pr-files/guide-jump.ts` `checkCitedLine` and `pr-files/use-guide-review.ts` go to a cited line.
  Both take a `GuideFinding` but need only path, side, line and quote.
- `pr-overview/components/overview-view.tsx`: `useChecks(scope)`, `CompareScreenshots`, and
  `PullRequestComposer`, which opens when `review.drafts.read(PULL_REQUEST_COMPOSER_KEY)` has text
  or the store's `focus` is that key.

## Rules for all increments

- Keep the CLI-embedded React app, the browser-direct Azure client, the CSP and Node 20. No new
  runtime dependency, endpoint, Azure permission or hosted service.
- Never run code from the pull request, check it out or open a preview of it.
- Send nothing more to the AI tool: no comments, work items, images, checks or extra files.
- An answer is untrusted. Render it as text. Take no markup, links, CSS, colors, icons,
  coordinates or commands from it. azdiffs computes every position.
- Keep stories, quotes and answers out of URLs and browser storage.
- Say what is known and no more: a cited line exists; it does not prove the story.
- All text in English, pt-BR and Spanish. The model writes in the page's language.

## 1. Tell the story and list the code to read

**L.** The first usable release. A plain answer without stories (Copilot, or a model that leaves
them out) must still give today's map.

### 1a. Ask for it

In `prompt.ts`, add `story` and `mustRead` to GROUP and add STORY, ACTOR, BEAT, MUST_READ and
EVIDENCE to `GUIDE_FORMAT`, each as its own object, one level at a time. Add them to
`GUIDE_SCHEMA`: `story` and a beat's `evidence` optional, `mustRead` required. This text was tested, except the parts
marked **new**:

```text
"story" explains the behavior to a teammate who will NOT read code: the same concrete example
told twice, before this change and after it. Leave "story" out when nothing a user, caller or
operator can observe changes. [new] Write a story for the first 6 groups at most.
{"example":"<a named person, file or number that travels through both, at most 160 characters>",
 "actors":[{"id":"<a-z0-9_->","name":"<at most 16 characters>","role":"<at most 28 characters>"}, ...],
 "before":[BEAT, ...],"after":[BEAT, ...],
 "takeaway":"<the practical consequence, at most 110 characters>",
 "tryIt":"<how to see it in the product in under a minute, at most 280 characters>",
 "unsure":["<what this diff cannot tell about the story, at most 160 characters>", ...]}
2 to 4 actors the teammate can picture (a person, a screen, a service), never a file or function.
2 to 4 beats each. The two tellings share their opening and differ where the change acts.

Each BEAT is one thing passing from one actor to another:
{"from":"<actor id>","to":"<actor id>","message":"<at most 18 characters>",
 "explain":"<plain words, at most 90 characters>","outcome":"none|good|bad","evidence":EVIDENCE}
Leave a beat's "evidence" out when no changed line shows it. Do not pretend.

"mustRead" lists changed lines a person should read in code even if the story looks right,
because a mistake there is costly or invisible in the product: "access" (who may do or see
something), "secrets", "deletion" (data loss), "migration", "concurrency", "external" (what leaves
the system). At most 3 in a group; an empty list is a good answer. [new] Cite code, never a
comment, documentation or a message shown to the user.
{"topic":"access|secrets|deletion|migration|concurrency|external","why":"<at most 160 characters>",
 "evidence":EVIDENCE}

EVIDENCE is {"step":"<step id of this group>","side":"additions|deletions","line":42,
"quote":"<the changed line>"}, under the same rules as a finding's evidence.
```

Extend the language instruction to the new prose fields. Ids, topics and outcomes stay in English.

Give `Summarizer` a time limit per call: add `GUIDE_TIMEOUT_MS = 300_000`, use it for `guide`, and
keep `SUMMARY_TIMEOUT_MS` for the summary. The timeout message takes the number of minutes.
While a guide runs, say that a large pull request can take a few minutes.

### 1b. Check it

Put the reader in a new pure file, `pr-summary/story.ts`, called from `readGroup`. Export
`citedLine` or move it to `changed-lines.ts`. Extend the types:

```ts
interface CitedLine { stepId: string; path: string; side: DiffSide; line: number; quote: string }
interface StoryBeat { from: string; to: string; message: string; explain: string
  outcome: 'none' | 'good' | 'bad'; cited: CitedLine | null }
interface Story { example: string; actors: Actor[]; before: StoryBeat[]; after: StoryBeat[]
  shared: number; takeaway: string; tryIt: string; unsure: string[] }
```

- Drop the whole story, and count one dropped item, when a required text is missing or too long,
  actor ids are repeated, there are not 2–4 actors or 2–4 beats on a side, a beat names an unknown
  actor, or a beat goes from an actor to itself. A story with a hole in it is misleading, so do
  not repair it.
- Drop only the citation when a beat's evidence is not that exact line of one of the group's
  steps. The beat then counts as inferred.
- Drop single bad entries of `unsure` and `mustRead`. Keep the first 3 of each.
- `shared` is the number of opening beats with the same from, to and message on both sides. It may
  be 0.
- Drop stories after the sixth usable one. They count as dropped.
- A guide without any story or `mustRead` stays valid.

### 1c. Draw the story

New `pr-summary/story-view.tsx`, shown by `BehaviorView`. Follow the mock.

- The view buttons become **Story | Map | List**. `GuideSession.view` starts as `story`. A behavior
  without one shows the map and has no Story button; the reviewer's choice returns with the next
  behavior that has one. Selecting a finding or a step still leads to the map or list: remember
  which of the two was last used.
- **Before** and **After** sit side by side, and stack below 640px of container width, or below
  760px with 4 actors. Each has the actors as columns and one row per beat: an arrow, the message
  on it, and the explanation in full below. Everything is readable without stepping.
- Rows are HTML in an ordered list. The arrows are decoration (`aria-hidden`). For a screen reader
  a row reads "Ana to Conflicts tab: Opens lockfile. Ana opens the conflicted package-lock.json."
- Outcomes have a sign and a word for screen readers ("better", "problem"), not only a color.
- **Previous** and **Next**, and the left and right arrow keys inside the story, move through the
  steps: the shared opening once, highlighted on both sides, then the rest of Before, then After.
  Say "Step 3 of 5" politely to screen readers. Clicking a row selects it.
- On selection the message moves from sender to receiver in 240ms with `transform`. With
  `prefers-reduced-motion` only the highlight changes. Nothing moves on first render.
- Below: **What it means**, **Try it** and **Not in this diff** (when there is an `unsure` entry).

### 1d. Say what is inferred

- A beat with a citation shows **View change** and `file.tsx:180`. One without shows "Inferred, no
  changed line shows it". Shared opening beats show "Same before and after" instead.
- When no beat of a story has a citation, say above the panels: "No changed line shows this story
  directly. Try it before you rely on it."
- Keep the card's **Inferred from the diff** label. Never use "verified", "proven" or "safe" for a
  story, in any language.

### 1e. List the code to read

A pull-request-wide **Read this in code** section between the behavior and **Findings**, built by a
new pure file, `pr-summary/must-read.ts`. The model can only add to it. The local rules always
apply, whatever the answer says:

| Source | Shown as |
|---|---|
| The model's `mustRead`, checked against the diff | Its topic, reason and line |
| Open findings with high impact | The finding's title and line |
| Files that were not sent, except generated ones: too large, over the limit, binary, unavailable | "Not analyzed" with the reason |
| Files in no behavior, except generated ones | One row: "3 files are in no behavior", which opens the guided review there |
| Paths that often matter: pipelines (`.github/workflows/`, `azure-pipelines*.yml`), `migrations/` and `*.sql`, dependency manifests (not lockfiles), Dockerfiles and `*.tf`, and names with the words `auth`, `permission`, `secret`, `token` or `credential` | "Sensitive file" with the kind |

- One row per line or file. When sources overlap, keep the most specific one: finding, then model,
  then path. Match whole words in a file name, so `author.ts` and `tokenizer.ts` stay out.
- Order: high-impact findings, model topics (access, secrets, deletion, migration, concurrency,
  external), not analyzed, sensitive files, files in no behavior. Show 8, then **Show all**.
- Above the list: "A mistake here is costly or hard to notice in the product. The rest of the
  change is not proven safe." When it is empty: "Nothing was singled out. That does not mean the
  change is safe."
- Generated files stay visible under **Other changes**, as today.
- **View change** uses the existing jump. Change `checkCitedLine`, `JumpNotice` and
  `useGuideReview` to take a cited line, and let `GuideTarget` carry one: `{ kind: 'line', line }`.
  Keep one code path for findings, beats and this list. Going back returns to the same behavior,
  view and step.

**Acceptance** — With a guide of three behaviors, one with a story, one with a story whose beat
names an unknown actor and one without: the first shows Story, the others show their maps, and the
card says one item was dropped. A wrong quote turns a beat into an inferred one. **View change** on
a beat opens that exact line and Back returns to the same step. A 41 KB source file the answer never
mentions is in **Read this in code**. A new push removes all of it and starts no run. The story can
be followed with only the keyboard, at 390px, and with reduced motion.

## 2. Put the evidence next to the story

**S · Browser only, no AI change.** Add an **Evidence** row below the story, from data the Overview
already has:

- **Tests changed**: steps of this behavior that a `tests` link starts from, or whose path looks
  like a test. Each opens its file. Without any: "No test changed for this behavior". Never say
  that a test ran or passed.
- **Checks for the whole pull request**: counts from `useChecks`, failed first, with a link to the
  checks. Always include the words "whole pull request". Read them through one shared query, with
  no second poll.
- **Compare screenshots**: only when the Overview offers it. Open the same dialog. The author's
  images are not matched to a behavior, so do not choose a pair.

**Acceptance** — A behavior with a test link, 2 passed checks and 1 failed one shows all of them
with those labels, a behavior without tests says so, and the page makes no request that the
Overview did not make before.

## 3. Answer each behavior

**M · Browser only.** Below the evidence: **Looks right**, **I tried it** and **Ask the author**.

- The first two are toggles, one at a time, in `GuideSession` beside the finding marks. A new
  analysis, update or account starts without answers. The behavior picker shows each answer, and
  the card shows "2 of 5 behaviors answered".
- **Ask the author** opens **Discussion** with the composer focused. When the composer is empty,
  it starts with the behavior's title and question as quoted text, and an empty line to write in.
  When there is already a draft, keep it unchanged, append nothing, and say so. The reviewer edits
  and sends. The behavior counts as answered ("Asked") only after the comment was published.
- Escape Markdown and `@` mentions in the model's text before it goes into the draft.
- All answered says "You answered every behavior", with the number of lines still under
  **Read this in code** that were not opened. It does not suggest approving, and it never votes,
  resolves a thread, sets Viewed or saves a review point.

**Acceptance** — Answering, changing and removing an answer makes no request to Azure DevOps. Ask
with an existing draft leaves that draft as it was. A failed send keeps the text and does not count
as asked. After a reload no answer remains.

## Scope

**In:** `apps/cli/src/ai/{prompt,run-tool,summary-endpoint}.ts` and tests;
`pr-summary/` (`guide.ts`, `guide-store.ts`, `changed-lines.ts`, new `story.ts`, `story-view.tsx`,
`must-read.ts`, the two map components); `pr-files/{guide-jump,use-guide-review}.ts` and the one
place in `files-view.tsx` that calls them; `overview-view.tsx`; messages in three languages;
e2e fixtures and spec; `docs/reviewing.md`, `docs/sign-in-and-security.md` (longer limit),
`README.md` (one line), `DESIGN.md` (the story, and its 240ms motion).

**Out:** image or video export, narration and the notebook style; a story on demand or a second AI
call; chat with the model; running or previewing the change; matching screenshots or checks to a
behavior; saved or shared answers; hiding files or changing the diff; blocking a merge; a story in
the CLI or the browser extension.

## Checks

| Purpose | Command (from the root) |
|---|---|
| CLI unit tests | `cd apps/cli && bun test src/ai` |
| Page unit tests | `cd apps/web && bun test src/features/pr-summary src/features/pr-files` |
| One browser spec | `bunx turbo run e2e -- behavior-review` |
| Everything, once at the end | `bun run typecheck`, `bun run lint`, `bun run test`, `bun run e2e` |

- **Unit, `story.ts`:** each rule in 1b, one test per reason to drop; text with bidirectional
  characters or markup; `shared` of 0, 1 and all; the seventh story.
- **Unit, `must-read.ts`:** each source, overlaps, order, `author.ts`, `tokenizer.ts`, an empty
  answer that cannot remove a local rule.
- **Unit, CLI:** the schema and the format name the same fields; the guide gets 300 s and the
  summary 180 s; pull request text still cannot close its block.
- **Browser, new `story.spec.ts`:** the three acceptance checks, keyboard only, 390px, reduced
  motion, light and dark, pt-BR and Spanish at the longest allowed texts with 4 actors.
- **Existing specs:** `behavior-review.spec.ts` must pass with its old fixture, which has no
  stories. That is the proof for tools without them.
- **Real tool, before increment 1 is done.** The e2e suite uses a fake `claude`, so it cannot show
  this. Run the final prompt at least 6 times on public or made-up diffs: 2 small, 2 of about
  60 KB, 2 at the 300 KB limit, with at least one in pt-BR. Record time, size, usable answers,
  dropped stories, and cited and inferred beats. Then read every story of two runs against the
  code and count the wrong beats. Repeat 2 runs with Copilot if it is installed; otherwise write
  "not run".
- **Live Azure DevOps:** read-only, by the owner. Nothing here needs a live write check. A real
  **Ask the author** comment is a write, so ask first.

## Stop and ask

- A run at the 300 KB limit takes more than 240 s, or more than 1 in 6 answers is unusable. Then
  propose stories on demand, one behavior at a time. One story alone took 12–26 s, but each one is
  another send, so the disclosure and the run lock need a new decision.
- An answer comes near the 64 KiB cap. Do not raise the cap silently.
- In the reading check, more than 1 in 10 beats is wrong. Do not ship Story as the first view.
- The work would need tools for the model, more pull request data in the prompt, wider network or
  credential access, or a change to how comments, votes or merges work.
- The map, findings or summary get worse on the same diffs because the answer is longer.

## Done when

- [ ] The three acceptance checks pass, and the full suite was run once at the end. Failures that
      also happen without the change are named with their evidence.
- [ ] The real-tool results are in the index row, including the count of wrong beats.
- [ ] A guide without stories looks and works as it did at `ee748cf`.
- [ ] Docs explain Story, inferred beats, **Read this in code** and the answers, and say that none
      of them proves a change is safe.
- [ ] `git status` shows only files from the scope.

## Later

Export one story as an image or a short video, in azdiffs' look or the notebook style, once
reviewers find stories useful. The checked `Story` object is the input for it, so no new AI run
would be needed. It has to work without adding Python, ffmpeg or a second browser to azdiffs.
