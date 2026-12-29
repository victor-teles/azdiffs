<p align="center">
  <img src=".github/assets/banner.png" alt="azdiffs: fast pull request review for Azure DevOps. Run npx azdiffs." width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/azdiffs"><img src="https://img.shields.io/npm/v/azdiffs?label=npm&color=4c8dff" alt="npm version"></a>
  <img src="https://img.shields.io/node/v/azdiffs?color=4c8dff" alt="Node.js 20 or later">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4c8dff" alt="MIT license"></a>
</p>

# azdiffs

Fast pull request review for Azure DevOps (Azure Repos Git).

One command lists the pull requests that wait for your review. Pick one, and it opens in
a review app built for the keyboard: the diff, comments, votes, suggestions, merge, and
conflict resolution. The app runs on your computer and talks to Azure DevOps directly.
You install nothing in your organization and you create no account.

```sh
npx azdiffs
```

![Demo: npx azdiffs lists the review queue in the terminal, then the pull request opens in the browser, where the reviewer comments on a line and approves](.github/assets/demo.gif)

## Quick start

You need Node.js 20 or later and one way to sign in to Azure DevOps: the
[Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) (recommended) or a
Personal Access Token.

```sh
az login             # once, for the Azure CLI sign-in method
npx azdiffs setup    # once: organization, default project, sign-in method
npx azdiffs          # list the pull requests waiting for your review, pick one
```

`npx azdiffs` shows your review queue in the terminal:

```
? Pull requests waiting for your review (3)  (type to filter)
❯ payments-api  !1234  Batch tenant event processing              Ana Souza  2d
  payments-api  !1229  Fix retry backoff                   draft  João Lima  4d
  web-portal    !88    Upgrade router                   approved  Li Wei     1w
  ─────────────────────────────────────────────────────────────────────────────
  Open azdiffs in the browser
↑↓ move · type to filter · enter open · esc quit
```

Press Enter. azdiffs starts a server on `http://127.0.0.1:4747` (loopback only) and opens
the pull request in your browser. Press Ctrl+C in the terminal to stop the server.

To open a pull request directly, give its URL, its repository and id, or its id alone:

```sh
npx azdiffs https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234
npx azdiffs payments-api 1234
npx azdiffs 1234                 # inside a clone of the repository
```

All arguments and options: [Command line](docs/cli.md).

## What you can do

### Review

![The Files tab of a pull request in azdiffs: file tree, split diff, and comment threads](.github/assets/screenshot-files.png)

- **Review queue.** The terminal list and the browser inbox show the pull requests that
  wait for your review, and the pull requests you created. `Cmd+K` (`Ctrl+K` on Windows
  and Linux) finds a pull request by title or id from any page.
- **Diff.** A file tree with a filter, split and unified views, syntax highlighting,
  a choice of syntax themes, an option to hide whitespace changes, and a **Viewed** mark for each file. The **Commits** tab shows the diff of each commit.
- **Comments and votes.** Comment on lines, reply, resolve threads, and vote. Each
  comment box has a Markdown toolbar with keyboard shortcuts. Paste or drop images into
  comments; images on the pull request show inline.
- **Edit the pull request.** Change the title and the description, link and unlink work
  items, add and remove labels, and publish a draft or mark a pull request as a draft,
  from the Overview.
- **Suggestions.** A reviewer suggests a change to the commented lines. The author
  commits the suggestion from azdiffs. Suggestions use the Azure DevOps format, so they
  also work in the Azure DevOps web interface.
- **AI review (optional).** **Analyze changes** looks for real problems (bugs, security and
  performance) and shows each one as an example with real values: the steps, what should happen,
  what happens with this code, and the fix. What the code does not prove is listed apart, as a
  question. **Comment on the line** starts a comment with a suggested text, which you edit and
  send. Below the problems, each changed behavior has its scenarios before and after. **Start
  guided review** lists the files in that order. The AI can be wrong: verify each problem.
