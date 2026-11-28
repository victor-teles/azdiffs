# Plan 003: Add `azdiffs setup` to save an organization, a default project, and a sign-in method (Azure CLI or PAT)

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short`. Confirm Plan 002 is DONE: the CLI has
> `launch-key.ts`, `token-guard.ts`, `token-endpoint.ts` (`POST /api/token` taking
> `{ organization }` and returning `{ authorization, expiresAt }`), a start-up
> Azure CLI check, and the page-side session keyed by organization.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: HIGH (introduces a long-lived secret stored on disk and a second sign-in path)
- **Depends on**: `.factory/plans/002-azure-devops-connection.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

Until now azdiffs only knows an organization when a pull request URL names it, and
it can only sign in through the Azure CLI. A one-time `npx azdiffs setup` fixes
both: the user names their organization and default project once, and chooses how
to sign in. People whose organization allows Personal Access Tokens, or who have no
Azure CLI, can paste a PAT instead. Saved settings are also what lets
`npx azdiffs` (Plan 004) list the pull requests waiting for review without being
told where to look, using only documented, per-project Azure DevOps endpoints.

## Current state

After Plans 001–002:

- `apps/cli` (published name `azdiffs`; Node ≥ 20; one bundled file, no runtime
  dependencies, no Bun APIs): `args.ts`, `cli.ts`, `server.ts`, `open-browser.ts`,
  `launch-key.ts`, `token-guard.ts`, `token-endpoint.ts`.
