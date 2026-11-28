# azdiffs

Fast pull request review for Azure DevOps (Azure Repos Git), in the spirit of
DiffsHub, Million Review, and pulls.review for GitHub. It ships as a command-line
tool that embeds its web interface:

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

> Status: signs in through the Azure CLI or a Personal Access Token, saves settings with
> `azdiffs setup`, and lists the pull requests waiting for your review in the terminal. A
> pull request opens on its **Overview** (description, discussion, reviewers, checks,
> merge state, work items), with a **Files** tab (the diff, comments, votes) and a
> **Commits** tab (each commit's own read-only diff), and a **Conflicts** tab while the
> pull request conflicts with its target; `g o`, `g f`, `g c`, `g x` switch tabs.
> The home page is a browser inbox of your saved organizations, `Cmd/Ctrl+K` switches
> pull requests from anywhere, and an author can complete a pull request from its
> Overview. Comment boxes have a Markdown toolbar with shortcuts, reviewers can suggest a
> change to the lines they comment on, and the pull request's author can commit a
> suggestion from azdiffs. Merge conflicts can be resolved on the pull request itself: the
> resolution goes into the merge into the target branch and the source branch is not changed.

## Usage

```
azdiffs [pull-request-url] [options]

  pull-request-url     Open this pull request directly.
  (no url)             List pull requests waiting for your review and pick one
                       (with nothing saved yet, setup runs first in a terminal).

      --org <name>     Look in this saved organization instead of the default (repeatable)
      --project <name> Look in this project instead of the saved default
      --all-projects   Look across the whole organization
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

## The browser inbox

`npx azdiffs --web`, and the "Open azdiffs in the browser" entry of the terminal picker,
open the home page. For every saved organization it shows two tabs with counts:

- **To review**: active pull requests where you are a reviewer and not the author, in the
  same order as the terminal picker (the same code builds both).
- **Created by me**: your active pull requests, newest first, with the reviewers' votes.

Each row shows the title, `repository !id`, the author (To review) or the vote summary
(Created by me), the age, and badges for draft, conflicts and your own vote; it opens the
pull request's Overview. One filter box matches title, repository or id (`!1234`). An
organization with a saved default project starts on that project and offers "All
projects". Lists refresh when the window regains focus and every 2 minutes. When the
organization-wide list is refused, the first 25 projects by name are searched, four at a
time per list, and the inbox says "Showing the first 25 projects". `/{org}` shows one
organization (also for organizations that are not saved; they use the Azure CLI).

**Quick switcher** (`Cmd+K` on macOS, `Ctrl+K` elsewhere, or "Go to pull request" in the
header): type a title or an id to find a pull request from the inbox, or paste an Azure
DevOps pull request URL to open it. Up/Down move, Enter opens, Esc closes.

The page reads the saved organizations through `POST /api/settings` on the loopback
server: read-only, guarded by exactly the same checks as `POST /api/token` (below), and it
answers organization names, default projects and sign-in methods only, never a
credential. Without the launch key the home page is the paste box alone.

## Opening Azure DevOps links in azdiffs

The browser extension in `apps/extension` (Chrome, Edge, and other Chromium browsers;
Firefox 140 and later) sends pull request links to azdiffs. It works for links you click in
Azure DevOps, Slack, email, or anywhere else:

- `https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}` and the older
  `https://{org}.visualstudio.com/[DefaultCollection/]…` form open the same path on azdiffs.
  `?_a=files` and `?_a=commits` open the Files and Commits tabs.
- It sends the link only while azdiffs is running. Before each redirect it asks
  `GET /api/health` and expects `{ "name": "azdiffs" }`. When azdiffs is stopped, when
  something else uses the port, or when there is no answer within 1.5 seconds, the link opens
  in Azure DevOps as usual.
- When a link stays in Azure DevOps because azdiffs is stopped, the toolbar button shows an
  `off` badge, and a notification says so (at most once every 10 minutes; the popup has a
  switch to turn it off). The badge goes away at the next link that reaches azdiffs, or when
  the popup finds it running. A `!` badge means Firefox has not granted access yet.
