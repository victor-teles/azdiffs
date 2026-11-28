# azdiffs launch and distribution plan

Written 2026-11-28. State on that day: `azdiffs@1.0.1` is on npm, the GitHub repository
is public with 0 stars, no description, no topics and no detected license, and the
browser extension is not in any store.

Numbers marked "guess" are my estimates, not data. Replace them after the first two weeks.

## 1. Positioning

**One line:** Fast pull request review for Azure DevOps. `npx azdiffs`.

**Who it is for:** developers on teams that use Azure Repos, mostly in companies on the
Microsoft stack (.NET, Azure), consultancies, and enterprises. They review pull requests
every day and cannot choose their code host.

**Why they can adopt it today:** one developer can start alone. Nothing is installed in
the organization and no admin approves anything. This is the main advantage over
anything sold to the company, so say it in every post.

**The three messages, in this order:**

1. **One command, nothing to install in your organization.** `npx azdiffs` shows your
   review queue and opens the pull request.
2. **It runs on your computer.** No hosted service; the browser talks to Azure DevOps
   directly. Security is the first objection of this audience, so answer it before it
   is asked.
3. **It does things the daily flow lacks:** keyboard-driven review, and conflict
   resolution on the pull request without changing the source branch.

**Where this audience is.** Azure DevOps users are less present on Hacker News and X
than GitHub users. They are on LinkedIn, in r/azuredevops and r/dotnet, in .NET and
Azure newsletters, and in Microsoft community groups. Plan the effort accordingly:
LinkedIn and the Microsoft-stack channels matter more here than for a typical
open source launch.

**Questions you will get, with the answers:**

| Question | Answer |
| --- | --- |
| Is it safe to give it my token? | The Azure CLI method stores nothing. The server listens on loopback only, and the page can connect only to the local server and Azure DevOps (see the Security section of the README). |
| Does my admin need to approve it? | No. It uses your own sign-in and your own permissions. |
| Does it work with Azure DevOps Server (on-premises)? | Not today: it accepts `dev.azure.com` and `*.visualstudio.com` only. Expect this to be the most common request. Decide before launch whether it is on the roadmap, and say so. |
| Is this from Microsoft? | No. Independent open source, MIT. |
| Does it bypass branch policies? | Never. Azure DevOps decides who may do what. |

## 2. Before any public post (launch readiness)

Do these first. A visitor who arrives from a post decides in about 30 seconds.

**GitHub repository**

- [x] Commit and push the new README, `docs/`, `LICENSE`, `CONTRIBUTING.md`, and
      `.github/assets/`. GitHub detects the license only from the root `LICENSE`.
- [x] Description, homepage and topics:
      ```sh
      gh repo edit victor-teles/azdiffs \
        --description "Fast pull request review for Azure DevOps. Run npx azdiffs." \
        --homepage "https://www.npmjs.com/package/azdiffs" \
        --add-topic azure-devops --add-topic azure-repos --add-topic pull-requests \
        --add-topic code-review --add-topic diff --add-topic cli --add-topic developer-tools
      ```
- [x] Social preview: Settings → General → Social preview → upload
      `.github/assets/social-preview.png`. This image is the card on X, LinkedIn, Slack
      and Teams. It can only be set by hand.
- [x] Turn on Discussions. Add issue templates (bug, feature request) and `SECURITY.md`
      with a contact for reports. Enterprise developers look for it.
- [x] Create GitHub Releases for the published versions, with short notes.
- [x] Open three to five issues labelled `good first issue`, and one pinned "Roadmap"
      issue. People star projects that look alive.

**The demo (the most important asset)**

- [x] `.github/assets/demo.mp4` (25 s, 1920×1080, no voice, captions): terminal
      `npx azdiffs` → pick a pull request → the diff opens → comment with `Cmd+Enter` →
      approve. Ends on the repository URL.
- [x] `.github/assets/demo-conflicts.mp4` (17 s): resolve a conflict with
      **Combine changes**.
- [x] Each one also as a GIF (`demo.gif`, `demo-conflicts.gif`, under 2 MB) for the
      README and Reddit. `demo.gif` is at the top of the README.