- The user's config directory already exists for the launch key:
  `$XDG_CONFIG_HOME/azdiffs/` or `~/.config/azdiffs/` (`%APPDATA%\azdiffs\` on
  Windows), directory mode `0700`, key file mode `0600`.
- `POST /api/token` is guarded (loopback `Host`, matching `Origin`, `same-origin`,
  launch key header). It takes `{ organization }` and returns
  `{ authorization, expiresAt }`. Today there is one credential source: the Azure CLI
  (`getAzCliAccessToken` from `@azdiffs/azure-devops/az-cli`), giving `Bearer …`.
- On start the CLI checks the Azure CLI session and exits 1 with guidance on failure.
- The page (`apps/web/src/features/session/`) keeps the authorization value in
  memory per organization, shows sign-in states, and exposes `useCurrentUser(organization)`.
- `packages/azure-devops`: transport with an origin allow-list (`dev.azure.com`,
  `app.vssps.visualstudio.com`), `getAuthenticatedUser`, `getProfile`,
  `listOrganizations`, `getPullRequest`, `parsePullRequestUrl`, `toAppPath`.

### Decisions already made (do not reopen)

- **Two sign-in methods, chosen per organization in setup**: Azure CLI (the
  default and the recommendation) or a PAT.
- **Where the PAT is stored**: a user-only file in the config directory. The OS
  keychain is a possible later improvement, not part of this plan.
- **Settings are per organization**, with one default organization. Azure DevOps
  PATs are organization-scoped (Microsoft is retiring global PATs), so a PAT always belongs to one organization.

### Azure DevOps facts

- **PAT header**: `Authorization: Basic <base64 of ":" + PAT>` (empty user name).
- **PAT shape**: 84 characters, with the fixed signature `AZDO` at positions 76–80.
  Use this only for a friendly "this does not look like a PAT" warning, never to reject.
- **PAT scopes the product needs**: `Code: Read & write` (`vso.code_write`) for
  commenting, voting and completing; `Code: Read` (`vso.code`) is enough for
  read-only use; `Work Items: Read` (`vso.work`) optionally adds work item titles.
- PATs are created at `https://dev.azure.com/{organization}/_usersSettings/tokens`.
  They expire on a date set at creation; tenant administrators can shorten or disable them.
- Microsoft says the Profile and Organizations APIs need Entra tokens. With a PAT,
  do not call `profiles/me` or `accounts`; identify the user with `connectionData`.
- **Validating any credential**: `GET https://dev.azure.com/{organization}/_apis/connectionData?api-version=7.1-preview.1`
  must return a non-anonymous `authenticatedUser`, and one authenticated read must
  succeed. Use the projects list for the second check, since setup needs it anyway.
- **Projects**: `GET https://dev.azure.com/{organization}/_apis/projects?$top=&continuationToken=&api-version=7.1`
  → items with `id`, `name`, `state`; the next page token arrives in the
  `x-ms-continuationtoken` response header. Confirm on
  https://learn.microsoft.com/en-us/rest/api/azure/devops/core/projects/list .
- An expired or revoked PAT may produce `203` with an HTML page instead of `401`;
  the transport already maps that to `unauthorized`.
- Organization names: letters, digits and hyphens, starting with a letter or digit, up to 50 characters.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Package check | `bun run pack:check` | passes |
| Run setup from the build | `bun run build && bun run start -- setup` | the wizard runs in the terminal |

## CLI contract after this plan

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

**Interactive wizard** (`azdiffs setup` in a terminal). Flags prefill and skip their step.

1. **Organization.** Text input, prefilled with the current default. Accepts a
   name or either URL form and stores the name.
2. **Sign-in method.** Select:
   `Azure CLI (uses your "az login" session; nothing is stored)` — first and preselected —
   or `Personal Access Token (stored on this computer)`.
   - Azure CLI: request a token. On failure show the same guidance as start-up
     (`az` not found / not logged in) and offer Retry or Back.
   - PAT: print the token page URL for the organization and the scopes above, then
     read the token with echo off. Never show it again.
3. **Verify.** Validate as described under "Azure DevOps facts". On success print
   `Signed in to {organization} as {display name}`. On failure explain and return to step 2:
   - Azure CLI, organization refused: offer to enter a tenant (GUID or domain) and retry.
   - PAT refused: `That token was not accepted. Check that it belongs to {organization}, has not expired, and includes Code (Read).`
4. **Default project.** Select from the organization's projects with type-to-filter;
   first entry `All projects`. Preselect the saved one.
5. **Save**, then print what was saved, where, and the next step (`npx azdiffs`).
   If other organizations are already saved, ask whether this one becomes the default (yes by default).

Ctrl+C at any step exits without saving anything.

**Non-interactive** (stdin not a TTY, or every needed value given by flags):
requires `--org` and `--auth`; `--project` or `--all-projects` (default: all projects).
For `--auth pat` the token is read from the `AZDIFFS_PAT` environment variable.
A token is never accepted as a command-line argument. Missing input → one line
naming what is missing, exit 2. Validation failure → exit 1, nothing saved.

**How other commands use the settings**

| Situation | Behavior |
|---|---|
| `azdiffs <url>`, organization is saved | Use that organization's sign-in method |
| `azdiffs <url>`, organization not saved | Try the Azure CLI (as before this plan). If that fails: `No sign-in for {organization}. Run: npx azdiffs setup --org {organization}` and exit 1 |
| `azdiffs` (no URL), nothing saved, interactive terminal | Run the wizard, then continue |
| `azdiffs` (no URL), nothing saved, not interactive | `Run: npx azdiffs setup` and exit 1 |
| Start-up check | Runs for the organization about to be opened, using its method. A saved PAT is validated with one `connectionData` call |

## Saved files

Both in the config directory, both written atomically (write a temporary file in
the same directory, then rename), both mode `0600`:

`config.json` — safe to print:

```json
{
  "version": 1,
  "defaultOrganization": "contoso",
  "organizations": {
    "contoso": { "project": "Payments", "auth": { "method": "azure-cli", "tenant": null } },
    "fabrikam": { "project": null, "auth": { "method": "pat" } }
  }
}
```

`credentials.json` — never printed, never logged:

```json
{ "version": 1, "pats": { "fabrikam": "<token>" } }
```

Organization keys are stored lower-cased. `project: null` means all projects.
A file that fails schema validation is reported with its path and not overwritten
silently; `azdiffs setup` offers to replace it.

## Implementation rules relevant to this plan

**Secrets**

- The PAT appears in exactly these places: the `AZDIFFS_PAT` environment variable
  or the hidden prompt (input), `credentials.json`, process memory, the
  `authorization` value returned by `POST /api/token`, and the `Authorization`
  header to `https://dev.azure.com`. Nowhere else: not `config.json`, stdout,
  stderr, error messages, `azdiffs config` output, the URL, browser storage, or cookies.
- The PAT is sent only to `https://dev.azure.com`. Never to `app.vssps.visualstudio.com`.
- Hidden input must not echo, must not land in terminal scroll-back, and must restore
  the terminal on every exit path.
- Create files with the restrictive mode at creation time (not create-then-chmod).
  If an existing `credentials.json` or the config directory is readable by group or
  others on POSIX, warn and fix the mode before writing.
- `azdiffs config` shows, per organization: project, method, tenant, and for PAT
  only the word `stored` or `missing`.
- The token endpoint's guard from Plan 002 is unchanged and now protects a
  long-lived secret; do not relax any of its five conditions.
- The `organization` in a token request selects a saved entry or the Azure CLI
  fallback. Validate it against the organization-name rule and never use it to build a command line or a file path.

**Structure**

- One interface for both methods, in the CLI:

  ```ts
  interface CredentialSource {
    method: 'azure-cli' | 'pat'
    getAuthorization(): Promise<{ authorization: string; expiresAt?: number }>
  }
  function credentialSourceFor(organization: string, settings: Settings): CredentialSource
  ```

  The token endpoint, the start-up check, setup's verification, and (later) the
  picker all go through it. No `if (method === 'pat')` outside this module and the setup wizard.
- Settings are read and written by one module (`settings.ts`) that owns paths,
  schema validation, atomic writes, and modes. Everything else receives a `Settings` value.
- Prompts are small reusable units in `apps/cli/src/prompts/`, each taking injected
  input and output streams: `promptText`, `promptSecret`, `promptSelect` (arrow keys,
  type-to-filter, scrolling window). Plan 004's pull request picker is built on
  `promptSelect`, so keep its row rendering replaceable.
- The published CLI stays one bundled file with no runtime dependencies. A prompt
  library is acceptable only if it bundles and `pack:check` passes; hand-written
  prompts on `node:readline` are equally acceptable.
- Text from Azure DevOps (project names, display names) is untrusted terminal
  input: strip control characters and escape sequences before printing.
- Client additions (`listProjects`, PAT authorization helper) live in
  `packages/azure-devops` and are parsed at the boundary like everything else.
- The page must not branch on method for requests. It may read `method` from the
  token response only to label the top bar and choose the right sign-in message.

## Scope

**In scope**:
- `apps/cli/src/`: `settings.ts`, `credentials.ts` (the `CredentialSource` implementations),
  `prompts/**`, `setup.ts` (wizard and non-interactive path), `config-command.ts`,
  `args.ts` (subcommands and flags), changes to `token-endpoint.ts`, `cli.ts`, tests
- `packages/azure-devops/src/`: `projects.ts` (`listProjects`), `auth.ts` (`patAuthorization`), tests
- `apps/web/src/features/session/`: read `method`; top bar label (`via Azure CLI` / `via PAT`);
  PAT-specific message for `unauthorized` (`Your token expired or was revoked. Run: npx azdiffs setup`);
  skip `getProfile`/`listOrganizations` when the method is PAT
- `apps/web/e2e/**`: a PAT-configured scenario
- `README.md` (setup section, where files live, the security trade-off of a stored PAT)
- `.factory/plans/README.md` (status row)

**Out of scope**:
- OS keychain storage. Encrypting `credentials.json`.
- Listing or picking pull requests (Plan 004).
- Creating, rotating, or revoking PATs through the API.
- In-browser Microsoft sign-in. A settings screen in the browser.
- Per-repository settings, multiple default projects.

## Git workflow

- Branch `factory/003-setup-and-saved-settings` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push, open a pull request, or publish unless instructed.

## Steps

### Step 1: Settings and credential sources

`settings.ts` (load, validate, save, remove organization), `credentials.ts`
(`azureCliSource`, `patSource`, `credentialSourceFor`), `patAuthorization`,
`listProjects`. Switch `token-endpoint.ts` and the start-up check to `credentialSourceFor`.

### Step 2: Prompts

`promptText`, `promptSecret`, `promptSelect`, with terminal restoration on every exit path.

### Step 3: Setup wizard, non-interactive setup, `config`

Implement to the contract, including the first-run hook for `azdiffs` with no
URL (after setup it prints `Setup complete. Run: npx azdiffs` until Plan 004 gives
the no-URL path its picker; keep that hand-off in one place).

### Step 4: Page changes

Label, PAT message, and skipping Entra-only calls for PAT.

### Step 5: Verification

Automated tests are the main evidence. Then, on the operator's machine: run
`azdiffs setup` with the Azure CLI method against the real organization and open a
pull request. A live PAT check needs an organization that allows PATs and a token
the operator supplies through `AZDIFFS_PAT`; the owner's organization disables
PATs, so report the live PAT check as NOT RUN unless the operator provides both.

## Test plan

Unit:
- `settings`: round trip; atomic write leaves the old file intact when the write
  fails; file and directory modes on POSIX; lower-cased keys; malformed file reported
  and not overwritten; removing an organization deletes its PAT and fixes the default.
- `credentialSourceFor`: saved Azure CLI entry (with tenant) → `Bearer`; saved PAT
  entry → the exact `Basic` value for a known fake token; unknown organization →
  Azure CLI; PAT method with no stored token → a clear error, no fallback to another organization's token.
- `patAuthorization`: exact header for a fake token.
- Prompts with fake streams: text entry and editing; secret entry produces no echo
  in the output stream; select moves, filters, scrolls; Ctrl+C rejects; raw mode off on every path.
- Setup, with injected prompts, `fetch`, and `az` runner: happy path for each
  method; Azure CLI organization refused → tenant → success; PAT refused → back to
  method choice; Ctrl+C at each step saves nothing; second organization keeps the first.
- Non-interactive setup: all flags; missing `--org`; `--auth pat` without
  `AZDIFFS_PAT`; a token passed as an argument is not accepted (no such flag exists).
- `config` output for mixed organizations contains no token and no part of one.
- Start-up behavior table: each row.
- Token endpoint: returns `Basic …` for a PAT organization and `Bearer …` for an
  Azure CLI organization; the guard cases from Plan 002 still pass.
- Control characters in a project name are stripped in the select list.

Browser (`bun run e2e`):
- E2E server started with a temporary config directory containing a PAT
  organization: opening a pull request sends `Basic` to `dev.azure.com`, the top bar
  says `via PAT`, and no request goes to `app.vssps.visualstudio.com`.
- Azure DevOps answers `203` for that organization → the PAT expired message.
- After the flow, browser storage and cookies do not contain the fake PAT.
- The Azure CLI scenarios from Plan 002 still pass.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] `azdiffs setup` saves an organization, default project and method, verifying sign-in before saving
- [ ] `azdiffs <url>` uses the saved method for a saved organization and still works with no setup when the Azure CLI is signed in
- [ ] A PAT is accepted only through the hidden prompt or `AZDIFFS_PAT`, stored only in `credentials.json` (`0600`), and absent from every output, log, URL, and browser store
- [ ] `azdiffs config` prints settings without secrets; `azdiffs config --remove <org>` deletes the organization and its token
- [ ] No method branching outside `credentials.ts` and the setup wizard (`grep -rn "'pat'" apps/cli/src` reviewed)
- [ ] Live Azure CLI setup run on the operator's machine, or reported NOT RUN; live PAT check reported as run or NOT RUN
- [ ] `.factory/plans/README.md` row for 003 updated

