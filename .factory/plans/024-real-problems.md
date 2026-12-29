# Plan 024: Real problems, each told as one example

> Written down after it was built. It says what was decided and why, so the next change starts from
> the reasons. Evidence is in the 024 row of the [index](README.md).

## Status

- **Priority** P1. **Effort** M. **Risk** MED: it changes the prompt, what is sent to the AI
  provider and the order of the review. How comments and votes are sent does not change.
- **Depends on** 023.
- **Built** 2026-12-29 on t3/pragmatic-ai-bug-reviews.

## Why

The owner used the review of Plan 023 at work: the points were hard to understand and mostly not
real problems. The screenshot had two. One said that a conversion "can fail if the summary arrives
without the field". The other was a "worth reading" line about two requests at the same time.
Three causes:

- **The tool could not check itself.** It got three lines around each change, so it could not see
  the types, guards and callers that settle such a doubt.
- **The prompt asked for doubts.** It wanted "may" when not sure, lines that are "worth reading" and
  a list of what the diff does not show. A finding was an abstract trigger and consequence.
- **The problems came last**, below a table and three buttons.

## Decisions

| Decision | Choice |
|---|---|
| What a finding is | One example with real values: start, 2 to 4 steps with what the code holds, the right result, the wrong one, and the fix. No example, no finding |
| What the tool sees | The whole changed file when it fits (40 KB each, 300 KB in all), else 40 lines around each change, else 3. The room that is left is used after every file has its place |
| Doubts | A finding that needs something the code does not show says it in `assumes` and is listed apart. A protection that might exist elsewhere is not an assumption: a double refund stays a problem |
| How many | At most 5, one for each line. Impact is high or medium. Categories are bug, security and performance |
| Fix | As code when it fits in place of the line. The comment then has a `suggestion` block |
| Order on the page | Problems, open questions, what changed. Behaviors are closed unless there is nothing to decide |
| Removed | "Worth reading", "The diff does not show", "How to check" and **Looks right**, which changed nothing outside the page |

## Rules that stay

- An answer is untrusted: it is rendered as text, and a finding needs an exact changed line.
- Nothing is published without a click, and the page never says that a change is safe.
- A finding with a hole in its example, or an assumption that cannot be read, is dropped.

## Not known

- Results on the owner's work repositories: the measurements use fictional changes and this
  repository's own.
- Files that did not change are still not sent. A type or a caller in one of them can only become
  an open question. Sending the files that the changed ones import is the next step if questions
  turn out to be common.
