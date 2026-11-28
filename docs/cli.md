# Command line

How to start azdiffs from a terminal: the arguments, the options, and the review queue.
To save an organization and a sign-in method, see
[Sign-in and security](sign-in-and-security.md).

```sh
npx azdiffs setup           # once: organization, default project, sign-in method
npx azdiffs                 # list the pull requests waiting for your review, pick one
npx azdiffs https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234
npx azdiffs payments-api 1234   # the same pull request, by repository and id
npx azdiffs 1234                # inside a clone of payments-api
```

`npx azdiffs <repo> <id>` uses the current clone's organization and project, else the
default organization and its saved default project; `--org` and `--project` choose
others. `npx azdiffs <id>` works inside an Azure Repos clone and opens that repository's
pull request.

Opening a pull request starts a small server on `http://127.0.0.1:4747` (loopback only),
opens the browser at a path that mirrors Azure DevOps
(`/{org}/{project}/_git/{repo}/pullrequest/{id}`), and stays in the foreground
until Ctrl+C. A second invocation reuses the running server.

## Usage

```
azdiffs [pull-request-url] [options]
azdiffs [repo] <id> [--org <name>] [--project <name>] [options]
azdiffs setup [--org <name|url>] [--project <name> | --all-projects] [--auth <azure-cli|pat>] [--tenant <t>]
azdiffs config [--remove <org>]

  pull-request-url     Open this pull request directly.
  repo id              Open pull request <id> of this repository: in the current clone's
                       organization and project, else the default organization and project
                       (choose others with --org and --project)
  id                   Inside an Azure Repos clone: open pull request <id> of that repository
  (no url)             List pull requests waiting for your review and pick one
                       (with nothing saved yet, setup runs first in a terminal).

      --org <name>     Look in this saved organization instead of the default (repeatable)
      --project <name> Look in this project instead of the saved default
      --all-projects   Look across the whole organization
      --no-repo        Inside a clone, list every repository's pull requests, as outside one
      --list           Print the list and exit, without the interactive picker
      --web            Skip the list and open azdiffs' home page in the browser
      --tenant <t>     Microsoft Entra tenant (GUID or domain) to request the token for
  -p, --port <n>       Port to listen on (default 4747)
      --no-open        Do not open the browser; print the URL (with its launch key) only
  -h, --help
  -v, --version
```

### The review queue

`npx azdiffs` with no URL looks in the default organization (or each `--org`), in its
saved default project (or `--project`; with no saved project, or with `--all-projects`,
the whole organization), and lists the active pull requests where you are a reviewer,
you are not the author, and you have not declined. Inside a clone of an Azure Repos
repository it lists every active pull request of that repository instead, under three
headings: This branch, Waiting for your review, and Other pull requests (`--no-repo` goes
back to the queue):

```
? Pull requests waiting for your review (3)  (type to filter)
❯ payments-api  !1234  Batch tenant event processing              Ana Souza  2d
  payments-api  !1229  Fix retry backoff                   draft  João Lima  4d
  web-portal    !88    Upgrade router                   approved  Li Wei     1w
  ─────────────────────────────────────────────────────────────────────────────
  Open azdiffs in the browser
↑↓ move · type to filter · enter open · esc quit
```

- Order: pull requests you have not voted on first, then those you marked waiting for
  author or rejected, then those you approved; drafts after the others in each group;
  newest first. With several organizations the repository is shown as `{org}/{repo}`.
- Up/Down, PageUp/PageDown and Home/End move; typing filters by title, repository,
  author or id (`!1234`), so letters never move the selection; Backspace edits the
  filter. Enter opens the pull request exactly as `npx azdiffs <url>` would (the server
  starts only then). The last entry opens the home page (same as `--web`). Esc or Ctrl+C
  quits with exit code 0 and leaves the terminal as it was.
- Status words (`draft`, `conflicts`, `approved`, `waiting`, `rejected`) are always
  written out; color is added only on a terminal and never when `NO_COLOR` is set.
  Titles and names from Azure DevOps are shown as plain text: escape sequences and
  control characters are removed.
- Reviews assigned only to a team you belong to are not listed yet.
- An organization that cannot be loaded does not hide the others; it is listed under
  the picker as `{org}: could not load ({reason})`. Without a project, azdiffs asks
  Azure DevOps for the whole organization at once; if that is refused it searches the
  first 25 projects by name (four at a time) and says when more exist.

Without an interactive terminal (piped output), and with `--list`, azdiffs prints one
line per pull request (`URL<TAB>title<TAB>author`) to stdout, the failures and notes to
stderr, and exits 0 without starting a server. With nothing waiting it says so and
exits 0; when every organization failed it exits 1.

Accepted URL forms: `https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}`,
`https://dev.azure.com/{org}/_git/{repo}/pullrequest/{id}`,
`https://{org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo}/pullrequest/{id}`.
An invalid URL exits with code 2. If another program holds the port, azdiffs exits
with code 1 and suggests `--port`.

The published package runs on Node.js 20 or later and has no runtime dependencies.