## STOP conditions

Pause and report when:

- Hidden input cannot be made reliable on a supported platform without a runtime
  dependency that breaks the single-file bundle. Do not fall back to echoing the token.
- File permissions cannot be restricted on a platform in a way that keeps other
  local users from reading `credentials.json`. Report the platform; whether to
  disable the PAT method there is an owner decision.
- Supporting PAT would require weakening the token endpoint's guard or sending the
  PAT to any host other than `dev.azure.com`.

## Maintenance notes

- A stored PAT is a long-lived secret in a plain file, comparable to `~/.npmrc` or
  the Azure CLI's own token cache. The README must say so and recommend the Azure CLI method.
- On Windows, POSIX modes do not apply; the files rely on the user profile's access control.
- Plan 004 builds its picker on `promptSelect` and reads organizations and default
  projects from `Settings`. Plan 008's browser inbox reads the same settings through a small read-only endpoint it adds.
- Permission messages in later plans should account for both methods: with a PAT, a
  `forbidden` write may mean the token lacks `Code: Read & write`.
- Reviewer focus: every place the PAT flows; file modes and atomic writes; terminal
  restoration; that an unknown organization never receives another organization's token.
- Deferred: OS keychain, PAT expiry reminders, a browser settings screen, importing
  defaults from `az devops configure`.

