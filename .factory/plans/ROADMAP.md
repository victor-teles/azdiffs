# azdiffs roadmap: candidates after Plan 013

Written 2026-11-29 at commit `8a4f00e`. This is not an implementation plan. It lists the
features worth planning next, why, how hard each one is, and the order I recommend. A
candidate becomes a numbered plan only after the owner picks it.

Picked on 2026-11-29: A1 is [Plan 014](014-team-assigned-reviews.md), A3 is
[Plan 015](015-ignore-whitespace.md), A2 is [Plan 016](016-pending-reviews.md).

Picked on 2026-12-01: B1 without reviewers, plus work item links, is
[Plan 020](020-edit-pull-request.md). Syntax themes, which this roadmap did not list, are
[Plan 019](019-syntax-themes.md).

**How sure this is.** The gaps in azdiffs were checked against the code. What Microsoft
shipped was read from its roadmap and blog on 2026-11-29. The demand ranking is my
judgment: the repository has no issues from users yet, and I could not read the vote
counts on the Azure DevOps Developer Community or any Reddit thread. Re-rank after the
soft launch gives real feedback. Every "API" cell names the endpoint from memory of the
REST reference. None was called in this session, so each plan must verify its own.

## 1. What changed around azdiffs

**Microsoft now reviews code with AI inside Azure Repos.** Copilot Code Review for Azure
Repos became generally available in November 2026. A branch policy can run it on every
new pull request. It leaves inline comments and suggested changes. "Allow Copilot to
approve pull requests" and file exclusions are planned for 2027 Q1. Agent Merge (preview)
answers review comments and merges.

What follows from that:

- Do not build an AI that posts review comments. Microsoft ships it, bills it, and ties it
  to branch policy.
- Pull requests will carry more threads and more suggestions, written by a bot. The tool
  that makes them fast to triage wins: filter by author, apply many suggestions in one
  commit, resolve in bulk. azdiffs applies one suggestion at a time today.
- More code is written by agents, so the author needs a fast path from "review comment"
  to "prompt for my agent".

**Microsoft also closed small gaps in 2026:** unresolved comment counts on the pull
request list (May), less email noise and nested pull request templates (January).
Planned: commenter filtering (2026 Q4), back to draft, filter by tags. "PR search" is
listed as Future.

**Azure DevOps still has no pending review.** Each comment is posted the moment it is
written. GitHub users miss this most, and other tools that add Azure DevOps support note
the same gap.

**What the tools azdiffs follows do that azdiffs does not:**

