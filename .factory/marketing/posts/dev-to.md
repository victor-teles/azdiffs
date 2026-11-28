# DEV.to (and Hashnode)

**When:** Friday 2027-01-15, 10:00 BRT.

Publish on DEV.to first. Then publish the same text on Hashnode and set its canonical
URL to the DEV.to article, so that search engines count one page and not two.

The article below is complete except for the lines marked `[confirm: …]`. They are the
personal parts, and only you can write them.

## Front matter

```yaml
---
title: I built a keyboard-driven pull request review app for Azure DevOps
published: false
description: azdiffs runs on your computer, signs in with the Azure CLI, and resolves merge conflicts without changing the source branch. How it works, and what it does not do yet.
tags: opensource, azure, devops, showdev
cover_image: https://raw.githubusercontent.com/victor-teles/azdiffs/main/.github/assets/banner.png
---
```

## Article

````markdown
[confirm: two or three sentences on why you built it. Where you work with Azure DevOps, how many pull requests you review in a week, and the moment you decided to build your own tool. Use real details; this paragraph decides whether people read on.]

The result is [azdiffs](https://github.com/victor-teles/azdiffs): an open source app for reviewing Azure Repos pull requests with the keyboard.

![azdiffs demo: the review queue in the terminal, then a pull request in the browser](https://raw.githubusercontent.com/victor-teles/azdiffs/main/.github/assets/demo.gif)

## Try it

You need Node.js 20 or later and the Azure CLI.

```sh
az login
npx azdiffs
```

The first run asks for your organization and a default project. After that, `npx azdiffs` lists the pull requests waiting for your review. Pick one and it opens in your browser.

## What you can do in it

- Read the diff with a file tree, split or unified, and mark files as viewed.
- Comment on lines, reply, resolve threads, and vote.
- Suggest a change. The author commits the suggestion from azdiffs.
- Complete the pull request or set auto-complete. azdiffs offers only what the branch policies allow.
- Resolve merge conflicts.

Most actions have a key. `g f` goes to the files, `g o` to the overview, `Cmd+K` finds another pull request, and `?` shows the rest.

## How it works

I did not want a hosted service between a company's code and a review tool. So azdiffs has none.

The CLI starts a small server on `127.0.0.1`. The server does two things: it serves the page, and it hands the page a token from your Azure CLI session. From there, the page calls the Azure DevOps REST API directly from your browser. The local server never receives repository content.

Three checks protect the token endpoint:

1. The `Host` header must be a loopback name, which stops DNS rebinding.
2. The `Origin` must be the azdiffs page itself.
3. The request must carry a launch key: 32 random bytes that the CLI creates on the first run and gives to the browser in the URL fragment.

The page's Content Security Policy allows connections to two destinations only: the local server and Azure DevOps. The token stays in memory. It is never written to storage, cookies, or URLs.

The practical result: one developer can start alone. Nothing is installed in the organization, and no admin approves anything.

## Merge conflicts, without changing the source branch

![The Conflicts tab in azdiffs](https://raw.githubusercontent.com/victor-teles/azdiffs/main/.github/assets/demo-conflicts.gif)

When a pull request conflicts with its target, azdiffs shows each conflicting block with the two branches side by side. For each block you combine both changes, take one branch, pick single lines, or edit the result. A live pane shows what the target branch gets.

The resolution is saved on the pull request. Azure DevOps uses it when it merges the pull request into the target, so the source branch is not changed. This matters when a feature branch must merge into a shared `dev` branch: the feature gets into `dev`, and `dev` does not get into the feature.

## What it does not do yet

- **Azure DevOps Server (on-premises).** azdiffs works with Azure DevOps Services only.
- **Reviews assigned only to a team.** They are not in the review queue yet.
- **Store listings for the browser extension.** The extension that sends Azure DevOps links to azdiffs is available from the GitHub releases, not from the browser stores.

## Where to go from here

azdiffs is MIT licensed. The code and the documentation are on [GitHub](https://github.com/victor-teles/azdiffs).

If you review pull requests in Azure DevOps, try it on your next review and tell me what annoyed you. An issue with a real problem is the most useful thing you can give the project.
````

## Before you publish

- Write the first paragraph. Without it the article reads like documentation.
- Remove the limits that are no longer true.
- If the Hacker News or Reddit thread went well, add one line with the link at the end:
  "Discussion on Hacker News: …".
- Set `published: true`.