### Executor notes (2026-11-27)

**Verification**: `bun run typecheck`, `lint`, `test` (CLI 167, package 93, web 5),
`build`, `e2e` (23, including `e2e/pat.spec.ts`), `pack:check` all exit 0. The wizard was
also driven in a real pseudo-terminal (`expect`) against a fake Azure DevOps preload and
a temporary `XDG_CONFIG_HOME`: the PAT never appeared in the terminal log, a display name
and a project name with escape sequences were printed clean, and both files were `0600`
in a `0700` directory. **Live Azure CLI setup run and live PAT check: NOT RUN** (left to
the coordinator; no real Azure DevOps call was made).

**Contracts for later plans**

- `Settings` (`apps/cli/src/settings.ts`): `{ defaultOrganization: string | null;
  organizations: ReadonlyMap<string, OrganizationSettings>; tokens: StoredTokens }`, keys
  lower-cased. `OrganizationSettings = { project: string | null; auth: { method: 'azure-cli';
  tenant: string | null } | { method: 'pat' } }`. `StoredTokens` keeps tokens in private
  fields (`toJSON`/`inspect` print `[redacted]`); `get(org)` returns only that organization's
  token. Helpers: `findOrganization`, `withOrganization(settings, org, entry, { token, makeDefault })`
  (`token: null` deletes a stored one), `withoutOrganization`, `parseOrganizationInput`,
  `isValidOrganizationName`. I/O: `createSettingsStore(dir)` → `{ load({ replaceInvalid? }),
  save(settings) → warnings, permissionWarnings(), configPath, credentialsPath }`;
  `load` throws `SettingsFileError { path, reason }` for an invalid file.