| Tool | Feature azdiffs lacks |
| --- | --- |
| pulls.review | Groups files by intent with a summary per group; chat about the pull request; reviews local branch ranges and uncommitted changes (`--worktree`); a CI job posts one analysis as a pull request comment that every reader reuses |
| Linear Diffs | Review guide (core changes first, low-signal changes grouped apart); file categories from `.gitattributes`; hide tests, generated, reviewed; risk score; agent attribution on comments; snooze a review; stacked pull requests |
| Million Review | Go to definition with Cmd+click (the author's favourite feature); its full feature list could not be read |
| pulldash | Fuzzy file finder; diff parsing and highlighting in a worker pool |

## 2. Gaps confirmed in the code

Checked by search on 2026-11-29. Absent today:

- Team-assigned reviews: the queue asks for `searchCriteria.reviewerId` = the user's own
  id only (`packages/azure-devops/src/pull-requests.ts`).
- Ignore whitespace in the Files view (view options: changes, layout, long lines, comments).
- Publish a draft, edit title or description, manage reviewers, labels.
- Re-queue a failed check. Cherry-pick or revert after completion.
- Mention autocomplete, comment likes, image paste, image diffs.
- Pending comments: `pr-review/drafts.ts` keeps unsent text only.
- Any cache across sessions, any notification, any update notice, CI on pull requests.

Shipped but never proven live (from the plans index): Azure CLI sign-in on an Entra
organization (002, 003), completion (008), apply suggestion (009), the resolve write path
L2–L7 (013), and the Codex adapter (012).

## 3. Candidates

Effort: S, M, L as in the plans index. Risk is about user data and writes, not schedule.

### A. The reviewer's loop

| Id | Feature | Why | API / approach | Effort | Risk |
| --- | --- | --- | --- | --- | --- |
| A1 | **Team-assigned reviews** in the picker and the inbox | Many organizations add reviewers by policy as a team. Those users see an empty queue, so azdiffs looks broken on first run | My teams (`_apis/teams?$mine=true`, preview), then one list per team id; merge and mark "via {team}" | M | Low |
| A2 | **Review in one go**: write comments as pending, then publish them all with a vote | Azure DevOps has no pending review. This is the headline no Microsoft feature covers | Client only: pending comments in browser storage; publish posts threads one by one, then the vote; stop and keep the rest on the first failure | M | Medium: partial publish must be clear |
| A3 | **Ignore whitespace** | Basic option of every diff tool; its absence is the first thing a new user reports | Diff option; comment line mapping must stay exact when whitespace-only hunks are hidden | M (planning found the diff library's own option only trims line ends) | Low |
| A4 | **Since my last review**: open on the changes since the update I last voted on or viewed; badge "new changes" in the inbox | Second review of a pull request is the most common review; "Since update N" exists but must be picked by hand | Vote thread carries the iteration (to verify); fallback: last seen update in browser storage | S–M | Low |
| A5 | **Apply several suggestions in one commit**, filter threads by author, resolve many | Copilot Code Review produces many suggestions per pull request | Extends Plan 009: one push with several file edits, same head guard | M | High: writes to the source branch |
| A6 | **Comment completeness**: mention autocomplete, likes, image paste, copy link to line | Parity with the Azure DevOps comment box | Identity Picker (`_apis/IdentityPicker/Identities`, PAT support to verify), comment likes, pull request attachments | M | Low |
| A7 | **Image and rendered diffs** (images side by side, Markdown preview) | Deferred since Plan 005 | File content pipeline already fetches both versions | S–M | Low |

### B. The author's side

| Id | Feature | Why | API / approach | Effort | Risk |
| --- | --- | --- | --- | --- | --- |
| B1 | **Edit the pull request**: title, description, publish draft, add or remove reviewers (required or optional), labels | The Merge section says "publish it in Azure DevOps first". Authors leave azdiffs for every small edit | `PATCH pullrequests/{id}`, `PUT/DELETE reviewers/{id}`, labels; reviewer search shares A6's identity picker | M | Low |
| B2 | **Copy comments as a prompt**: one thread, or all unresolved threads, with file, lines, code and comment | Authors now fix review comments with an agent. No network, no new permission, no AI call by azdiffs | Client only: build text from threads and loaded file content; copy to clipboard | S | Low |
| B3 | **Checks**: show why a check failed, re-queue it | Authors wait on checks more than on people | Policy evaluation requeue (`PATCH policy/evaluations/{id}`), build link | S–M | Low |
| B4 | **Create a pull request**: `azdiffs create` and a page, from the current branch, with the repository's template, reviewers, work items, draft | Makes azdiffs the whole flow, not only the review half | `POST pullrequests`; template files read from the repository | M–L | Medium |
| B5 | **After merging**: cherry-pick to another branch, revert | Common on release branches | Cherry-pick and revert operations (asynchronous) | M | Medium |

### C. Large pull requests

| Id | Feature | Why | API / approach | Effort | Risk |
| --- | --- | --- | --- | --- | --- |
| C1 | **File groups by kind**: code, tests, docs, dependencies, generated, localization, assets; hide tests, generated, viewed | Deferred since the first plan; no AI and no data leaves the browser | Rules on paths (extends `generated-files.ts`), optional `.gitattributes` categories as Linear does | M | Low |
| C2 | **Review guide**: groups by intent, a summary per group, a suggested order | What pulls.review and Linear lead with. Extends Plan 012's summary | Same no-tools AI command line adapters, structured output; still opt-in per pull request | L | High: untrusted content to an AI tool, as in 012 |
| C3 | **Go to definition and find usages inside the pull request** | Million Review's most praised feature | Text and syntax search over file contents already loaded; whole-repository search needs the Code Search service on another origin (to verify) | M | Low |
| C4 | **Stacked pull requests**: show "based on !123" when the target is another pull request's source branch; move along the chain | Azure DevOps shows nothing for stacks | One list by `sourceRefName`; read-only | S | Low |
| C5 | **Ask about this pull request** (chat) | pulls.review has it | Session with the AI tool; larger attack surface than a one-shot summary | L | High |

### D. Reach

| Id | Feature | Why | API / approach | Effort | Risk |
| --- | --- | --- | --- | --- | --- |
| D1 | **azdiffs always running**: `azdiffs service install` (launchd, systemd user unit, Task Scheduler), plus an update notice | The browser extension only works while the terminal is open. Each closed terminal sends the user back to Azure DevOps | Same server and launch key; needs a decision on token lifetime with a long-lived process | M | Medium: a loopback credential server that never stops |
| D2 | **Azure DevOps Marketplace extension**: "Open in azdiffs" in the pull request menu | The launch plan's largest distribution idea; an admin adds it for a whole organization | `ms.vss-code-web.pull-request-action-menu`; a link to `127.0.0.1:4747`. Needs a publisher account | M | Low |
| D3 | **Azure DevOps Server (on-premises)** | Expected to be the most common request at launch | Custom host and collection in URLs; PAT only. Cross-origin calls from a browser are documented for the cloud service only. If Server refuses them, the local server must proxy, which reverses the "server never sees repository content" decision | L | High: unknown until a spike on a real server |
| D4 | **Inbox**: filters (repository, author, draft, label), unresolved comment counts, search completed pull requests, a notification for a new review request | Daily-use depth; Microsoft lists search as Future | List criteria that exist today; notifications need D1 or an open tab | M | Low |
| D5 | **CLI for scripts and agents**: `azdiffs list --json`, `azdiffs checkout <id>`, `azdiffs comments <id>` as text | Agents and scripts need text, not a page; pulls.review lacks it | Reuses the queue loader and the client package | S–M | Low |
| D6 | **Review local changes**: `azdiffs diff main...feature`, `--worktree`, in the same page; comments leave as a prompt (B2) | Review an agent's work before it becomes a pull request; pulls.review does this for GitHub | The local server reads the Git repository. This changes the security statement and widens the product past Azure DevOps | L | Medium |

### E. Foundations

| Id | Item | Why | Effort |
| --- | --- | --- | --- |
| E1 | Run the live checks that are NOT RUN (see section 2) | Four write paths ship on mocks alone; a public launch will exercise them on real branches | S each, needs the owner |
| E2 | CI on pull requests: lint, typecheck, unit, e2e | Needed before outside contributors arrive | S |
| E3 | Content cache across sessions (IndexedDB), prefetch from the inbox | Second open of a pull request becomes instant; speed is the product | M |
| E4 | PAT in the system keychain; expiry reminder | Deferred since Plan 003; Microsoft retires global PATs between 2026-12-01 and 2027-01-27, so users will rotate tokens | M |

## 4. Recommended order

The public launch is planned for 2027-01-12 (launch plan). The order below serves it.

**Before the launch: remove what makes a first run fail.**

1. E1 live checks, E2 CI.
2. A1 team-assigned reviews. An empty queue on the first `npx azdiffs` loses the user.
3. A3 ignore whitespace.
4. D3 spike only (one day on a real Azure DevOps Server): decide what to answer when
   people ask, before they ask.

**Launch weeks: one visible feature each week** (the launch plan asks for this rhythm).

5. A2 review in one go. This is the feature to lead with: "pending reviews for Azure
   DevOps".
6. B2 copy comments as a prompt. Small, and fits the moment.
7. B1 edit the pull request (with the identity picker that A6 reuses).
8. A5 several suggestions in one commit, with thread filters. Positions azdiffs as the
   place to triage Copilot's review.
9. B3 checks.

**After that, by evidence from users:**

10. C1 file groups, then C2 review guide.
11. A4 since my last review; C4 stacks; A6 and A7.
12. D1 always running, then D2 Marketplace extension (D2 is worth more once D1 exists).
13. B4 create a pull request; D4 inbox; D5 CLI output; E3 cache; E4 keychain.
14. D3 full support and D6 local changes: only after the decisions below.

## 5. Decisions for the owner

| # | Decision | My recommendation |
| --- | --- | --- |
| 1 | Is Azure DevOps Server on the roadmap? May the local server proxy requests if the browser cannot call the server directly? | Run the spike first. If a proxy is required, offer it for Server only and say so in the security page |
| 2 | Should azdiffs review local changes (D6)? | Not yet. It is a second product. Revisit when B2 shows how people use azdiffs with agents |
| 3 | More AI (C2 guide, C5 chat), now that Copilot reviews natively? | C2 yes, after C1: a guide helps a human read, which Copilot's review does not do. C5 no |
| 4 | A Marketplace publisher account for D2 | Create it early; verification takes time |
| 5 | A long-lived local server (D1) | Yes, with the Azure CLI method only at first, since it stores nothing |

## 6. Not on the roadmap

- An AI reviewer that posts comments or votes: Microsoft ships it (see section 1).
- An MCP server for Azure DevOps: Microsoft has a local one and a hosted one.
- A hosted azdiffs, telemetry, bypassing branch policies: rejected in the plans index and
  still rejected.

## Sources

- Azure DevOps roadmap: <https://learn.microsoft.com/en-us/azure/devops/release-notes/features-timeline>
- What's new with Azure Repos (2026-01-16): <https://devblogs.microsoft.com/devops/whats-new-with-azure-repos/>
- Azure DevOps and GitHub, agentic journey (2026-11-17): <https://devblogs.microsoft.com/devops/?p=73654>
- Sprint 273 Repos update: <https://learn.microsoft.com/en-us/azure/devops/release-notes/2026/repos/sprint-273-update>
- Extension targets (pull request menu and tabs): <https://learn.microsoft.com/en-us/azure/devops/extend/reference/targets/overview>
- REST API and cross-origin support: <https://learn.microsoft.com/en-us/azure/devops/integrate/how-to/call-rest-api>
- pulls.review: <https://github.com/antfu/pulls.review>, <https://dev.classmethod.jp/en/articles/reona-pulls-review-try/>
- Linear Diffs: <https://linear.app/enablement/guides/diffs>
- Million Review: <https://x.com/aidenybai/status/2124550726882136542>
- pulldash: <https://github.com/coder/pulldash>
- "Azure has no pending review": <https://github.com/pingdotgg/t3code/pull/28085>