- "Open in Azure DevOps" in azdiffs adds `?azdiffs=stay` to its link. The extension leaves
  that tab on that pull request in Azure DevOps, also after Azure DevOps rewrites the URL.
  Another pull request in the same tab goes to azdiffs again.
- The toolbar button shows whether azdiffs is running. It also turns the redirect on and off
  and sets the server address. The default address is `http://127.0.0.1:4747`. You can enter
  another port on `127.0.0.1` or `localhost`. Other hosts are refused, because azdiffs only
  listens on loopback and its token endpoint refuses any other `Host`.
- Permissions: `webNavigation`, to read the URLs of pages as they load; `storage`, for the
  settings; `notifications`, for the warning above; and `http://127.0.0.1/*` and
  `http://localhost/*`, for the health check. The
  extension never reads page contents and sends nothing anywhere else.

The redirected page has no `#key=…`, so it uses the launch key that an earlier
CLI-opened page stored for that origin. If you have never opened azdiffs from the terminal
on that address, the page asks you to do it once.

To install it from source:

```sh
bun run --filter @azdiffs/extension build    # dist/chrome and dist/firefox
```

- Chrome: open `chrome://extensions`, turn on Developer mode, choose "Load unpacked", and
  select `apps/extension/dist/chrome`.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on", and
  select `apps/extension/dist/firefox/manifest.json`. Firefox removes a temporary add-on when
  it restarts. To keep it installed, sign the add-on through addons.mozilla.org.
  If the toolbar button shows "Allow access", grant access to the two loopback hosts.

`bun run --filter @azdiffs/extension package` also writes
`dist/azdiffs-{chrome,firefox}-<version>.zip`, for upload to the Chrome Web Store and
addons.mozilla.org.

## Completing a pull request

The **Merge** section of the Overview offers what the pull request's state allows:

| State                                              | Primary action                          | Also offered               |
| -------------------------------------------------- | --------------------------------------- | -------------------------- |
| No conflicts, no required check failing or running | **Complete**                            | Set auto-complete, Abandon |
| A required check failing, running or waiting       | **Set auto-complete**                   | Abandon                    |
| Conflicts                                          | **Resolve conflicts** (opens the tab)   | Abandon                    |
| Auto-complete already set (says by whom)           | **Cancel auto-complete**                | Abandon                    |
| Draft                                              | none: publish it in Azure DevOps first  | Abandon                    |
| Abandoned                                          | **Reactivate**                          |                            |
| Completed                                          | none                                    |                            |

Complete and Set auto-complete open a dialog: the merge type (only the types the target
branch's "Require a merge strategy" policy allows; all four when there is no such policy),
"Delete {source branch} after merging" (off by default, remembered per repository),
"Complete linked work items after merging" (only when work items are linked), and the
commit message (`Merged PR {id}: {title}`, for merge and squash). Completing is sent once
per confirmation and carries the source commit the dialog showed: if someone pushed since,
Azure DevOps refuses it and azdiffs says "New changes were pushed. Review them, then
complete." After the request is accepted the section shows "Completing…" and re-reads the
pull request every 2 seconds for up to 2 minutes, until it says "Merged into {target}" or
gives the reason it failed. Abandon asks for confirmation; Reactivate does not. azdiffs
never offers to bypass branch policies, and Azure DevOps decides who may do what: a
refusal is shown as "Your account does not have permission to do this in {repository}."

## Resolving conflicts

When the pull request conflicts with its target, the **Conflicts** tab (`g x`, or **Resolve
conflicts** in the Merge section) lists the conflicted files: *To resolve*, *Resolved*, and
*Resolve in Azure DevOps* (renames and file/folder conflicts, which azdiffs leaves to Azure
DevOps). A banner says where the work goes: resolutions are saved on the pull request and
used when Azure DevOps merges it into the target, so the source branch is never changed. This
is how a shared deployment branch (`dev`) can take a feature without the feature taking `dev`.

- **Both branches changed a file**: each conflicting block shows the two branches side by
  side, with what each one changed highlighted word by word (`o` adds the common original).
  Choose **Combine changes** (offered first when the branches changed different lines),
  **Use {branch}**, or **Use both**, tick single lines on either side, or **Edit result**.
  A live **Result** pane shows what the target gets, each line marked with its branch.
  `n`/`p` move between blocks, `1`/`2`/`3`/`c` decide, `⌘Z` undoes, `j`/`k` change file.
  **Take whole file** uses one branch's file as it is (dropping the other branch's changes
  to it), and **Edit file** edits the whole merged file.