- Credentials (`apps/cli/src/credentials.ts`): `createCredentials({ getAzCliToken,
  tenantOverride?, fallbackTenant? })` → `{ credentialSourceFor(organization: string | null,
  settings): AzureCliSource | PatSource }` (one Azure CLI token cache per tenant; the plan's
  two-argument signature lives on this object because the Azure CLI source needs its
  runner). Every source has `method` and `getAuthorization(): Promise<{ authorization,
  expiresAt: number | null }>`; `AzureCliSource` adds `tenant` and `getToken()`. Tenant
  precedence: `--tenant` > saved tenant > `AZDIFFS_TENANT` > the Azure CLI's current one.
  Unknown organization → Azure CLI. `null` (account level) → Azure CLI, except when every
  saved organization uses a PAT: then it fails with `CredentialError('account-unavailable')`.
  PAT method without a stored token → `CredentialError('pat-missing')`, never another
  token. `checkSignIn(source, …)` is the start-up check (PAT: one `connectionData` call).
  The token endpoint answers `503 { error }` with `not-installed | not-logged-in | timeout |
  failed | pat-missing | account-unavailable`.
- `CredentialSourceFor` in `token-endpoint.ts` may return a promise. `run.ts` reloads the
  settings on every token request (last good settings on a read error), so a running
  server picks up a new `azdiffs setup`.