- [x] Recorded on made-up data: the real CLI and the real web app on the e2e fixtures.
      To record again after the interface changes, see `.factory/marketing/demo/README.md`.

**Distribution surfaces**

- [ ] Publish the extension to the Chrome Web Store, Edge Add-ons and Firefox Add-ons
      (the zips come from `bun run --filter @azdiffs/extension package`). Review takes
      days, so submit first. Each listing is a search result for "Azure DevOps pull
      request".
- [ ] Publish a patch version so that the npm page shows the banner.

**Friction test**

- [ ] Ask three to five developers in different Azure DevOps organizations to follow
      the Quick start with no help, while you watch. At least two on Windows: most of
      this audience is on Windows. Fix everything that stops them.

## 3. Timing

Today is Saturday 2026-11-28. From mid-December to early January, companies freeze code
and people are away, so a launch gets little attention.

**Recommendation:** soft launch in December, public launch on **Tuesday 2027-01-12**.

**Fast option:** if the demo and the store listings are ready in one week, launch on
Tuesday 2026-12-08. Later than that, wait for January.

## 4. Soft launch (now to the end of December)

Goal: 20 real users, 30 to 50 stars (guess), and two or three quotes you may publish.
A repository with 0 stars converts badly on launch day.

- Your own team and former colleagues who use Azure DevOps. Ask for one thing: "Run
  `npx azdiffs` on your next review and tell me what annoyed you."
- Brazilian communities, in Portuguese: TabNews, r/brdev, .NET and Azure groups on
  LinkedIn, Telegram and Discord. Azure DevOps is common in Brazilian companies and the
  feedback loop is fast in your own language.
- One LinkedIn post from your own profile (draft in section 7). Your network is the
  warmest audience you have.
- Reply to every issue within a day. Ship fixes weekly. Each fix is a small post.

## 5. Launch week

Post in the morning, US Eastern time, and stay available for four hours to answer.
Never ask for upvotes; Hacker News and Reddit penalize it.

| Day | Channel | What |
| --- | --- | --- |
| Tuesday | Hacker News | `Show HN`, link to the repository, your first comment at once (drafts in section 7) |
| Tuesday | X and LinkedIn | The demo video with a short text; reply to your own post with the link |
| Wednesday | r/azuredevops | The most targeted place. Text post, GIF, what it does, what it does not do |
| Thursday | r/dotnet, r/devops | Read each subreddit's self-promotion rule first; use the weekly thread where required |
| Friday | DEV.to and Hashnode | The article "Why I built a pull request review app for Azure DevOps" |
| The week after | Product Hunt | Optional. The audience fits less, but the listing stays as a search result |
| The week after | TabNews, LinkedIn in Portuguese | The same story in Portuguese |

**Newsletters and link collections.** Send a two-line pitch and the demo during launch
week. First check that each one still takes submissions: console.dev, Changelog News,
TLDR, Node Weekly, The Morning Brew (.NET links), Azure Weekly, DevOps Weekly.

**People.** Write to ten people who publish about Azure DevOps or .NET (Microsoft MVPs,
YouTube and blog authors). One personal message each, with the demo, asking for
feedback and not for promotion. Two honest replies are worth more than one retweet.

## 6. After launch (weeks 2 to 12)

One rhythm: **ship something each week, show it with a GIF.**

- **Search.** Write one page for each thing people already search for:
  "Azure DevOps pull request slow", "resolve merge conflicts in an Azure DevOps pull
  request", "Azure DevOps pull request keyboard shortcuts", "suggested changes in Azure
  DevOps". Each page explains the problem honestly and then shows azdiffs. This is the
  channel that keeps working after launch week.
- **Technical articles.** The stories only this project can tell: how conflicts are
  resolved on the pull request without changing the source branch; how a local token
  endpoint is protected (launch key, `Host` check, CSP). These travel on Hacker News
  better than an announcement.
- **Azure DevOps Marketplace.** Build a small Azure DevOps extension that adds "Open in
  azdiffs" to the pull request page. The Marketplace is where this audience looks for
  tools, and admins can add it for a whole organization. This is the largest
  distribution idea in this plan; it is product work, so plan it as a feature.
- **Lists.** Pull requests to the awesome lists for Azure DevOps and for command-line
  tools.
