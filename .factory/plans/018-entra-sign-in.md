# Plan 018: Sign in with Microsoft Entra in the browser, without the Azure CLI or a PAT

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 173715e -- apps/cli/src/credentials.ts apps/cli/src/settings.ts apps/cli/src/setup.ts apps/cli/src/args.ts apps/cli/src/run.ts apps/cli/src/main.ts apps/cli/src/token-endpoint.ts apps/cli/src/config-command.ts apps/web/src/features/session apps/web/src/features/inbox/saved-settings.ts packages/azure-devops/src/az-cli`.
> Confirm that `CredentialMethod` is still `'azure-cli' | 'pat'` in both
> `apps/cli/src/credentials.ts` and `apps/web/src/features/session/token-holder.ts`, that
> `credentialSourceFor` is still the only way callers get a credential, that
> `POST /api/token` still answers `{ authorization, expiresAt, method }`, and that
> `credentials.json` is still `{ "version": 1, "pats": { … } }`.

## Status

- **Priority**: P1 (the owner asked for it on 2026-11-29; it removes the Azure CLI as a prerequisite)
- **Effort**: L (an OAuth client with two flows, a third credential source with a stored
  refresh token, the setup wizard, automatic sign-in at start-up, a guarded sign-in route with
  a "Sign in again" button on the page, docs)
- **Risk**: HIGH. azdiffs starts storing a long-lived credential (a refresh token) that works
  for every Azure DevOps organization in a tenant, runs a second local listener that the page
  can start through a new guarded route, and depends
  on an app registration it does not control in other tenants. Eight identity-platform facts
  (E1–E8 below) are unverified until the owner's live check.
- **Depends on**: none open. Builds on Plans 002 (token endpoint, token guard) and 003
  (settings, credentials file, setup wizard), both DONE.
- **Category**: direction
- **Planned at**: commit `173715e`, 2026-11-29 (working tree clean)

## Why this matters

Today a reviewer signs in one of two ways. The Azure CLI needs `az` installed and an
`az login`, which many front-end and mobile developers never have. A PAT is disabled in
many company tenants (including the owner's work organization) and Microsoft discourages it.
After this plan, `npx azdiffs setup` can open the browser on the normal Microsoft sign-in page,
and the reviewer is done after one click. Nothing else needs to be installed. This
is the sign-in that Git Credential Manager, the Azure DevOps VS Code extensions and most
desktop tools use.

## Decisions (planning, 2026-11-29; each is one place in the code, so the owner can change it)

1. **A third method, `entra`**, added after `azure-cli` and `pat`. Wizard label:
   "Microsoft Entra (signs in in your browser; stores a sign-in token on this computer)".
   Defaults do not change: the wizard's initial choice is still the organization's current
   method, else `azure-cli`, and `--auth` still defaults to the wizard. (Owner, 2026-11-29:
   "keep as today, entra is just a new one".)
2. **No MSAL.** azdiffs talks to the Microsoft identity platform v2 endpoints directly with
   `fetch`: `/authorize`, `/token` and `/devicecode`. The CLI bundles every dependency into one file and
   lists each in `THIRD_PARTY_NOTICES.md`. The protocol surface is three requests. `@azure/msal-node`
   would add its own cache format, logger and dependency tree for features azdiffs does not
   use (confidential clients, brokers, certificates). Revisit if Conditional Access claims
   challenges (out of scope) become necessary.
3. **Two flows.**
   - Default: **authorization code with PKCE (S256) through a loopback redirect**. azdiffs
     listens once on `127.0.0.1` on a random port, opens the browser and waits up to 5 minutes.
   - `--device-code`: the **device code flow** for SSH sessions and machines without a browser.
     It prints the code and the URL. Many tenants block device code with Conditional Access, so it
     is never automatic.
4. **Tenant discovery.** Before signing in, azdiffs sends an unauthenticated
   `GET https://dev.azure.com/{org}/_apis/connectionData` and reads `x-vss-resourcetenant`.
   - A GUID: the sign-in uses that tenant's authority, so guests and multi-tenant users get a
     token for the right directory.
   - `00000000-0000-0000-0000-000000000000`: the organization uses personal Microsoft accounts.
     Azure DevOps never accepts Entra tokens for those (`AADSTS9002332`, Plan 002's live check).
     Setup says so and offers PAT. It does not open the browser.
   - Missing header or a network failure: use the `organizations` authority.
   - `--tenant` always wins.
5. **Scope**: `499b84ac-1321-427f-aa17-267ca6975798/.default offline_access`. `.default` grants
   what the app registration lists, which is Azure DevOps `user_impersonation`. That is the
   same access the Azure CLI token has today. Narrower `vso.*` scopes are a later plan, after
   every endpoint azdiffs calls has been audited (team identities in Plan 014 likely need
   more than `vso.code_write`).
6. **What is stored, and where.**
   - `config.json`, per organization: `auth: { method: 'entra', tenant: '<guid>', clientId: string | null }`.
     `clientId` is null for the built-in app.
   - `credentials.json` gains a sibling of `pats`:
     `"entra": { "<tenant guid>": { "refreshToken": "…", "username": "…", "clientId": "…" } }`.
     Entries are keyed by tenant, so every organization in one tenant shares one sign-in.
   - Access tokens live only in process memory, like the Azure CLI cache.
   - Entra rotates refresh tokens. Every refresh writes the new one atomically before the
     access token is used.
7. **The app.** The built-in client id is `f54fabea-72f2-46fa-b6ee-6b2e1aa427cf`: the owner's
   multi-tenant public client registration in `mesquitaauth.onmicrosoft.com`, with no secret.
   `--client-id <guid>` in setup, or `AZDIFFS_CLIENT_ID`, uses a company's own registration
   instead and saves it with the organization. This is the answer for tenants that block
   consent to outside apps.
8. **Account-level calls** (profile, organization list, the inbox's "who am I") use the Azure
   CLI today, or report `account-unavailable` when no organization uses it. After this plan
   they use the first saved organization's Entra sign-in when there is one, then the Azure CLI.
9. **Expiry, signing in again, and sign-out.** (Owner, 2026-11-29: "a sign in button or auto
   sign in is needed"; this plan does both.)
   - A refused refresh (`invalid_grant`, `interaction_required`, or a revoked or expired token)
     is reported as the new error kind `entra-signed-out`.
   - **Automatic at start-up.** When `npx azdiffs` finds the organization's Entra sign-in
     expired, it does not stop:
     - with a terminal and a browser, it prints "Your Microsoft sign-in for {org} expired.
       Opening your browser to sign in again…" and runs the loopback flow;
     - after a successful sign-in, it continues as normal;
     - on failure, cancellation, or with no terminal, it prints the reason and
       `npx azdiffs setup --org <org>`, then **starts the server anyway**, so the page can
       offer its button.
   - **A "Sign in again" button on the page.** When `/api/token` answers `entra-signed-out`
     (at load, or when an access token can no longer be refreshed mid-session), the page shows
     a Problem with that button and, below it, the setup command as a fallback. Pressing it:
     1. calls the new guarded `POST /api/sign-in` `{ organization }`. The CLI starts the
        loopback flow for that organization's tenant and client id, opens the system browser
        with the server's existing `openBrowser`, and answers at once with `{ url }`;
     2. the page shows "Finish signing in in your browser…", a link to `url` in case no
        browser tab opened, and Cancel;
     3. the page retries `POST /api/token` every 2 s for at most 5 minutes. On success it
        replaces the token and retries what failed. The reviewer's drafts are untouched,
        because they live in the page.
     - The page never auto-starts a browser sign-in mid-session. Tabs that open by surprise
       are worse than one press.
     - One flow per tenant at a time. A second `POST /api/sign-in` while one is waiting
       answers the same `url` and does not start another listener.
   - `azdiffs config --remove <org>` deletes the tenant's refresh token when no other saved
     organization uses that tenant.
   - Nothing is revoked server-side (Entra has no public revoke endpoint for public clients).
     The docs say so.
10. **Consent errors are explained, not shown raw.**
    - `AADSTS65001` (consent needed) and `AADSTS90094` / `AADSTS90099` (admin approval needed)
      print: what happened, the admin consent link
      `https://login.microsoftonline.com/{tenant}/adminconsent?client_id={clientId}`, and the
      `--client-id` alternative.
    - Any other `AADSTS` code prints its code and Microsoft's one-line description, with
      control characters removed by `sanitizeTerminalText`.

## Product contract (after this plan)

```
npx azdiffs setup --org contoso --auth entra             # browser sign-in
npx azdiffs setup --org contoso --auth entra --device-code
npx azdiffs setup --org contoso --auth entra --client-id <guid> [--tenant <t>]
npx azdiffs config                                        # "Microsoft Entra (you@contoso.com, tenant …)"
npx azdiffs config --remove contoso                       # also forgets the tenant's token if unused
```

- Wizard: Organization → Sign-in method (Azure CLI, PAT, Entra; same default as today) → for Entra: tenant discovery
  → "Opening your browser to sign in… If it does not open, visit: <url>" → wait → verify
  with `getAuthenticatedUser` + `listProjects` exactly like the other methods → project →
  default → save. Failure returns to the method question, as today.
- Non-interactive (`--auth entra` with no TTY): only `--device-code` works. Without it, setup
  exits 1 with "Microsoft Entra sign-in needs a browser or --device-code."
- The loopback page the browser lands on says only "azdiffs is signed in. You can close this
  tab." or the failure's one-line reason. It never shows a code or a token.
- Start-up: `Signed in via Microsoft Entra as you@contoso.com (tenant …)`. An expired sign-in
  signs in again in the browser (decision 9).
- Page: the session indicator says "via Microsoft Entra". An `entra-signed-out` failure shows a
  Problem with **Sign in again** (decision 9) and the copyable setup command as a fallback.

## Current state

- **Credential seam**: `apps/cli/src/credentials.ts`.
  - `CredentialMethod = 'azure-cli' | 'pat'`; `CredentialSource { method, getAuthorization(): Promise<{ authorization, expiresAt }> }`.
  - `createAzureCliSource` is the model for a cached, refreshing source: it refreshes within
    `REFRESH_WINDOW_MS` (5 min) and shares one pending refresh between concurrent callers.
  - `createCredentials({ getAzCliToken, tenantOverride, fallbackTenant })` returns
    `credentialSourceFor(organization | null, settings)`. With `null` it returns an Azure CLI
    source, or the `unavailable` source when every saved organization uses a PAT.
  - `checkSignIn` is the start-up check. `describeSignIn` is the line `azdiffs config` prints.
    `credentialFailureKind` names errors for `/api/token`.
- **Settings**: `apps/cli/src/settings.ts`.
  - `AuthSettings = { method: 'azure-cli'; tenant } | { method: 'pat' }`.
  - `StoredTokens` holds PATs, and `credentials.json` is `{ version: 1, pats }`.
  - `save()` orders the two atomic writes so `config.json` never names a token that is not
    stored, and fixes file modes.
  - Model the Entra store on `StoredTokens`. It must survive a concurrent `azdiffs`
    process rewriting the file: re-read before writing a rotated token.
- **Setup**: `apps/cli/src/setup.ts`. `wizard()` loops on the method question.
  `azureCliStep()` is the model for a method step with Retry/Back.
  `attemptSignIn()` verifies any candidate. `nonInteractiveSetup()` mirrors the wizard.
  `METHOD_NAMES` labels the methods.
- **Args**: `apps/cli/src/args.ts` (`AuthMethodChoice`, `--auth <azure-cli|pat>`,
  `--tenant`), and its help text.
- **Wiring**: `apps/cli/src/main.ts` passes `getAzCliToken`, `openBrowser` and the settings
  store into `run()` (`apps/cli/src/run.ts`), which builds `createCredentials` in
  `startSession`.
- **Token endpoint**: `apps/cli/src/token-endpoint.ts`. It answers `{ authorization, expiresAt, method }`
  and on failure `503 { error: credentialFailureKind(error) }`. It is guarded by
  `token-guard.ts` (`isTokenRequestAllowed`: method, headers, launch key). Do not change the
  guard. `POST /api/sign-in` reuses it as is. Routes are `ApiRoute`s registered in
  `startServer` (`apps/cli/src/server.ts`); `run.ts` already holds `deps.openBrowser`.
- **Page**:
  - The method appears in `apps/web/src/features/session/token-holder.ts`
    (`CredentialMethod`), `session.ts` (valibot picklist), `inbox/saved-settings.ts`
    (picklist and the "any Azure CLI organization" check) and `session-indicator.tsx`.
  - Error kinds are handled in `sign-in-state.tsx` (`pat-missing`, `account-unavailable`).
  - Labels live in `i18n/messages/session.tsx` (`indicator.methods`) for en, ptBR and es.
  - `write-errors.ts` and `pr-conflicts/save.ts` add a PAT hint only for `'pat'`, which is
    correct for `entra` as is.
- **Live-check script**: `packages/azure-devops/scripts/live-check.ts:510` already reads
  `x-vss-resourcetenant`.
- **CSP**: unchanged. The page never talks to `login.microsoftonline.com`; only the CLI does.

### Identity platform facts

| Fact | Status |
| --- | --- |
| Azure DevOps resource `499b84ac-1321-427f-aa17-267ca6975798`; delegated `user_impersonation` scope id `ee69721e-6c3a-468f-a9ec-302d16a4c599` (`vso.code_write` `028ffaf1-…`, `vso.profile` `4ee63f9b-…`) | Read with `az ad sp show`, owner's tenant, 2026-11-29 |
| App `f54fabea-72f2-46fa-b6ee-6b2e1aa427cf` registered in `mesquitaauth.onmicrosoft.com`, multi-tenant; a fresh tenant does not list Azure DevOps under "APIs my organization uses", so the permission is added through the manifest's `requiredResourceAccess` | Owner, 2026-11-29 |
| An MSA-backed organization answers with `x-vss-resourcetenant: 00000000-…`, and the consumer tenant cannot issue Azure DevOps tokens (`AADSTS9002332`) | Plan 002 live check, `skox00`, 2026-11-27 |
| **E1**: a public client with redirect `http://localhost` registered accepts `http://localhost:{any port}`; whether `http://127.0.0.1:{port}` also needs `http://127.0.0.1` registered | Unverified (Microsoft Learn says loopback ports are ignored; Step 0) |
| **E2**: an Entra-backed organization answers `x-vss-resourcetenant` with its tenant GUID on an unauthenticated `connectionData` | Unverified (Step 0) |
| **E3**: a token from this app for `499b…/.default` is accepted by Azure DevOps REST and by `app.vssps.visualstudio.com` (profile) from the page | Unverified (Step 0) |
| **E4**: the `/token` refresh answers a new `refresh_token` each time; the old one keeps working for a while (rotation, not one-time use) | Unverified (Step 0) |
| **E5**: refresh token lifetime for a multi-tenant public client: 90 days, sliding | Microsoft Learn (default policy); tenants may shorten it |
| **E6**: device code flow works for this app once "Allow public client flows" is on | Unverified (Step 0) |
| **E7**: first sign-in from another tenant shows the consent prompt for "azdiffs" (unverified publisher), or `AADSTS90094` when user consent is blocked | Unverified (Step 0, owner's work tenant) |
| **E8**: `/authorize` errors come back on the redirect as `error`, `error_description` (with the `AADSTSxxxxx` code), `state` | Microsoft Learn (v2 auth code flow) |

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install | `bun install` | exit 0, `bun.lock` unchanged |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint + format | `bun run lint` | exit 0 |
| Unit tests | `bun run test` | all pass |
| CLI tests | `cd apps/cli && bun test` | all pass |
| Browser tests | `bun run e2e` | all pass |
| Package check | `bun run pack:check` | passes; the bundle has no `msal` |

## Implementation rules relevant to this plan

- **Module layout** (`apps/cli/src/entra/`; Node-only code stays out of the browser bundle):
  - `oauth.ts` (pure, fully tested):
    - `authorizeUrl({ authority, clientId, redirectUri, scope, state, codeChallenge, loginHint? })`;
    - `pkcePair(random)` returns `{ verifier, challenge }` (S256, verifier 64 url-safe chars);
    - `tokenRequestBody(grant)` for `authorization_code`, `refresh_token` and `device_code`;
    - `parseTokenResponse(json, now)` returns `{ accessToken, refreshToken, expiresAt, username, tenantId }`.
      Take the username and tenant from `id_token` claims, decoded as JSON only: this
      is display data, never trusted for access. Add `openid profile` to the scope for it.
      Never decode the access token.
    - `parseOAuthError(json | URLSearchParams)` returns `EntraError` with kind
      `consent-required | admin-approval-required | signed-out | cancelled | timeout | failed`.
  - `authority.ts`: `discoverTenant(org, fetch)` returns a GUID, `'msa'` or null
    (decision 4), with a 10 s timeout.
  - `loopback.ts`: `signInWithBrowser({ authority, clientId, openBrowser, stdout, timeoutMs })`.
    - `http.createServer` on `127.0.0.1:0`.
    - Accepts exactly one `GET /?code=…&state=…` (or `error=…`), checks `state` with a
      constant-time compare, answers the tiny HTML page with `Content-Security-Policy: default-src 'none'`,
      then closes the server.
    - Any other path or method gets `404`. A wrong `state` gets `400` and keeps waiting.
    - The redirect URI is `http://localhost:{port}` unless E1 says `127.0.0.1` works and is registered.
  - `device-code.ts`: `signInWithDeviceCode({ authority, clientId, stdout, sleep })`. It polls
    at the returned `interval`, honours `slow_down`, and stops at `expires_in`.
  - `source.ts`: `createEntraSource({ tenant, clientId, store, fetch, now })`, the `CredentialSource`
    for `entra`. It works like `createAzureCliSource`: an in-memory access token, refresh inside
    `REFRESH_WINDOW_MS`, and one shared pending refresh. On refresh it calls
    `store.saveRefreshToken(tenant, next)` before resolving.
- **Settings**: extend `AuthSettings` with `{ method: 'entra'; tenant: string; clientId: string | null }`.
  - Add an `EntraTokens` value next to `StoredTokens` with `get(tenant)`, `with(tenant, entry)`,
    `without(tenant)` and `serialize()`. It is serialized as `entra` in `credentials.json`,
    with `version` still 1.
  - A file without `entra` reads as empty. `Settings` carries the Entra tokens, so `save()`
    keeps them. Its write-ordering rule ("store a token before `config.json` names it; drop the
    reference before the token") covers Entra entries too.
  - **Downgrade, accepted and documented**:
    - an older azdiffs (0.1.x) rejects `config.json` once any organization has
      `method: 'entra'` (`parseConfig` throws `"….auth.method" must be "azure-cli" or "pat"`);
    - its `parseCredentials` ignores the `entra` key, but its `save()` writes only `pats`,
      which drops every Entra token.

    `npx azdiffs` normally runs the latest version, so mention this in the release notes
    instead of bumping `version`.
  - Add `store.saveEntraToken(tenant, entry)`: re-read `credentials.json`, replace that one
    entry, write atomically. Rotation must never drop a PAT or another tenant's entry that a
    second process wrote meanwhile.
  - Validate the tenant with `isValidTenant` and the client id as a GUID.
- **Credentials**: `CredentialMethod` gains `'entra'`. `credentialSourceFor` returns the Entra
  source for an `entra` organization. For `null` it prefers the first Entra organization
  (decision 8). `describeSignIn` handles `entra`. `checkSignIn` gets an `entra` case that gets
  an access token and prints the username and tenant. On `entra-signed-out` it runs the
  browser flow when `run` has a terminal and may open a browser (not `--no-open`), saves the
  new refresh token, and continues. Otherwise it prints the command and returns true, so the
  server starts and the page can sign in (decision 9). `credentialFailureKind` maps `EntraError`
  kind `signed-out` to `entra-signed-out`, and the others to `failed`.
- **Setup**:
  - Add an `entraStep()` beside `azureCliStep()`: discover → sign in (loopback or device code) →
    `attemptSignIn` with a candidate whose Entra token is in memory → Retry/Back on failure.
  - A refused verification (401 with a fresh Entra token) means the account has no access to
    the organization. Say so and offer "Enter a tenant" as `azureCliStep` does.
  - `METHOD_NAMES.entra = 'Microsoft Entra'`.
  - Never print the authorize URL's `state` or the code verifier. The URL itself carries only
    the challenge and is safe to print.
- **Sign-in route** (`apps/cli/src/sign-in-endpoint.ts`, create, with tests):
  - `POST /api/sign-in`, JSON `{ organization }`, behind `isTokenRequestAllowed`. Anything
    failing the guard gets the same empty `403` as `/api/token`, and no CORS headers are set.
  - Validate the name the same way `token-endpoint.ts` does.
  - Only an organization saved with `method: 'entra'` may start a flow. Anything else answers
    `400 { error: 'not-entra' }`, so the page cannot make the CLI open arbitrary sign-ins.
  - Answers `200 { url }` once the listener is up and `openBrowser(url)` was called. A failure
    to open the browser still answers the `url`.
  - An `EntraSignInRunner` keyed by tenant shares one in-flight flow and its `url`. The flow's
    outcome is visible only through `/api/token`: success saves the refresh token and resets the
    source's cache.
  - The listener's 5-minute timeout ends the flow. Nothing persists between flows.
  - The `url` returned to the page carries `state` and the PKCE challenge, never the verifier.
    The page is already trusted with access tokens through the launch key.
- **Args**: `--auth <entra|azure-cli|pat>`, `--device-code` and `--client-id <guid>` (setup
  only). Validate them; update the help text and `docs/cli.md`.
- **Page**:
  - Add `'entra'` to `CredentialMethod`, both picklists and the indicator labels:
    "via Microsoft Entra" (en), "via Microsoft Entra" (ptBR), "mediante Microsoft Entra" (es).
  - Handle `entra-signed-out` in `sign-in-state.tsx` with `problems.entraSignedOut`: "Your
    Microsoft sign-in for {org} expired or was revoked.", a primary **Sign in again** button,
    and the setup command as a fallback.
  - The button state machine (`idle → starting → waiting → done | failed | cancelled`) lives
    in a small hook next to `sign-in-state.tsx`, using `POST /api/sign-in` and then polling
    `/api/token` every 2 s for at most 5 minutes (decision 9).
    - `waiting` shows "Finish signing in in your browser…", a link to the returned `url`
      (`target="_blank"`, `rel="noopener noreferrer"`) and Cancel. Cancel stops the polling;
      the CLI's listener times out by itself.
    - `done` hands the new credential to the token holder and retries the failed queries.
    - Every string in en, ptBR and es.
  - In `saved-settings.ts`, the check "can account-level calls work" becomes "any organization
    uses `azure-cli` or `entra`".
- **Never log a token.** This rule covers the access token, refresh token, authorization code,
  code verifier and device code. That includes error messages built from responses: build
  them from `error` and the `AADSTS` code only.
  Add these to the bundle's forbidden-string check if `build.ts` has a fitting list.
- Follow the files' style: comments explain why, Biome formatting, no new dependencies.

## Scope

**In scope**:
- `apps/cli/src/entra/*.ts` and tests (create).
- `apps/cli/src/credentials.ts`, `settings.ts`, `setup.ts`, `args.ts`, `run.ts`, `main.ts`,
  `config-command.ts`, `token-endpoint.ts` (only the method type), `server.ts` (register the
  route only; CSP unchanged), with their tests.
- `apps/cli/src/sign-in-endpoint.ts` and tests (create).
- `apps/web/src/features/session/{token-holder,session,sign-in-state,session-indicator}.ts(x)`
  and a new `use-sign-in-again.ts` hook, with tests,
  `apps/web/src/features/inbox/saved-settings.ts`, `apps/web/src/i18n/messages/session.tsx`.
- `docs/sign-in-and-security.md` (new section "Signing in with Microsoft Entra": what is
  stored, the 90-day token, consent, admin consent link, bring your own app registration,
  device code), `docs/cli.md`, `README.md` (sign-in bullet), `apps/cli/README.md`.
- `.factory/plans/README.md` (this plan's row).

**Out of scope** (do not touch):
- The token guard, the launch key, the CSP and `ALLOWED_ORIGINS`.
- Starting a sign-in from the page for an organization that is not saved as `entra`
  (first-time sign-in stays in `npx azdiffs setup`), and device code from the page.
- MSAL, OS keychain storage (deferred for PATs too), Conditional Access claims challenges,
  WAM/broker sign-in on Windows, sovereign clouds.
- Narrower `vso.*` scopes (decision 5).
- Publisher verification of the app registration (owner action, see "Things that need the owner").
- Migrating existing `azure-cli` or `pat` organizations. They keep working unchanged.
- `apps/extension`.

## Git workflow

- Work on a new branch from `main` unless the operator names another. Commit subjects are
  imperative sentences without a prefix ("Add Microsoft Entra sign-in").
- Commit only if the operator asked. Do not push or open a pull request unless told to.

## STOP conditions

- E3 fails: Azure DevOps refuses this app's token for an Entra-backed organization the
  account can open in the web UI. Report the status and `AADSTS` / `TF` code.
- E1 fails for both `localhost` and `127.0.0.1`: no loopback redirect is accepted.
- E4 shows that refresh tokens are one-time use. Then two azdiffs processes refreshing at once
  would sign each other out, and storage needs a lock. Report before designing one.
- The owner's work tenant requires admin consent and the owner cannot get it. The feature
  still ships, but the live proof needs another Entra organization. Report and continue with
  the fakes.
- Anything would require a client secret or a certificate in the package.

## Steps

### Step 0: Live check (needs the owner; do it first, it can change Steps 2–3)

Prerequisites for the owner:
- **App registration** `f54fabea-…`:
  - Tenant type is "Microsoft Entra ID", not B2C.
  - Azure DevOps `user_impersonation` (delegated) is listed.
  - Redirect URIs `http://localhost` and `http://127.0.0.1` are set under "Mobile and desktop
    applications". Add `127.0.0.1` through the manifest if the portal refuses it.
  - "Allow public client flows" is Yes. There is no client secret.
- **An Entra-backed organization** the owner can open. Either the work organization, or `skox00`
  after "Organization settings → Microsoft Entra → Connect directory" to the owner's
  directory. Note that connecting `skox00` changes how the owner signs in to it.

Then, with a throwaway `XDG_CONFIG_HOME` deleted afterwards:
1. E2: `curl -sI https://dev.azure.com/<org>/_apis/connectionData | grep -i x-vss-resourcetenant`.
2. E1, E3, E7: a throwaway script (scratchpad, not committed). It runs the loopback flow with
   `localhost`, then with `127.0.0.1`, and calls `connectionData` and the profile with the token.
   Record statuses and any `AADSTS` code.
3. E4: refresh twice, then use the first refresh token again. Record what happens.
4. E6: the device code flow once.
5. Write the answers into the facts table with the date. Delete the script's output, which
   holds tokens.

If the owner is not available, build Steps 1–6 against fakes. Report E1–E8 as unverified and
leave the plan row as `DONE — live check pending`.

### Step 1: OAuth core

`entra/oauth.ts` and `entra/authority.ts` with tests: authorize URL encoding, PKCE against
RFC 7636 appendix B's vector, every token response shape, every error kind from decision 10,
and tenant discovery for a GUID, all zeros, a missing header and a network error.
**Evidence**: `cd apps/cli && bun test src/entra` → all pass.

### Step 2: The two flows

`loopback.ts` and `device-code.ts` with tests. The loopback test drives the real listener with
`fetch`:
- the right state succeeds;
- a wrong state is refused and the listener keeps waiting;
- an `error=` redirect becomes an `EntraError`;
- the timeout closes the server;
- the port is closed afterwards.

The device-code test uses a fake clock and a fake token endpoint (`authorization_pending`,
`slow_down`, success, `expired_token`).

### Step 3: Source and storage

`source.ts`, `AuthSettings`, `EntraTokens` and `saveEntraToken`, with tests:
- rotation is persisted before use;
- concurrent `getAuthorization` calls share one refresh;
- a refused refresh is `entra-signed-out`;
- a PAT and another tenant survive a rotation that raced another writer;
- old files without `entra` load.

`credentials.test.ts` covers `credentialSourceFor` for `entra` and the account-level preference.

### Step 4: Setup, args, config, start-up

The wizard step, the non-interactive path, `--auth entra`, `--device-code`, `--client-id`,
`describeSignIn`, `config --remove` forgetting an unused tenant, and the `checkSignIn` line.
Tests in `setup.test.ts`, `args.test.ts`, `config-command.test.ts` and `run.test.ts` with fake
flows injected through `SetupDependencies` / `run` deps (add `entraSignIn` beside `getAzCliToken`).
Include the automatic start-up sign-in: expired with a terminal → flow runs, then serving
continues; expired with `--no-open` or no terminal → command printed, server starts anyway.
**Evidence**: `bun run typecheck` → exit 0; `bun run test` → all pass.

### Step 5: The sign-in route and the page

- `sign-in-endpoint.ts` with tests:
  - the guard (`403` for anything failing it);
  - `not-entra`;
  - one shared flow per tenant;
  - `url` returned even when `openBrowser` throws;
  - success visible through `/api/token`;
  - the timeout ends the flow.
- Page: method type, picklists, the indicator label in three languages, the `entra-signed-out`
  problem with **Sign in again**, and the hook's states. Extend the session tests that cover
  `pat-missing`; test the hook with a fake clock (success, Cancel, the 5-minute limit). Add an e2e case only if the e2e server can
be started with a saved `entra` organization without a real sign-in. A fake source behind the
existing fake-az seam is enough; do not add an env var that points azdiffs at another authority.

### Step 6: Documentation and gates

Docs listed in Scope. Run every command in "Commands you will need".
`bun run pack:check` must pass, and `grep -c msal apps/cli/dist/cli.js` must print 0.

## Test plan

- Unit: as listed per step. No test talks to `login.microsoftonline.com`. Every test
  injects `fetch`.
- Security review points: `POST /api/sign-in` behind the same guard as `/api/token` and only
  for saved `entra` organizations, `state` check, a single-use listener bound to `127.0.0.1` only, no
  token in any log or error, file modes of `credentials.json` unchanged (0600), refresh token
  never sent to the browser (the page receives only `Bearer <access token>` as today).
- Live: Step 0, then:
  1. one manual `npx azdiffs setup --auth entra` → open a pull request → leave a comment →
     restart a day later without signing in again;
  2. remove the refresh token by hand while the page is open → the next refresh shows
     **Sign in again** → pressing it signs in and the page continues with its draft intact;
  3. start `npx azdiffs` with the token removed → the browser sign-in starts by itself.

## Things that need the owner

- Step 0's live check and an Entra-backed organization.
- **Publisher verification** of the app registration (needs a Microsoft Partner Network ID).
  Without it, users in other tenants see "unverified", and many company tenants require admin
  consent. Until then, the docs lead with the admin consent link and `--client-id`.
- Keeping the app registration alive. If it is deleted or its tenant is lost, every
  `entra` user is signed out at the next refresh. Note this in the maintenance notes of
  `docs/sign-in-and-security.md`.