- Prompts (`apps/cli/src/prompts/`): `promptText(io, { message, initial?, validate? })`,
  `promptSecret(io, { message, validate? })` (no echo at all; refuses without a TTY),
  `promptSelect<T>(io, { message, items: SelectItem<T>[], initial?: number | (value) => boolean,
  filter?, pageSize? = 10, renderRow?(item, { active, width }), matches?(item, query),
  footer?, summary? })`. `SelectItem = { value, label, hint?, pinned? }`; `pinned` items
  stay visible whatever the filter (use it for "Open azdiffs in the browser"). Up/Down,
  PageUp/PageDown, Home/End move; typing filters only with `filter: true` (letters never
  move); after a filter change the first non-pinned match is active; Enter picks; Esc and
  Ctrl+C reject with `PromptCancelledError { reason: 'escape' | 'ctrl-c' | 'closed' }`.
  Raw mode, listeners, pause and cursor are restored on every path in `interact()`
  (`terminal.ts`), which also re-renders on output `resize`. No separator row yet:
  Plan 004 adds it. `io = { input, output }` (`PromptInput`/`PromptOutput`); tests use
  `src/testing/fake-terminal.ts` (each `resume()` delivers the next scripted answer).
  `terminalPrompts(io)` binds them into the `Prompts` object setup takes.
- **No-URL hand-off**: `afterFirstRunSetup()` in `apps/cli/src/run.ts` prints
  `Setup complete. Run: npx azdiffs`; Plan 004 replaces it with the picker. With saved
  settings and no URL, `azdiffs` opens the home page and checks the default organization.
  Interactive = `process.stdin.isTTY && process.stdout.isTTY` (`main.ts`, `RunDependencies.terminal`).

**Adaptations**

- The transport (`packages/azure-devops/src/client.ts`) refuses to send a `Basic`
  credential to any origin other than `https://dev.azure.com`, so the PAT cannot reach
  `app.vssps.visualstudio.com` even by mistake.
- The page skips the profile lookup for a PAT organization by showing its own refusal
  message (`Your token expired or was revoked. Run: npx azdiffs setup`) instead of "No
  access … Signed in as"; the home page hides `account-unavailable`. The sign-in help
  popover explains `npx azdiffs config --remove <org>` for PAT organizations.
- Setup exit codes: saved 0, missing input 2, verification failure 1, Ctrl+C 130
  (`Setup cancelled. Nothing was saved.`). Non-interactive setup makes the organization the
  default. Interactive setup reads `AZDIFFS_PAT` instead of prompting when it is set.
  Switching an organization from PAT to Azure CLI deletes its stored token.
- `azdiffs` with no URL and nothing saved, not in a terminal, now exits 1 with
  `Run: npx azdiffs setup`; `pack:check` and the e2e servers write a `config.json` into
  their temporary config directory. A PAT e2e server is started with
  `node --import e2e/support/fake-azure-devops-fetch.mjs`, which answers the CLI's own
  start-up `connectionData` call so nothing reaches the network.
- Input typed between prompts (while setup waits on the network) is echoed by the
  terminal's cooked mode; the hidden prompt itself never echoes.