- **Questions.** Answer questions on Stack Overflow, the Azure DevOps Developer
  Community and Reddit where azdiffs is a real answer. Always say that you are the
  author.
- **Talks.** A 15 minute demo at a .NET or Azure meetup (in person in Brazil, online
  elsewhere). Record it and reuse the recording.
- **Team spread.** The product already spreads inside a team through the browser
  extension and the shared link shape. Add a short "Recommend azdiffs to your team"
  section to the docs with a message that a developer can paste in Teams or Slack.
- **On-premises.** If Azure DevOps Server support is feasible, it is a second launch
  with its own audience.

## 7. Drafts

Change the wording to your own voice. Do not add numbers that you did not measure.

**Show HN title**

> Show HN: Azdiffs – Fast pull request review for Azure DevOps, run with npx

**Show HN first comment**

> Hi HN, I'm Victor. My team uses Azure DevOps, and I review pull requests there every
> day. I wanted the kind of fast, keyboard-driven review that GitHub users get from
> tools like DiffsHub and pulls.review, so I built it for Azure Repos.
>
> `npx azdiffs` lists the pull requests waiting for my review in the terminal. I pick
> one and it opens in a local web app: diff, comments, votes, suggestions, and
> completing the pull request.
>
> Two things I care about:
>
> - It runs on your computer. There is no hosted service. The server listens on
>   loopback only, and the page's CSP allows connections to that server and to Azure
>   DevOps, nothing else. It signs in through the Azure CLI, so nothing is stored.
> - You can resolve merge conflicts on the pull request. The resolution goes into the
>   merge into the target, and the source branch is not changed.
>
> What it does not do yet: Azure DevOps Server (on-premises), and reviews assigned only
> to a team.
>
> It is MIT licensed. I would like to hear where it breaks for your organization.

**X (launch post, with the video)**

> I review pull requests in Azure DevOps every day, so I built the review app I wanted.
>
> `npx azdiffs`
>
> → your review queue in the terminal
> → keyboard-driven diff, comments, suggestions
> → resolve conflicts without touching the source branch
> → runs on your computer, no hosted service
>
> Open source, MIT. Link below.

**LinkedIn (soft launch and launch)**

> If your team uses Azure DevOps, you know the pull request page.
>
> I built azdiffs: a fast pull request review app for Azure Repos. You run one command,
> `npx azdiffs`, and it lists the pull requests waiting for your review. Pick one and
> review it with the keyboard: diff, comments, suggestions, approve, complete.
>
> It runs on your own computer and uses your own sign-in. Nothing is installed in the
> organization, and no code goes to a third party.
>
> It is open source. If you try it on your next review, tell me what annoyed you.
> That is the feedback I need most.
>
> [video] [link in the first comment]

**r/azuredevops**

> Title: I built an open source app for faster pull request review in Azure Repos
>
> I review pull requests in Azure DevOps every day and wanted a faster, keyboard-driven
> way to do it, so I built azdiffs. It is free and MIT licensed.
>
> - `npx azdiffs` lists the pull requests waiting for your review; pick one and it opens
>   in a local web app.
> - Diff with file tree and viewed marks, comments, votes, suggestions that the author
>   can commit, complete and auto-complete (it never bypasses branch policies).
> - Merge conflicts can be resolved on the pull request, without changing the source
>   branch.
> - It runs on your computer and signs in through the Azure CLI or a PAT. No hosted
>   service.
>
> Limits today: Azure DevOps Services only (no on-premises server).
>
> I would like to know what is missing for your team. [link] [GIF]

## 8. What to measure

azdiffs has no telemetry, and that is part of its message. Measure from outside:

| Signal | Where | 30 day target (guess) |
| --- | --- | --- |
| GitHub stars | repository | 300 |
| npm downloads per week | npmjs.com | 500 |
| Issues and discussions opened by strangers | GitHub | 15 |
| Extension installs | store dashboards | 100 |
| Repository traffic by referrer | GitHub Insights → Traffic | tells you which channel worked |

Look at the referrers each Friday for the first month. Put the next week's effort into
the channel that sent visitors who starred or opened issues, and drop the others.
The signal that matters most is the third row: a stranger who takes the time to report a
bug is a user.
