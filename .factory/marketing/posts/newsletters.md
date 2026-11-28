# Newsletters and link collections

**When:** Tuesday 2027-01-12, 15:00 BRT, after the Hacker News post. If that post went
well, add its link: editors like a project that readers already discussed.

Editors receive many pitches. A pitch that is read has three parts: what the project
is in one sentence, why their readers care, and one link. Send one email to each
editor, never one email to several.

## Where to send

First check on each site that it still takes submissions, and how (a form, an email
address, or a pull request to a repository).

| Newsletter | Why it fits | Line to adapt |
| --- | --- | --- |
| console.dev | Reviews developer tools, likes command-line tools | the tool and the local-only design |
| Changelog News | Open source news for developers | the open source story |
| TLDR (the Dev edition) | Short links for a large developer audience | one-sentence summary |
| Node Weekly | Node.js tools and packages | a zero-dependency npm package with an embedded web app |
| The Morning Brew (Chris Alcock) | Daily links for the .NET and Microsoft audience | .NET teams on Azure DevOps |
| Azure Weekly | Azure news and tools | Azure DevOps tooling |
| DevOps Weekly | DevOps tools and articles | code review and merge workflow |

## The pitch

Subject:

```
azdiffs: open source, keyboard-driven pull request review for Azure DevOps
```

Body:

```
Hi <name>,

azdiffs is an open source app for reviewing Azure DevOps pull requests with the keyboard. You run npx azdiffs, it lists your review queue in the terminal, and the pull request opens in a local web app.

<one sentence for this newsletter, from the table: why its readers care>

It runs on the developer's computer with the Azure CLI sign-in, so there is no hosted service and nothing to install in the organization. It also resolves merge conflicts on the pull request without changing the source branch.

Repository: https://github.com/victor-teles/azdiffs
25-second demo: https://github.com/victor-teles/azdiffs/blob/main/.github/assets/demo.mp4

It is MIT licensed. I am the author, and I am glad to answer questions.

Victor
```

## Follow-up

Do not send a second email to an editor who did not answer. Send a new pitch only when
there is something new: a larger release, or on-premises support.
