# Plan 023: One simple review: what changed, what to tell the author, and which model checks it

> This plan was approved as a proposal with a clickable mock and written down after it was built.
> It says what was decided and why, so the next change starts from the reasons. Evidence is in the
> 023 row of the [index](README.md).

## Status

- **Priority** P1. **Effort** L. **Risk** MED: it changes the prompt, and comments now start in the
  review. How comments and votes are sent does not change.
- **Depends on** 021 and 022, and through them 006 and 012.
- **Built** 2026-12-22 on t3/simple-review.

## Why

The owner used Plans 021 and 022 on a real pull request and found the review confusing:

- The **Map** button was always disabled, although the tool had found links between the files.
- The story showed one scenario only.
- **Read this in code** and **Findings** were two lists of lines, often the same ones, and it was
  not clear why there were two.
- The review did not help to tell the author what to change. **Ask the author** was one general
  question in the Discussion, away from the code.
- There was no way to choose the AI model.

The disabled map was a bug. The layout refused a map when any label did not fit, when the links
formed a cycle, or when one file had no link. Small behaviors met these rules too.

## Decisions

| Decision | Choice | Decided by |
|---|---|---|
| First view of a behavior | A table with 2 to 4 scenarios: before, after, better or worse | Owner, from the mock |
| Story and Map | Kept, closed until asked for. The table stays visible | Owner |
| Findings and lines to read | One list, one entry for each changed line | Owner, from the mock |
| Telling the author | **Comment on the line**, with a suggested text to edit | Owner |
| When a comment is published | At once, when it is sent. Plan 016 (send all together) is not needed for this | Owner |
| Behaviors | All in one list, the ones that need attention first. No picker | Owner, from the mock |
| Evidence (tests, checks, screenshots) | Removed from the review. The Overview already shows checks and screenshots | Owner, from the mock |
| A view with nothing to show | It has no button. Never a disabled one | Builder |
| Model | A menu for Claude Code: default, Opus, Sonnet, Haiku. No menu for Copilot, which refused six models | Owner asked for the menu |

## What changed

- **Prompt and answer.** Each behavior has `cases`, `tryIt` and `unsure`. A finding and a line to read
  have a `comment` for the author. The story lost the three fields that moved to the behavior.
- **Check of the answer.** A scenario whose quote is not a changed line stays and is marked
  **Inferred**. A finding without a changed line is dropped, as before. If that leaves no finding, the
  review says that the tool reported problems that point nowhere.
- **Suggested comment.** It comes from a model that read untrusted text. azdiffs escapes links,
  images, HTML, mentions and work item references in it. The reviewer sees it before it is sent.
- **Commented lines** are read from the discussion, not remembered. A comment that failed or was
  deleted does not count, and a new analysis of the same update finds the old comments.
- **Map.** It leaves out files without a link and says how many, breaks a cycle, drops a label
  that would collide, and scrolls sideways when it is wider than the card.
- **Model.** The page sends an id. The server accepts only the ids in `tools.ts` and passes
  `--model`. The result shows the model that Claude Code reports, not the one that was asked for.

## Rules that stay

- An answer is untrusted: it is rendered as text, and azdiffs computes every position.
- The AI tool gets nothing more than before, and has no tools.
- Nothing is published without a click. **Looks right** and **Not a problem** are notes in memory.
- The page never says that a change is safe.

## Not known

- Whether reviewers find it simpler: only the owner has seen it, as a mock.
- A real comment from the review on live Azure DevOps. It is a write, so ask first.
- Haiku's quality: 2 runs, one of them with no scenario backed by a changed line.
- A window of phone width, which needs a change to the page's shell (see Plan 022).