- **Fill safe choices** (on a file, or *in all files*) pre-decides only the blocks one rule
  settles: edits on different lines are combined, a block where one branch only changed
  whitespace takes the other branch, and the same change with different whitespace keeps the
  target's. Filled blocks stay open and marked "Auto-filled" with the reason; one undo
  reverts them, and nothing is saved until Mark resolved. A line both branches changed
  differently is always left to you.
- **Deleted on one side, changed on the other**: two choices, *Keep the file* or *Delete
  the file*, each saying what the target ends up with.
- Files that are not UTF-8 text or are larger than 8 MB: take one branch's file whole.

Choices are kept in the browser until **Mark resolved** (`⌘↵`) saves them, one request per
file, never retried. Before saving, azdiffs reads the pull request again: if new commits were
pushed it saves nothing and recalculates the conflicts (choices come back where the
conflicting lines are unchanged), and replacing a resolution someone else saved in the
meantime asks first. After the last file, azdiffs waits for Azure DevOps to merge again and
then offers **Complete**; with saved resolutions the completion dialog offers merge and
squash only, since rebase cannot keep them.

## Writing comments and suggestions

Every comment box (new thread, reply, edit, pull request comment) has a toolbar in its Write
tab. While typing, `Cmd` on macOS (`Ctrl` elsewhere) plus: `B` bold, `I` italic, `Shift+X`
strikethrough, `E` inline code, `K` link (inside a comment box it never opens the quick
switcher), `Shift+8` bulleted list, `Shift+7` numbered list, `Shift+.` quote, `G` suggest
change. A helper wraps the selection (again to remove it) or every selected line; pasting a
URL over selected text makes a link; Enter continues a list and Enter on an empty item ends
it. Undo and redo work as for typing. `Cmd/Ctrl+Enter` sends and Esc cancels, as before.

**Suggestions** use Azure DevOps' own format, so they show and apply the same way in the
Azure DevOps web UI:

````
```suggestion
the new text of the commented line(s)
```
````

"Suggest change" (on a new thread or a reply anchored to lines of the new version; never the
old side, a whole file or the pull request itself) inserts that block with the lines' current
text, indentation included, ready to edit. An empty block deletes the lines. A suggestion
shows as a "Suggested change" box: the lines it replaces (−) and the suggestion (+), with Copy.

**Applying** is for the pull request's author, on an active pull request, in the Files view
showing all changes at the latest update, for a comment with exactly one suggestion (several
link to Azure DevOps instead). "Apply suggestion" asks for a commit message (default
`Apply suggestion from <reviewer>` and `Pull request #<id>, thread <id>`) and whether to
resolve the thread. azdiffs then reads the source branch's head; if it is not the commit on
screen it stops ("New commits were pushed to <branch>. Refresh to see them, then apply.").
It reads the file at that head; if the commented lines changed it stops. Otherwise it writes
one commit to the source branch (Pushes - Create, the whole file base64-encoded, keeping its
UTF-8 BOM, line endings and final line break; other encodings are refused), guarded by the
head it read, so a push that raced it is refused by Azure DevOps. Each confirmation sends at
most one push, never retried, and nothing is shown as committed before Azure DevOps answers.
Then the thread is resolved (if chosen) and the pull request refreshes; the commit is linked.
A PAT needs **Code: Read & write**.

## Setup and saved settings

