# Hacker News (Show HN)

**When:** Tuesday 2027-01-12, 10:00 BRT (08:00 US Eastern).

**How:** go to `https://news.ycombinator.com/submit`. Fill in the title and the URL,
and leave the text field empty. After the post exists, open it and add the first
comment at once.

## URL

```
https://github.com/victor-teles/azdiffs
```

## Title

```
Show HN: Azdiffs – Keyboard-driven pull request review for Azure DevOps
```

## First comment

Hacker News has no Markdown. Paragraphs are separated by a blank line, and a line that
starts with two spaces is shown as code. Paste the text as it is.

```
Hi HN, I'm Victor. I review pull requests in Azure DevOps every day at work, and I wanted the keyboard-driven review that GitHub users get from tools like DiffsHub and pulls.review. So I built one for Azure Repos.

You run it with:

  npx azdiffs

It lists the pull requests waiting for your review in the terminal. Pick one and it opens in a local web app: the diff, comments, votes, suggested changes, and completing the pull request.

How it works: the CLI starts a server on 127.0.0.1 that serves the page and hands it a token from your Azure CLI session (az login). The page then calls the Azure DevOps REST API directly from the browser. There is no hosted service and nothing to install in the organization. The token endpoint checks the Host and Origin headers and a random launch key, and the page's CSP only allows connections to the local server and to Azure DevOps.

It also resolves merge conflicts in the browser, block by block. The resolution is saved on the pull request, so it goes into the merge into the target and the source branch is not changed. That helps when a feature branch must merge into a shared dev branch without pulling dev into the feature.

Limits today: Azure DevOps Services only (no on-premises Server), reviews assigned only to a team are not in the queue, and the browser extension that redirects Azure DevOps links is not in the stores yet. There is an optional AI summary that uses Claude Code if you have it installed; it sends nothing unless you click the button.

It is MIT licensed, and the published package has no runtime dependencies. I would like to know where it breaks on your organization's setup.
```

## Before you post

- **The first sentence assumes a fact about you.** "I review pull requests in Azure
  DevOps every day at work" must be true. Write your real reason for building azdiffs.
- **The limits paragraph must be true on that day.** Remove what was fixed.
- **The title has no "fast".** Moderators remove promotional adjectives, and the demo
  cannot prove speed. Readers can verify "keyboard-driven" in ten seconds.

## On the day

- Stay for four hours and answer every comment, the critical ones first.
- Do not ask anyone to upvote, and do not send people a direct link to the post. Hacker
  News detects both and lowers the post.
- Answers that you will need: the table "Questions you will get" in
  [the launch plan](../launch-plan.md), section 1.
- If the post gets no attention, you may post it again once after a few days. If it
  gets attention, never repost.
