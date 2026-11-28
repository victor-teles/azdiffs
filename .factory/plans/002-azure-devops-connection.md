# Plan 002: Sign in through the Azure CLI and open a pull request from `npx azdiffs <url>`

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and confirm the layout from Plan 001
> exists (`apps/web`, `apps/cli`, `packages/azure-devops`, the root scripts including
> `pack:check`). Reconcile routine drift; pause if Plan 001 is not DONE.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: HIGH (a local endpoint hands out an organization access token; it must be unreachable for other websites and other local users)
- **Depends on**: `.factory/plans/001-monorepo-foundation.md`
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

The owner's Azure DevOps organization has Personal Access Tokens disabled, so
azdiffs authenticates with a Microsoft Entra access token taken from the Azure CLI
session on the user's machine (`az login`). There is nothing to create, paste, or
rotate: `npx azdiffs <pull request URL>` starts the local server, the server asks
`az` for a token, and the page calls Azure DevOps directly with it. This plan
builds that sign-in path, the typed REST client, and the routes that mirror Azure
DevOps URLs, ending with a real pull request's title on screen.

## Current state

After Plan 001:

- `packages/azure-devops/src/url.ts` exports `PullRequestRef`,
  `parsePullRequestUrl(input)`, `toAppPath(ref)`.
- `apps/web` is a Vite + React single-page app with TanStack Router (file routes)
  and TanStack Query, built to static files. `vite.config.ts` proxies `/api` to the CLI server in development.
- `apps/cli` (published name `azdiffs`, Node ≥ 20, no Bun APIs) has `args.ts`,
  `server.ts` (`/api/health`, static files, single-page fallback, security
  headers, bound to `127.0.0.1`), `static.ts`, `open-browser.ts`, `cli.ts`
  (single-instance reuse through `/api/health`). Canonical origin `http://127.0.0.1:4747`.
- Playwright runs against the built CLI. `bun run pack:check` exercises the packed tarball.
- Root commands: `bun run typecheck | lint | test | build | start | e2e | pack:check | dev`.

### Decisions already made (do not reopen)