- **AI summary (optional).** **Summarize changes** writes a short text about the pull request.
- **AI tools.** The review and the summary need [Claude Code](https://www.anthropic.com/claude-code)
  or the [GitHub Copilot CLI](https://github.com/features/copilot/cli) on your computer (pick the
  tool next to the buttons when both are installed). With Claude Code you can also pick the
  model. azdiffs sends nothing until you click one of
  the two buttons. The answers are in the language of the page. Copilot is offered on version
  1.0.18, the one its no-tools setup was checked on.
- **Compare screenshots.** See two images of the description side by side.
- **Review point.** Save the update you reviewed. After the next push, one click shows only what
  changed since then.
- **Copy feedback.** Pick open threads and copy them as a prompt for the author's coding
  assistant. You see the exact text first, and azdiffs sends nothing.
- **Languages.** The browser pages are in English, Brazilian Portuguese, and Spanish.
  azdiffs uses your browser's language by default. To change it, use the language menu
  at the bottom of the sidebar.

![The Overview of a pull request in azdiffs: description, changed files, reviewers, and checks](.github/assets/screenshot-overview.png)

### Merge

- **Complete.** Choose the merge type, delete the source branch, complete linked work
  items, or set auto-complete. azdiffs offers only what the branch policies allow and
  never offers to bypass a policy.
- **Resolve conflicts.** The **Conflicts** tab shows each conflicting block with both
  branches side by side. Combine the changes, use one branch, pick single lines, or edit
  the result. A live pane shows what the target branch gets. A file each branch renamed
  differently (with the same content) takes one of the two names, or both. azdiffs saves
  the resolution on the pull request, so the source branch is not changed.

![The Conflicts tab in azdiffs: two branches side by side, with Combine changes, Use one branch, and Use both](.github/assets/screenshot-conflicts.png)

### Keyboard

| Keys                       | Action                                                  |
| -------------------------- | ------------------------------------------------------- |
| `g o`, `g f`, `g c`, `g x` | Go to the Overview, Files, Commits, or Conflicts tab    |
| `Cmd/Ctrl+K`               | Find a pull request, or paste an Azure DevOps URL       |
| `t`                        | Filter the files                                        |
| `Cmd/Ctrl+Enter`           | Send a comment                                          |
| `n`, `p`                   | Conflicts: go to the next or the previous block         |
| `1`, `2`, `3`, `c`         | Conflicts: use the source, the target, both, or combine |
| `?`                        | Files and Conflicts: show all keys                      |

Details of every screen: [Reviewing pull requests](docs/reviewing.md).

## Open Azure DevOps links in azdiffs

A browser extension for Chrome, Edge, and Firefox sends the pull request links that you
click (in Azure DevOps, Slack, or email) to azdiffs. When azdiffs is not running, the
links open in Azure DevOps as usual. The extension is not in the browser stores yet. To
download it from a GitHub release or build it, see [Browser extension](docs/extension.md).

## Security

azdiffs has no hosted service. The page in your browser calls Azure DevOps directly.

- **The server listens on loopback only.** It serves the page and hands the credential to
  that page. It receives code only when you click **Analyze changes** or **Summarize
  changes**.
- **The page connects to three places only.** The Content Security Policy allows the
  local server, `dev.azure.com`, and `app.vssps.visualstudio.com`.
- **The Azure CLI method stores no credential.** azdiffs asks the Azure CLI for a token
  that lasts about one hour, and keeps the token in memory.
- **A Personal Access Token stays in a private file.** The file has mode `0600`, and
  azdiffs sends the token to `https://dev.azure.com` only.
- **AI is opt-in.** Only after you click **Analyze changes** or **Summarize changes**, azdiffs
  gives the diff, the title and the description (and, for **Analyze changes**, the rest of the
  changed files) to the tool you picked on your computer (Claude
  Code or Copilot), which sends them to its provider (Anthropic or GitHub). The tool runs with no
  tools of its own: it cannot run commands, read files, or browse.

The full description: [Sign-in and security](docs/sign-in-and-security.md).

## Documentation

- [Command line](docs/cli.md): arguments, options, the review queue, exit codes.
- [Reviewing pull requests](docs/reviewing.md): the inbox, comments, suggestions,
  comparing updates and screenshots, completing, resolving conflicts, the AI review and the
  AI summary.
- [Browser extension](docs/extension.md): what the extension redirects and how to
  install it.
- [Sign-in and security](docs/sign-in-and-security.md): `azdiffs setup`, saved settings,
  the Azure CLI, Personal Access Tokens, the local token endpoint.
- [Contributing](CONTRIBUTING.md): development commands, repository layout, releasing.

## Contributing

Bug reports, ideas, and pull requests are welcome. Open an
[issue](https://github.com/victor-teles/azdiffs/issues) to report a bug or to propose a
change. To build and test azdiffs, see [Contributing](CONTRIBUTING.md).

## Acknowledgments

azdiffs follows the fast review tools for GitHub: DiffsHub, Million Review, and
pulls.review. The diff view uses [`@pierre/diffs`](https://www.npmjs.com/package/@pierre/diffs).

## License

[MIT](LICENSE). azdiffs is an independent open source project. It is not affiliated with
Microsoft. Azure DevOps is a trademark of Microsoft.