```
azdiffs setup [options]        Save an organization, default project and sign-in method
      --org <name|url>         Organization (name, https://dev.azure.com/<name>, or <name>.visualstudio.com)
      --project <name>         Default project
      --all-projects           No default project
      --auth <azure-cli|pat>   Sign-in method
      --tenant <t>             Microsoft Entra tenant for Azure CLI sign-in

azdiffs config                 Show saved settings (never secrets) and where they are stored
azdiffs config --remove <org>  Forget an organization and delete its stored PAT
```

In a terminal, `azdiffs setup` asks for the organization, the sign-in method, and the
default project (type to filter), and verifies the sign-in before saving anything
(`connectionData` must name you and the project list must be readable). Flags prefill
and skip their step. Ctrl+C at any step exits without saving. Setup runs by itself the
first time you run `npx azdiffs` with no URL, and the pull request list follows.

Without a terminal (or with every value given by flags) setup needs `--org` and
`--auth`; for `--auth pat` the token is read from the `AZDIFFS_PAT` environment
variable. A token is **never** accepted as a command-line argument (it would land in
shell history and process listings). Missing input exits with code 2, a failed
verification with code 1, and nothing is saved.

```sh
AZDIFFS_PAT=<token> npx azdiffs setup --org fabrikam --auth pat --all-projects
npx azdiffs setup --org contoso --auth azure-cli --project Payments
```

How the saved settings are used: `azdiffs <url>` uses the saved method of that
organization; an organization that is not saved uses the Azure CLI as before (and on
failure suggests `npx azdiffs setup --org <name>`). `azdiffs` with no URL uses the
default organization (and its default project) for the review queue; `--web` opens
the home page instead. On start, azdiffs checks the method once: the Azure CLI must
issue a token, and a saved PAT is validated with one `connectionData` call. A running
azdiffs reads the settings again for each token request, so a new setup takes effect
without a restart.

### Where settings live

Both files are in the config directory: `$XDG_CONFIG_HOME/azdiffs/` (when set to an
absolute path) or `~/.config/azdiffs/`, and `%APPDATA%\azdiffs\` on Windows. The
directory is mode `0700`; both files are mode `0600` from the moment they exist and are
written atomically (a temporary file in the same directory, then a rename).

- `config.json`: organizations (lower-cased), default project (`null` for all
  projects), sign-in method and Azure CLI tenant, and the default organization. Safe to print.
- `credentials.json`: the Personal Access Tokens, one per organization. Never printed or logged.

A file that fails validation is reported with its path and never overwritten silently;
`azdiffs setup` in a terminal offers to replace it. If the directory or
`credentials.json` is readable by other users, azdiffs warns and fixes the mode before writing.

### The security trade-off of a stored PAT

**The Azure CLI method is recommended**: azdiffs stores nothing, and the tokens it gets
last about an hour. A Personal Access Token is a long-lived secret kept in a plain file,
comparable to `~/.npmrc` or the Azure CLI's own token cache: anyone who can read your
user account's files can use it until it expires. Create it at
`https://dev.azure.com/{organization}/_usersSettings/tokens` for that one organization,
with the shortest expiry you accept and only the scopes azdiffs needs: **Code: Read &
write** to comment, vote and complete (**Code: Read** is enough for read-only use;
**Work Items: Read** optionally shows work item titles). With a PAT, a refused write may
mean the token lacks Code: Read & write. Remove it with `npx azdiffs config --remove <org>`
and revoke it in Azure DevOps when you stop using it.

The PAT is sent only to `https://dev.azure.com` (the REST client refuses to send a
`Basic` credential anywhere else) and never to `app.vssps.visualstudio.com`, so with a
PAT the page does not show the account-level profile or organization list. In the
browser it stays in memory: never in storage, cookies or URLs. **Windows:** POSIX file
modes do not apply; the files rely on the access control of your user profile directory.

## Signing in with the Azure CLI