- **Auth in this plan**: Microsoft Entra access token from the Azure CLI (the
  owner's organization disables PATs). Plan 003 adds a second method, a stored PAT,
  chosen per organization. To keep that addition small, this plan already (a) asks
  for credentials per organization and (b) passes around a ready `Authorization`
  header value rather than a bare token. Every request gets its header from one injected function.
- **Data path**: browser → Azure DevOps directly. The local server only mints
  tokens; it does not proxy Azure DevOps and never sees repository content.
- **Token lifetime in the page**: memory only. Never browser storage, cookies, or URLs.

### Azure CLI facts

- Command: `az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --output json`
  (`499b84ac-1321-427f-aa17-267ca6975798` is the Azure DevOps resource id). Optional `--tenant <tenant>`.
- Output JSON: `accessToken`, `tokenType` (`Bearer`), `tenant`, `expiresOn`
  (local time string, for example `2026-11-26 15:04:05.000000`), and on current CLI
  versions `expires_on` (epoch seconds). Prefer `expires_on`; fall back to parsing `expiresOn` as local time.
- Tokens last roughly one hour. `az` returns a cached token until it nears expiry, so calling it again is how to refresh.
- Failure modes to distinguish: executable not found; not logged in (non-zero exit,
  stderr asks to run `az login`); logged in to a tenant that does not back the
  organization (a token is issued but Azure DevOps rejects it); any other non-zero exit.
- Accounts with no Azure subscription sign in with `az login --allow-no-subscriptions`.
- On Windows the executable is `az.cmd`.
- Microsoft states Entra tokens are opaque: do not decode the token to read claims.

### Azure DevOps facts

Verified from Microsoft Learn (REST 7.1) unless marked otherwise.

- **Base URL**: `https://dev.azure.com/{organization}/{project}/_apis/...` with
  `api-version=7.1`. Legacy `{org}.visualstudio.com` organizations are reachable
  through the same `dev.azure.com/{org}` base.
- **Header**: `Authorization: Bearer <accessToken>`.
- **CORS** — verified by live preflight on 2026-11-26, not stated in docs:
  `OPTIONS` on `dev.azure.com/{org}/_apis/...` and on
  `app.vssps.visualstudio.com/_apis/...` with a foreign `Origin` (including a
  `localhost` origin) returns `access-control-allow-origin: *`,
  `access-control-allow-methods: OPTIONS,GET,POST,PATCH,PUT,DELETE`, and allows the
  `authorization` and `content-type` headers. `access-control-expose-headers` lists
  `ActivityId, X-TFS-Session, X-MS-ContinuationToken, X-VSS-GlobalMessage, ETag,
  WWW-Authenticate` and a few re-auth headers. **`Retry-After` and `X-RateLimit-*`
  are not exposed**, so browser code cannot read them.
- **Get pull request by id**:
  `GET https://dev.azure.com/{organization}/{project}/_apis/git/pullrequests/{pullRequestId}?api-version=7.1`
  (no repository id needed). Response `GitPullRequest` includes
  `pullRequestId`, `title`, `description`, `status` (`active | abandoned | completed`),
  `isDraft`, `createdBy`, `creationDate`, `closedDate`, `sourceRefName`,
  `targetRefName`, `mergeStatus` (`notSet | queued | conflicts | succeeded | rejectedByPolicy | failure`),
  `lastMergeSourceCommit`, `lastMergeTargetCommit`, `lastMergeCommit`, `reviewers[]`,
  `labels`, `repository { id, name, project { id, name } }`, `supportsIterations`.
- **Current user in an organization** — undocumented but long-standing; confirm live:
  `GET https://dev.azure.com/{organization}/_apis/connectionData?api-version=7.1-preview.1`
  returns `authenticatedUser { id, providerDisplayName, properties.Account.$value }`.
  It is believed to answer `200` for anonymous callers too, with an anonymous
  identity, so a `200` alone does not prove the token works; reject the anonymous identity.
  The `id` is what later plans use as reviewer id and creator id.
- **Profile** (documented; Microsoft says it needs an Entra token, which this tool has):
  `GET https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1`
  → `id`, `displayName`, `emailAddress`.
- **Organizations of the signed-in user** (same note):
  `GET https://app.vssps.visualstudio.com/_apis/accounts?memberId={profile id}&api-version=7.1`
  → items with `accountName`, `accountId`.
- **Rejected-token quirk** (long-standing behavior, confirm live): Azure DevOps may
  answer `203 Non-Authoritative Information` with an HTML sign-in page instead of
  `401`. Treat `203`, or any non-JSON body where JSON was requested, as "unauthorized".
- **Rate limits**: 200 TSTUs per identity per sliding 5 minutes. Throttled requests
  are delayed, then rejected with `429`. Since `Retry-After` is not readable from the
  browser, back off exponentially with jitter (cap 30 s).
- The token carries the user's own permissions. There are no scopes to pick; what
  the user may do is decided by Azure DevOps permissions.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Develop | `bun run dev` | interface and local server running |
| Run the built tool | `bun run build && bun run start -- <pull request URL>` | browser opens on the pull request |
| Package check | `bun run pack:check` | passes |
| Live check (uses the operator's `az login`) | `AZDO_PR_URL=… bun run --filter @azdiffs/azure-devops live-check` | prints a redacted report, exit 0 |

## The trust model, stated once

Three secrets exist; keep them apart.

| Secret | Lives in | Purpose |
|---|---|---|
| Azure CLI session | the user's `az` profile, untouched by azdiffs | lets `az` issue tokens |
| Access token (about 1 hour) | server process memory and page memory | calls Azure DevOps |
| Launch key (random, per user, long-lived) | a file readable only by the user, and the browser's `localStorage` for the azdiffs origin | proves a request to the token endpoint comes from a browser the user launched through the CLI |

Why the launch key exists: the server listens on a loopback port. Other websites
open in the user's browser can send requests to it, and on a shared machine other
local users can connect to it. Header checks stop the first group but not the
second. The launch key is delivered only by the CLI (in the URL fragment of the page
it opens), so only someone who can run the CLI as this user, or read this user's
files, holds it.

## Implementation rules relevant to this plan

**The token endpoint (`POST /api/token`) — the most sensitive code in the product**

It returns a token only when all of these hold; otherwise `403` with an empty body:

1. Method is `POST`.
2. The `Host` header's hostname is `127.0.0.1`, `localhost`, or `[::1]`
   (defeats DNS rebinding, where an attacker's domain resolves to the loopback address).
3. `Origin`, when present, has the same host and port as the `Host` header.
4. `Sec-Fetch-Site`, when present, is `same-origin`.
5. The `X-Azdiffs-Key` header equals the launch key, compared in constant time.

The response has `Cache-Control: no-store` and no CORS headers. The custom header
also forces a preflight for any cross-origin caller, which the server never answers.
Put the checks in one pure function `(method, headers, launchKey) → allowed` with its own tests.

**Launch key**

- 32 random bytes from `node:crypto`, base64url. Created on first run and stored in
  the user's config directory (`$XDG_CONFIG_HOME/azdiffs/` or `~/.config/azdiffs/`;
  `%APPDATA%\azdiffs\` on Windows), directory mode `0700`, file mode `0600`. Reused on later runs.
- The CLI opens `http://127.0.0.1:<port>/<path>#key=<launch key>`. Fragments are not
  sent to servers or in `Referer`.
- On boot the page reads `#key=`, stores it in `localStorage`, and removes the
  fragment with `history.replaceState` before rendering anything else.
- With `--no-open`, the CLI prints the URL including the fragment.
- If the page has no key, or the server answers `403`, the page shows the
  "Open from your terminal" state (see Step 6). A second `npx azdiffs` invocation
  reuses the running server and opens the browser with the key, which repairs it.

**Access token**

- Sent only to `https://dev.azure.com` and `https://app.vssps.visualstudio.com`.
  The transport refuses any other origin.
- Never written anywhere: not to disk, browser storage, cookies, URLs, logs, error
  messages, thrown values, or router/query state that could be serialized. The
  server keeps it in process memory; the page keeps it in a module-level variable.
- Never printed by the CLI, including in verbose or error output.

**Running `az`**

- No shell, fixed argument list, 30 s timeout. Nothing from an HTTP request reaches
  the command line. The tenant comes only from the CLI flag `--tenant` (validated as
  a GUID or a domain name) or the `AZDIFFS_TENANT` environment variable; the
  executable can be overridden with `AZDIFFS_AZ_PATH`.

**Page hardening**

- Never render Azure DevOps content with `dangerouslySetInnerHTML`. A script
  injection in the page could call the token endpoint.
- The server sends a Content Security Policy header on every HTML response:
  `default-src 'self'`; `script-src 'self'`; `style-src 'self' 'unsafe-inline'`
  (the diff engine injects styles into shadow roots; tighten if it proves unnecessary);
  `connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com`;
  `img-src 'self' data: blob:`; `worker-src 'self' blob:`; `object-src 'none'`;
  `base-uri 'none'`; `frame-ancestors 'none'`; `form-action 'none'`.
- No third-party scripts, fonts, or analytics. Fixtures and docs use obviously fake tokens.

**Code quality**

- Parse at the boundary: validate every response (Azure DevOps and `az` output)
  with a schema library (valibot or zod, executor's choice, used consistently) and
  convert to the package's own domain types. Azure DevOps docs disagree with
  themselves about list envelopes (`{ value, count }` vs bare arrays), so accept
  both in one helper. Strip `refs/heads/` once, at the boundary.
- One error type for REST callers:
  `AzureDevOpsError { kind: 'unauthorized' | 'forbidden' | 'not-found' | 'rate-limited' | 'network' | 'unexpected'; status?: number; message: string }`.
  One for the CLI: `AzCliError { kind: 'not-installed' | 'not-logged-in' | 'timeout' | 'failed'; message: string }`
  (messages never contain token material).
- Encode every path segment with `encodeURIComponent`; project and repository
  names may contain spaces and non-ASCII characters.
- The REST client stays pure TypeScript: no React, no storage, no `window`, `fetch`
  injectable. The Azure CLI module is Node-only and is exposed through a separate
  package entry (`@azdiffs/azure-devops/az-cli`) so browser code cannot import
  `node:child_process` by accident. Its process runner is injectable for tests.
- The CLI bundle still runs under plain Node with no runtime dependencies (`pack:check` must keep passing).
- Server state in the page lives in TanStack Query. Effects only synchronize with external systems.
- Feature code lives in `apps/web/src/features/<feature>/`. No generic `utils` dumping ground.

## Scope

**In scope**:
- `packages/azure-devops/src/`: `client.ts` (transport), `errors.ts`,
  `identity.ts` (`getAuthenticatedUser`, `getProfile`, `listOrganizations`),
  `pull-requests.ts` (`getPullRequest`), schemas/types, `index.ts`, tests
- `packages/azure-devops/src/az-cli/` (`getAzCliAccessToken`, output parsing, errors) and the `./az-cli` package export
- `packages/azure-devops/scripts/live-check.ts`, `package.json` (script, schema dependency)
- `apps/cli/src/`: `launch-key.ts`, `token-guard.ts`, `token-endpoint.ts` (cache + `az`),
  CSP header, `--tenant` flag, start-up sign-in check, URL fragment on open, tests
- `apps/web/src/features/session/**`: launch key intake, in-memory token holder,
  `getAuthorization`, sign-in state UI, `useCurrentUser(organization)`
- `apps/web/src/lib/azure-devops.ts` (builds a client for an organization)
- `apps/web/src/routes/**`: home, pull request route(s)
- `apps/web/e2e/**` (fake `az`, fixtures, mock helper, specs)
- `.factory/plans/README.md` (status row)

**Out of scope**:
- Diffs, file lists, threads (Plan 005). Writing anything to Azure DevOps (Plan 006).
- PAT sign-in, saved settings, and `azdiffs setup` (Plan 003). In-browser Microsoft sign-in (MSAL). Hosting the interface anywhere.
- Proxying Azure DevOps through the local server. Azure DevOps Server (on-premises).
- Running `az login` on the user's behalf. Publishing to npm.

## Git workflow

- Branch `factory/002-azure-devops-connection` or `main`, as the operator prefers.
- Commit only if asked; Conventional Commits style. Do not push, open a pull request, or publish unless instructed.

## Steps

### Step 1: Transport and errors

```ts
export interface AzureDevOpsClientOptions {
  organization: string
  getAuthorization: () => string | Promise<string>   // full header value
  fetch?: typeof fetch
}
export function createAzureDevOpsClient(options: AzureDevOpsClientOptions): AzureDevOpsClient
```

The transport owns: base URLs (organization base and the `app.vssps` base),
`api-version` (default `7.1`, overridable per call), query encoding (including
dotted and `$`-prefixed parameter names such as `searchCriteria.status` and `$top`),
JSON and binary response modes, `AbortSignal` pass-through, error mapping, the
`203`/HTML rule, the origin allow-list, and retry with exponential backoff + jitter
for `429` and network failures on **GET only** (max 3 attempts).

### Step 2: Azure CLI token module

`getAzCliAccessToken({ tenant?, run?, now? })` → `{ accessToken, expiresAt /* epoch ms */, tenantId }`.
Parses both expiry formats and maps the failure modes to `AzCliError`.

### Step 3: Launch key, guard, and token endpoint in the CLI

- `launch-key.ts`: read or create the key file with the modes above.
- `token-guard.ts`: the pure check.
- `token-endpoint.ts`: `POST /api/token` with JSON body `{ organization }` →
  `{ authorization, expiresAt, method }`, where `authorization` is the full header
  value (`Bearer …`) and `method` is `"azure-cli"`. The organization is validated
  (letters, digits, hyphens; starts with a letter or digit; at most 50 characters;
  otherwise `400`) and is otherwise unused in this plan. Tokens come from a
  process-memory cache, calling `az` when the cache is empty or within 5 minutes of
  expiry; concurrent requests share one `az` invocation. `az` failures map to
  `{ error: 'not-installed' | 'not-logged-in' | 'timeout' | 'failed' }` with status `503`
  (only after the guard has passed).
- Add the CSP header to HTML responses.

### Step 4: CLI start-up behavior

Extend the contract from Plan 001:

```
azdiffs [pull-request-url] [options]
      --tenant <tenant>   Microsoft Entra tenant (GUID or domain) to request the token for
```

- Before starting the server, request a token once. On failure print the matching
  guidance and exit 1 without starting:

  | Failure | Message (stderr) |
  |---|---|
  | `not-installed` | `Azure CLI not found. Install it (https://aka.ms/azure-cli), then run: az login` |
  | `not-logged-in` | `Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)` |
  | `timeout` / `failed` | one line with `az`'s error text |

- On success print `Signed in via Azure CLI (tenant <tenantId>)` and continue.
- When reusing a running instance, skip the check and open the browser with the key.

### Step 5: Page-side session, identity, and pull request read

- Token holder, keyed by organization: `getAuthorization(organization)` returns the
  header value, calling `POST /api/token` with the launch key when it has none for
  that organization or the value is within 5 minutes of expiry; concurrent callers share one request. On an `unauthorized` REST error the
  holder discards its token so the next call fetches a fresh one. Writes are not replayed automatically.
- `getProfile(client)` → `{ id, displayName, emailAddress? }`;
  `listOrganizations(client, profileId)` → organization names;
  `getAuthenticatedUser(client)` → `{ id, displayName, uniqueName? }` from
  `connectionData` (anonymous identity → `unauthorized`);
  `getPullRequest(client, { project, pullRequestId })` → the package's `PullRequest`
  (normalized branches, typed `status` and `mergeStatus`,
  `repository { id, name, projectId, projectName }`, `author`, dates as ISO strings).
- `useCurrentUser(organization)` caches the per-organization user for the session.

### Step 6: Sign-in states, home, and routes

States shown by the app shell, each with a **Try again** button:

| State | What the user sees |
|---|---|
| Signed in | Display name and "via Azure CLI" in the top bar |
| No launch key, or the server refused it | "Open azdiffs from your terminal: `npx azdiffs`" |
| Azure CLI session ended | "Run `az login` in a terminal, then try again." |
| Signed in, organization refused | "Signed in as {name}, but this account cannot access {organization}. If it belongs to another tenant, restart with `npx azdiffs --tenant <tenant>`." |
| Local server not responding | "azdiffs is no longer running. Start it again with `npx azdiffs`." |

Commands are selectable text with a copy button. Signing out is `az logout`; say so
in a small help popover rather than faking a sign-out.

Home `/`: a box to paste a pull request URL (uses `parsePullRequestUrl`, navigates
with `toAppPath`, inline message with an example on invalid input) and the user's
organizations from `listOrganizations`. If that call fails, show the box alone with no error banner.

Routes:

| App path | Meaning |
|---|---|
| `/` | Home |
| `/{org}/{project}/_git/{repo}/pullrequest/{id}` | Pull request |
| `/{org}/_git/{repo}/pullrequest/{id}` | Same, for the project-equals-repository short form |

- **Routing gotcha**: in TanStack Router file naming, a leading underscore marks a
  pathless layout route, so a file or folder named `_git` will not produce a `/_git/`
  URL segment. Check the current "File naming conventions" docs for escaping
  (square-bracket escaping exists for `.`); if a literal leading underscore cannot be
  escaped, define this subtree with virtual file routes
  (`@tanstack/virtual-file-routes`) or code-based routes. The acceptance check is
  the literal URL, not the file layout.
- Route params arrive URL-encoded; decode for display, encode for API calls.
  Validate `id` as a positive integer in the route's param parser.
- The pull request route in this plan renders a minimal page: title, `!id`,
  status (active / draft / completed / abandoned), author, `source → target`
  branches, and an "Open in Azure DevOps" link. Plan 005 replaces the body.
  Loading, not-found (the pull request or project does not exist, or the account
  cannot see it — Azure DevOps does not distinguish), and error states are explicit.

### Step 7: Live check script

`packages/azure-devops/scripts/live-check.ts` obtains a token through the Azure
CLI module (the operator must have run `az login`), reads `AZDO_PR_URL`, runs the
calls from Step 5 against the real service, and prints status codes and the
**shape** of each response (keys and value types, not values). It never prints the
token and never writes to disk. Later plans extend it.

It must answer and print:

1. Does Azure DevOps accept the CLI token for the organization in `AZDO_PR_URL`?
2. What does `connectionData` return for a valid token, and with a deliberately corrupted one?
3. What status and content type does a normal REST call return for a corrupted token (`401`, `203`, other)?
4. Do `profiles/me` and `accounts` succeed with the CLI token?

If `az` is missing or not logged in, mark the live check **NOT RUN** in the
hand-back and continue. Do not run `az login` yourself and do not invent results.

### Step 8: Browser test harness

- **Fake `az`**: an executable script at `apps/web/e2e/support/fake-az` used through
  `AZDIFFS_AZ_PATH`. It prints a fake token JSON, or imitates "not logged in" or a
  generic failure, according to a state file the test writes. This exercises the
  real spawn, parse, cache, and guard code with no test-only branch in product code.
- The e2e server is started with a temporary config directory so a known launch
  key can be placed in it; tests open pages with that `#key=`.
- **Fake Azure DevOps**: `apps/web/e2e/support/mock-azure-devops.ts` uses
  `page.route` for `https://dev.azure.com/**` and `https://app.vssps.visualstudio.com/**`,
  serves JSON fixtures from `apps/web/e2e/fixtures/`, fails the test on any unmocked
  request to those hosts, and asserts every request carried the fake `Bearer` token.
- Fixtures are hand-written, minimal, and contain no real organization, person, or code.

## Test plan

Unit (`bun run test`):
- Transport: every error `kind`; `203` + HTML → `unauthorized`; envelope unwrapping;
  path-segment and query encoding; GET retry/backoff; non-GET never retried;
  requests to an origin outside the allow-list rejected before `fetch` is called.
- Azure CLI module (injected runner): `expires_on` epoch; `expiresOn` local string;
  executable missing; not-logged-in stderr; timeout; malformed JSON; exact argument
  list, with and without tenant; no token text in any error message.
- Token guard: allowed with loopback `Host`, matching `Origin`, `same-origin`, and
  the right key; rejected for a foreign `Host` (rebinding), `Origin` with a different
  port or host, `Sec-Fetch-Site: cross-site`, `GET`, a missing key, a wrong key of equal length.
- Launch key: created with the right file and directory modes; reused on the second
  call; an unreadable or malformed file is replaced, not trusted.
- Token cache and page-side holder with a controlled clock: reuse while fresh,
  refresh inside the 5-minute window, concurrent callers share one fetch, discard on `unauthorized`.
- Tenant flag validation; start-up messages for each `az` failure.
- `getPullRequest` / `getAuthenticatedUser` / `getProfile` / `listOrganizations`:
  fixture → domain type; anonymous identity rejected; malformed payload → `unexpected`.

Browser (`bun run e2e`):
- Open a mirrored pull request path with `#key=`: the fragment disappears from the
  address bar, the top bar shows the display name, the pull request title and branches render.
- Open the same path with no key in a fresh browser context → the "Open azdiffs from your terminal" state.
- Fake `az` switched to "not logged in" while running → the session-ended state;
  switch back, press Try again → the page loads.
- Azure DevOps answers `203` HTML for the organization → the "organization refused" state.
- After any flow, `localStorage`, `sessionStorage`, and cookies do not contain the fake access token.
- From a page served on a different origin (start one in the test), `fetch` to
  `/api/token` cannot obtain a token, with and without the key header.
- A raw request with the correct key but a foreign `Host` header gets `403`.
- Home: pasting a pull request URL navigates to the mirrored route; organizations are listed.
- Deep link with a project name containing a space works.
- A CSP violation or `console.error` fails the run.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` exit 0
- [ ] With `az login` done, `node apps/cli/dist/cli.js <pull request URL>` opens the browser on that pull request showing its title, status, author and branches, with no credential typed anywhere
- [ ] Without `az` or without a session, the command exits 1 with the guidance above and starts no server
- [ ] `POST /api/token` refuses: foreign `Host`, mismatched `Origin`, cross-site, non-`POST`, missing or wrong launch key
- [ ] The launch key file is user-only (`0600` in a `0700` directory on POSIX)
- [ ] The access token is absent from browser storage, cookies, URLs, terminal output, and logs
- [ ] HTML responses carry the CSP above; the diff fixture page from Plan 001 still renders under it
- [ ] Live check run against a real organization, or explicitly reported as NOT RUN with the four open questions still open
- [ ] `.factory/plans/README.md` row for 002 updated

## STOP conditions

Pause and report when:

- The live check shows Azure DevOps rejects the Azure CLI token for the owner's
  organization (for example a conditional access policy). Report the status and
  message; the alternative (in-browser Microsoft sign-in with an app registration)
  is an owner decision.
- The live check shows the browser cannot call Azure DevOps with a bearer token in
  a way the preflight did not predict.
- `connectionData` does not return a usable user id and no other way to identify
  the current user in an organization is found. Plans 006 and 008 need that id.
- Any of the five token-endpoint conditions cannot be enforced. Do not ship a weaker endpoint.
- The CSP breaks the diff engine in a way that only `script-src 'unsafe-inline'` or
  `'unsafe-eval'` would fix. Report which directive and why.

Continue independent in-scope work while waiting. Fixture drift or a renamed
framework option is routine.

## Maintenance notes

- The launch key is deliberately long-lived so bookmarks keep working. Deleting
  the key file rotates it; every browser profile then needs one fresh `npx azdiffs` launch.
- On Windows, file modes do not restrict access the way POSIX modes do; the key
  file relies on the user profile directory's access control. Note this in the README.
- Rate-limit headers are invisible to the browser. If users hit `429` often, the
  fix is fewer requests (caching, batching), not smarter header parsing.
- Reviewer focus: `token-guard.ts` and its tests; every code path that touches the
  access token; the origin allow-list in the transport; the fixed `az` argument
  list; that nothing prints the token; that no fixture contains real data.
- Deferred: avatar images (Azure DevOps avatar URLs need authenticated fetches;
  show initials for now), choosing among several `az` accounts in the UI,
  in-browser Microsoft sign-in. PAT sign-in arrives in Plan 003.

### Executor notes (2026-11-27)

**Live check** (`AZDO_PR_URL=https://skox00.visualstudio.com/teste/_git/teste/pullrequest/32`,
operator's existing `az login`, Azure CLI 2.86.0; read-only GET/OPTIONS only):

1. **Does Azure DevOps accept the CLI token for the organization? No.** `az` issues a
   token (tenant `a012f1b1-…`, ~1 h), but `skox00` refuses it: `401`
   `TF400813: The user '<id>' is not authorized to access this resource.` (with
   `X-TFS-FedAuthRedirect: Suppress`), otherwise `302` to
   `spsprodeus27.vssps.visualstudio.com/_signin`. Unauthenticated responses from the
   organization carry `x-vss-resourcetenant: 00000000-0000-0000-0000-000000000000`,
   which indicates an organization not backed by a Microsoft Entra tenant (Microsoft-account
   backed). `accounts?memberId=` lists 0 organizations for the CLI identity, and the
   consumer tenant cannot issue Azure DevOps tokens (`AADSTS9002332: … configured for
   use by Azure Active Directory users only`). **STOP condition 1 hit**: signing in to
   this organization needs an owner decision (connect the organization to the Entra
   tenant, add the Entra identity to the organization, or another sign-in method).
2. **connectionData**: valid token → `302` HTML sign-in redirect (674 bytes) / `401` JSON
   with the suppress header; corrupted token → same, plus `WWW-Authenticate: Basic`;
   no token → same as corrupted. The "200 with an anonymous identity" belief was not
   observed (no `200` at all here). The success shape could not be observed against
   this organization; the anonymous-identity markers in `identity.ts` remain unverified.
3. **Corrupted token on a normal REST call** (`GET …/pullrequests/32`): `302`,
   `text/html`, redirect to `…vssps.visualstudio.com/_signin` — neither `401` nor `203`.
   With `X-TFS-FedAuthRedirect: Suppress`: `401`, `application/json`.
4. **`profiles/me` and `accounts` with the CLI token: yes**, both `200`
   (`{ id, displayName, emailAddress }`; accounts list empty for this identity).

CORS: preflights from `http://127.0.0.1:4747` to both hosts answer `200`,
`access-control-allow-origin: *`, and allow `authorization,x-tfs-fedauthredirect`. A real
run (`node apps/cli/dist/cli.js --no-open --port 4795 <url>` loaded in Chromium) confirmed
the browser path: the 401 bodies and the profile `200` were readable, the page showed
"No access to skox00 … Signed in as <name>, but this account cannot access skox00",
the fragment was removed, and storage held no token. The pull request title could not
be shown because of (1).

**Adaptations and facts for later plans**

- The transport sends `X-TFS-FedAuthRedirect: Suppress` on every request so refusals
  come back as `401` JSON, uses `redirect: 'manual'`, and maps `203`, any `3xx`/opaque
  redirect, and a non-JSON `2xx` to `unauthorized`.
- `POST /api/token` also accepts `{ organization: null }` (or no `organization`) for
  account-level calls (`profiles/me`, `accounts`): the page has no organization on `/`.
  Plan 003 should map `null` to the Azure CLI source (PATs cannot call `app.vssps`).
- Credential seam (Plan 003), in `apps/cli/src/token-endpoint.ts`:
  `type CredentialMethod = 'azure-cli'`; `interface Credential { authorization: string; expiresAt: number | null }`;
  `interface CredentialSource { method; getAuthorization(): Promise<Credential> }`;
  `type CredentialSourceFor = (organization: string | null) => CredentialSource`;
  `createTokenRoute({ launchKey, credentialSourceFor })`; `createAzureCliSource(fetchToken, now)`
  (adds `getToken()` → `AzCliToken` with `tenantId`, used by the start-up check in `run.ts`).
  Response: `{ authorization, expiresAt: number | null, method }`; `503 { error }` for az failures.
- Config directory helpers in `apps/cli/src/config-dir.ts`: `configDirectory(env, platform, home)`,
  `ensurePrivateDirectory(dir)` (0700, owner check, tightens loose modes),
  `writePrivateFileAtomic(dir, name, contents)` (exclusive temp file at 0600, then rename).
  A launch key file that is readable by group/others, not a regular file, or owned by
  someone else is rotated, not trusted.
- Page session API in `apps/web/src/features/session/session.ts`: `getAuthorization(organization | null)`,
  `discardAuthorization(organization, value)`, `credentialMethod(organization)`. The token
  response schema there and `METHOD_LABELS` in `session-indicator.tsx` list `'azure-cli'` only.
- TanStack Router (router-core 1.171) **decodes** path params once; route components
  receive decoded names and the client re-encodes them. `[_]git` escaping works with
  router-generator 1.168 (`routes/$organization.$project.[_]git.$repository.pullrequest.$pullRequestId.tsx`).
- Windows: Node refuses to spawn `az.cmd` without a shell, so the runner uses
  `cmd.exe /d /s /c` with a command line built from the fixed, validated arguments.
  Not exercised on Windows.
- `Cross-Origin-Resource-Policy: same-origin` also makes cross-origin `no-cors` posts to
  `/api/token` unreadable (the e2e test expects `blocked`).
- `pack:check` and the e2e servers use a fake `az` and a temporary `XDG_CONFIG_HOME`.
- The start-up line `Signed in via Azure CLI (tenant …)` proves only that `az` issued a
  token; organization access is checked by the page (`connectionData`).
