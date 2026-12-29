# Sign-in and security

How azdiffs signs in to Azure DevOps, what it stores on your computer, and how the local
server protects the credential.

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
write** to comment, vote, edit and complete (**Code: Read** is enough for read-only use;
**Work Items: Read & write** optionally shows work item titles and lets you link work
items, and **Work Items: Read** only shows the titles). With a PAT, a refused write may
mean the token lacks Code: Read & write, or Work Items: Read & write for a work item link. Remove it with `npx azdiffs config --remove <org>`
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
directly. The local server hands out the token, and it sees repository content only when you
ask for an AI result ([below](#what-the-ai-buttons-send)).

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

## What the AI buttons send

**Analyze changes** and **Summarize changes** on the Overview are the only actions that give
code to the local server and to an AI provider. One click sends one request:

1. The page sends the latest update's diff, the names of the repository and the branches, the
   pull request's title and description, and the paths of the files it left out to
   `POST /api/ai/summary` on the loopback server. The same checks protect this endpoint as
   the token endpoint above. For **Analyze changes** the diff also holds the unchanged code of the
   changed files: the whole file when it fits, else up to 40 lines around each change.
2. The server starts the AI tool you picked (Claude Code or GitHub Copilot CLI) in an empty
   temporary folder, with no tools of its own: it cannot run commands, read files, browse or
   reach an MCP server. Claude Code runs in its safe mode, so your own `CLAUDE.md` files and
   hooks neither change the answer nor receive the diff.
3. The tool sends that text to its provider (Anthropic or GitHub) with the account it is
   signed in to. The provider's terms apply to it.

The page can also name a model. The server accepts only the ones on its own list and passes the
choice to the tool as one argument.

The server stops the tool after 5 minutes for **Analyze changes** and after 3 for **Summarize
changes**.

The server never adds the Azure DevOps credential, comments, work items or images. The pull
request's text is marked as data in the prompt, and the page treats the answer as untrusted: it
never renders HTML from it, and in a review it drops every file and line reference that does
not match the diff.

A summary stays in the server's memory until azdiffs stops. A review stays in the page's
memory only. azdiffs writes neither to disk. **Comment on the line** starts a comment with a text from the
answer, in which azdiffs disables links, images, mentions and work item references. The tab keeps your
edited text like any other draft. Nothing is posted until you send it.

## What the browser keeps

Besides the launch key, the page keeps your choices in the browser's `localStorage` (the view
options, the language, the AI tool and its model), the Viewed marks, conflict choices you have not saved yet,
and the review point. Drafts of comments and descriptions are in `sessionStorage`, so they end
with the tab. A review point holds an update's number and commit, under a key with the
organization, the repository id, the pull request id and your Azure DevOps user id. It holds no
code and no comment text. To remove it, press **Clear** in **View options**. Clearing the
browser's site data for azdiffs removes everything in this list, the launch key included: start
azdiffs again with `npx azdiffs` after that.

**Copy feedback** puts text on your clipboard when you press **Copy prompt**. It makes no
request. After that, the text is wherever you paste it.
