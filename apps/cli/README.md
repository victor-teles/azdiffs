<p align="center">
  <img src="https://raw.githubusercontent.com/victor-teles/azdiffs/main/.github/assets/banner.png" alt="azdiffs: fast pull request review for Azure DevOps. Run npx azdiffs." width="100%">
</p>

# azdiffs

Fast pull request review for Azure DevOps (Azure Repos Git), served from your terminal.
Screenshots and the full documentation are on
[GitHub](https://github.com/victor-teles/azdiffs#readme).

```sh
npx azdiffs setup     # once: organization, default project, sign-in method
npx azdiffs           # list the pull requests waiting for your review, pick one
npx azdiffs https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}
npx azdiffs {repo} {id}   # by repository and id
npx azdiffs {id}          # inside a clone of the repository
```

Opening a pull request starts a local server on `http://127.0.0.1:4747` and opens your
browser on it. Run it again while it is running and it reuses the
same server.

## Usage

```
azdiffs [pull-request-url] [options]
azdiffs [repo] <id> [--org <name>] [--project <name>] [options]

  pull-request-url     Open this pull request directly.
  repo id              Open pull request <id> of this repository: in the current clone's
                       organization and project, else the default organization and project
                       (choose others with --org and --project)
  id                   Inside an Azure Repos clone: open pull request <id> of that repository
  (no url)             List pull requests waiting for your review and pick one.

      --org <name>     Look in this saved organization instead of the default (repeatable)
      --project <name> Look in this project instead of the saved default
      --all-projects   Look across the whole organization
      --no-repo        Inside a clone, list every repository's pull requests, as outside one
      --list           Print the list and exit, without the interactive picker
      --web            Skip the list and open azdiffs' home page in the browser
      --tenant <t>     Microsoft Entra tenant (GUID or domain) to request the token for
  -p, --port <n>       Port to listen on (default 4747)
      --no-open        Do not open the browser; print the URL only
  -h, --help           Show help
  -v, --version        Show the version
```

In the picker, arrow keys move, typing filters (title, repository, author or `!id`),
Enter opens, Esc quits. Piped, or with `--list`, it prints `URL<TAB>title<TAB>author`
lines instead and starts nothing.

Run inside a clone of an Azure Repos repository, `npx azdiffs` lists every active pull
request of that repository in three sections: **This branch** (the pull request of the
branch you have checked out, even if you wrote it), **Waiting for your review**, and
**Other pull requests** (newest first; yours are marked `you`).
The organization, project and repository come from the git remote (the branch's upstream,
else `origin`); a first run starts setup with them filled in. `--org`, `--project`,
`--all-projects` and `--no-repo` turn this off. Outside a clone nothing changes.

In the browser, the home page (`--web`) is an inbox of your saved organizations: "To
review" and "Created by me". `Cmd/Ctrl+K` opens a quick switcher on every page. An
author can complete a pull request from its Overview (merge type, delete the source
branch, auto-complete); azdiffs never bypasses branch policies.

Requires Node.js 20 or later and the Azure CLI: run `az login` first
(`az login --allow-no-subscriptions` without an Azure subscription). azdiffs uses
that session to get an Azure DevOps token; nothing is stored except a random launch
key in `~/.config/azdiffs/` (`%APPDATA%\azdiffs\` on Windows) that lets your browser
ask the local server for the token. To sign out, run `az logout`.

## AI summary

When Claude Code (`claude`) is installed and signed in, a pull request's Overview shows
a Summary card: what the pull request does and what deserves a closer look (possible
bugs, security, performance). Nothing runs until you click **Summarize changes**, and
the card says who receives the code (Anthropic for Claude Code). azdiffs sends the
latest update's diff (generated and binary files, very large files and anything past
300 KB are left out) to the local server, which runs the tool with no tools of its own
(no commands, files, web or MCP servers), the prompt on stdin, in an empty temporary
folder. Summaries are kept until azdiffs stops. Codex and GitHub Copilot CLI are not
offered yet: their command-line flags cannot yet guarantee a run without tools.