With the Azure CLI method there is nothing to create or paste. Run
`az login` once (`az login --allow-no-subscriptions` for accounts without an Azure
subscription). On start, azdiffs asks the Azure CLI for an Azure DevOps access token
(`az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798`) and
exits with guidance if the Azure CLI is missing or not signed in. If your organization
belongs to another Microsoft Entra tenant than the CLI's current one, save it with
`azdiffs setup --tenant <guid-or-domain>`, pass `--tenant` for one run, or set
`AZDIFFS_TENANT` (`--tenant` wins over a saved tenant, which wins over `AZDIFFS_TENANT`). `AZDIFFS_AZ_PATH` overrides the
`az` executable. To sign out, run `az logout`.

The browser calls Azure DevOps (`dev.azure.com`, `app.vssps.visualstudio.com`)
directly. The local server only hands out the token; it never sees repository content.

### How the local token endpoint is protected

The page gets its credential (an Azure CLI token or a PAT) from `POST /api/token` on
the loopback server. It answers
only when the `Host` header is a loopback name (no DNS rebinding), `Origin` and
`Sec-Fetch-Site` (when sent) say the request comes from the azdiffs page itself, and
the `X-Azdiffs-Key` header carries the **launch key**: 32 random bytes created on
first run and stored in `$XDG_CONFIG_HOME/azdiffs/launch-key` (or
`~/.config/azdiffs/launch-key`; `%APPDATA%\azdiffs\launch-key` on Windows), mode
`0600` in a `0700` directory. The CLI hands the key to the browser in the URL
fragment (`#key=…`, never sent to servers); the page moves it to `localStorage` and
removes it from the address bar. The credential stays in memory (server process and
page), never in storage, cookies, URLs or logs. The `organization` in a token request
only selects a saved entry or the Azure CLI fallback; an organization that is not saved,
and account-level calls, never receive another organization's PAT.

Deleting the key file rotates the key; each browser profile then needs one fresh
`npx azdiffs` launch. **Windows:** file modes do not restrict access the way POSIX
modes do; the key file relies on the access control of your user profile directory.

## Development

Bun is the development toolchain (workspaces), Turborepo runs the tasks. Every
command runs from the repository root.

| Purpose                | Command                                                                                                                            | Expected on success                                                                                                                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install                | `bun install`                                                                                                                      | exit 0, `bun.lock` written                                                                                                                                                                                                                                                                                                   |
| Develop                | `bun run dev`                                                                                                                      | Vite dev server on `http://127.0.0.1:5173` plus the CLI's `/api` server on port 4748 (proxied), both reloading                                                                                                                                                                                                               |
| Build                  | `bun run build`                                                                                                                    | `apps/web/dist`, `apps/cli/dist` (including `dist/web`), and `apps/extension/dist/{chrome,firefox}`                                                                                                                                                                                                                          |
| Run the built tool     | `bun run start -- <args>`                                                                                                          | runs `node apps/cli/dist/cli.js <args>`                                                                                                                                                                                                                                                                                      |
| Typecheck              | `bun run typecheck`                                                                                                                | no errors, across all workspaces                                                                                                                                                                                                                                                                                             |
| Lint + format check    | `bun run lint`                                                                                                                     | exit 0                                                                                                                                                                                                                                                                                                                       |
| Auto-fix lint/format   | `bun run lint:fix`                                                                                                                 | exit 0                                                                                                                                                                                                                                                                                                                       |
| Unit tests             | `bun run test`                                                                                                                     | all pass (Bun's test runner in each workspace)                                                                                                                                                                                                                                                                               |
| Browser tests          | `bun run e2e`                                                                                                                      | all pass (Playwright, Chromium, against the CLI's e2e build in `apps/cli/dist-e2e`, with a fake `az`)                                                                                                                                                                                                                        |
| Browser install (once) | `bunx playwright install chromium`                                                                                                 | exit 0                                                                                                                                                                                                                                                                                                                       |
| Package check          | `bun run pack:check`                                                                                                               | packs `apps/cli`, installs the tarball with npm in a temporary directory, and runs it under Node without Bun                                                                                                                                                                                                                 |
| Live check             | `AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`                                                              | read-only calls against a real organization with your `az login` (or `AZDO_PAT`); prints status codes and response shapes, never tokens. `AZDO_ONLY=diff`, `AZDO_ONLY=overview` or `AZDO_ONLY=merge` runs one section                                                                                                        |
| Live suggestion check  | `AZDO_ONLY=suggest AZDO_ALLOW_WRITES=1 AZDO_ALLOW_PUSH=1 AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`      | **commits to the pull request's source branch** and creates a thread; only on a scratch pull request. Refuses (exit 2, nothing sent) without all three settings, for an inactive or draft pull request, a source branch named `main`/`master`/`develop`/`release/*`, or a head that is not the latest update                 |
| Live conflicts check   | `AZDO_ONLY=conflicts AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`                                          | read-only: the conflicts as sent (enum wire values) and parsed, each file version's size and whether it is UTF-8; never paths, contents or tokens |
| Live resolve check     | `AZDO_ONLY=resolve AZDO_ALLOW_WRITES=1 AZDO_ALLOW_RESOLVE=1 AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check`    | **saves a conflict resolution** on the pull request (nothing is pushed); refuses (exit 2, nothing sent) without all three settings, for an inactive or draft pull request, or unless both branches start with `scratch/`. Reports which body Azure DevOps accepts, whether it merges again, and whether the merge commit holds the resolution |
| Live completion check  | `AZDO_ONLY=complete AZDO_ALLOW_WRITES=1 AZDO_ALLOW_COMPLETE=1 AZDO_PR_URL=<url> bun run --filter @azdiffs/azure-devops live-check` | **merges the pull request**; only on a scratch repository and pull request created for it. Refuses (exit 2, nothing sent) without both flags, for a draft or inactive pull request, with more than one reviewer, or for `main`/`master`/`develop`/`release/*` in a repository whose name has neither `scratch` nor `sandbox` |

`bun run dev` prints the Vite page URL with the launch key (`http://127.0.0.1:5173/#key=…`);
open that one. In development, `/dev/diff` is a fixture page that renders three diffs with the
diff engine (`@pierre/diffs`). It is included in development and e2e builds
(`VITE_E2E=1`) and left out of the published build.

## Layout

```
apps/
  web/                  @azdiffs/web (private): Vite + React, TanStack Router (file routes) and Query,
                        Tailwind v4. Built to static files.
    src/routes/         file-based routes (routeTree.gen.ts is generated; do not edit)
    src/app/            app chrome: shell, not-found, error and pending views
    src/features/       session/ (launch key, in-memory token holder, sign-in states, current user),
                        pull-request/ (header, tabs, links), pr-overview/ (description, discussion,
                        side rail, checks mapping), pr-files/ (the diff), pr-review/ (comments,
                        votes, Markdown helpers, suggestions and applying them), pr-commits/ (commit list, commit diffs), inbox/ (saved settings,
                        To review / Created by me, quick switcher), pr-merge/ (merge actions,
                        allowed merge types, completion dialog and polling), pr-conflicts/
                        (three-way merge, choices and drafts, the Conflicts tab), home/
    src/lib/            query-client.ts (the QueryClient), azure-devops.ts (REST client per organization),
                        diffs/worker-pool.tsx (the diff worker pool)
    src/dev/            development-only fixtures
    src/styles/app.css  Tailwind entry and design tokens
    e2e/                Playwright tests against the built CLI; support/fake-az stands in for the
                        Azure CLI, support/mock-azure-devops.ts serves fixtures/ for Azure DevOps,
                        support/fake-azure-devops-fetch.mjs answers a PAT server's start-up check
  cli/                  azdiffs (published): Node CLI and HTTP server
    src/args.ts         argv → command (pure)
    src/static.ts       URL path → file under the web root, content types, caching
    src/server.ts       node:http server: /api/health, static files, SPA fallback, security headers
    src/open-browser.ts opens the browser without a shell
    src/config-dir.ts   the user's config directory, private modes, atomic writes
    src/settings.ts     config.json and credentials.json: paths, validation, atomic writes, modes
    src/credentials.ts  the sign-in methods (Azure CLI, PAT), credentialSourceFor, the start-up check
    src/prompts/        terminal prompts on raw stdin: promptText, promptSecret, promptSelect
                        (rows, separator, notes), sanitizing, terminal column widths
    src/review-queue-loader.ts where to look (settings + flags) and the per-organization fan-out
    src/picker/         the review queue picker: row formatting (format.ts) and keys → choice (picker.ts)
    src/setup.ts        azdiffs setup: the wizard and the non-interactive path
    src/config-command.ts azdiffs config [--remove <org>]
    src/launch-key.ts   reads or creates the launch key
    src/token-guard.ts  the pure check that guards POST /api/token
    src/token-endpoint.ts POST /api/token
    src/settings-endpoint.ts POST /api/settings (read-only, same guard)
    src/run.ts          one invocation: serve, reuse a running instance, or exit
    src/cli.ts          published entry; src/dev.ts is the development entry
    scripts/            build (bundle with Bun for Node, copy the web build) and pack check
  extension/            @azdiffs/extension (private): Manifest V3 browser extension, Chrome and Firefox
    src/redirect.ts     Azure DevOps URL → azdiffs path, the stay marker (pure)
    src/redirector.ts   the background's decision: settings, health check, per-tab stay
    src/health.ts       GET /api/health with a timeout
    src/indicator.ts    the toolbar badge and the throttled "not running" notification
    src/settings.ts     server address validation (loopback only), stored settings
    src/manifest.ts     one manifest per browser (service worker vs event page, Firefox id)
    src/background.ts   wires the redirector to webNavigation
    src/options.*       the toolbar popup and options page
    scripts/            build (bundle per browser, render the icon to PNG, optional zips)
packages/
  azure-devops/         @azdiffs/azure-devops (private): pure TypeScript, consumed as source.
                        REST transport (origin allow-list, retries, error mapping), PAT header,
                        identity, project and pull request reads, pull request lists and the
                        review queue rules (review-queue.ts), completion (completion.ts:
                        the one completionOptions builder) and pull request updates, iterations, threads and their
                        writes, commits, policy evaluations, statuses, work items, branch heads and
                        single-file pushes (pushes.ts), URL parsing;
                        responses validated with valibot.
                        No React, no apps, no @pierre/*. The Node-only Azure CLI token module is
                        the separate entry @azdiffs/azure-devops/az-cli.
    scripts/live-check.ts check against a real organization (read-only unless a write or
                        completion mode is explicitly enabled)
```

Dependency direction: `apps/web`, `apps/cli` and `apps/extension` may import
`@azdiffs/azure-devops` (the extension only its pure `url` entry);
the package imports neither. `apps/cli` serves the web build output and never
imports web source.

The CLI build bundles `src/cli.ts` with `Bun.build({ target: 'node' })` into one
ES module, `apps/cli/dist/cli.js`, and copies `apps/web/dist` to `apps/cli/dist/web`.

## Releasing

Maintainers release by pushing a tag from `main`: `git tag v1.2.3 && git push origin v1.2.3`.
The `Release` workflow (`.github/workflows/release.yml`) checks that the tag is on `main`,
writes the tag's version into `apps/cli/package.json` in the runner (the repository keeps
`0.1.0` as a placeholder), runs lint, typecheck, tests and `pack:check`, and publishes
`azdiffs` to npm with provenance. A prerelease tag (`v1.2.3-rc.1`) publishes to the `next`
dist-tag; any other tag publishes to `latest`. The workflow uses npm trusted publishing, so
no npm token is stored in GitHub. One-time setup: publish the first version by hand
(`bun run build`, then `npm publish --access public` from `apps/cli`), then add a trusted
publisher on npmjs.com (package settings: GitHub Actions, `victor-teles/azdiffs`, workflow
`release.yml`, direct `npm publish` allowed) and push a release tag within 2 days.
