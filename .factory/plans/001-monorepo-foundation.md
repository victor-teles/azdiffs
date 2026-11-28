# Plan 001: Stand up the monorepo and an `azdiffs` CLI that serves a web app rendering a diff

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current tool versions, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: This plan was written against an empty repository. Run
> `git status --short` and `ls -A`. If anything other than `.git/` and `.factory/`
> exists, reconcile it with the target layout below before creating files.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the diff engine's worker + shadow DOM must work in the built app; the CLI must run under plain Node from a packed tarball)
- **Depends on**: none
- **Category**: direction
- **Planned at**: empty repository, no commits on `main`, 2026-11-26

## Why this matters

azdiffs is a fast pull-request review tool for Azure DevOps (Azure Repos Git), in
the spirit of DiffsHub, Million Review, and pulls.review for GitHub. It ships as a
command-line tool that embeds its web interface:

```
npx azdiffs https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234
```

The command starts a small local server, opens the browser on that pull request,
and (from Plan 002) signs the user in through their Azure CLI session. Nothing
exists yet. This plan creates the workspace, the web app, the CLI that serves it,
one command per quality gate, and proof that the chosen diff engine
(`@pierre/diffs`, the library behind all three inspirations) renders in the built
product. That integration and the packed-CLI path are the two riskiest
assumptions, so both are proven here before any Azure DevOps code is written.

## Current state

- The repository contains only `.git/` (no commits) and `.factory/plans/`.
- Local toolchain observed at planning: `bun 1.4.4`, `node v24.14.0`.
- The npm package name `azdiffs` was unclaimed on 2026-11-26.
- No conventions exist yet. This plan establishes them; later plans follow them.

### Decisions already made (do not reopen)

| Decision | Choice | Reason |
|---|---|---|
| Distribution | An npm package named `azdiffs` with a `bin`, run as `npx azdiffs <pull request URL>`. Not a hosted website | Requested by the owner |
| Runtime of the published CLI | **Node.js ≥ 20**, no Bun APIs, no runtime dependencies beyond what is bundled | `npx` runs under Node. Bun is the development toolchain only |
| Package manager / runner (development) | Bun workspaces | Requested by the owner |
| Task orchestration | Turborepo | Requested by the owner |
| Frontend | Vite + React, **TanStack Router** (file-based routes) and **TanStack Query**, built as a static single-page app | Owner asked for the TanStack stack. TanStack Start is not used: the CLI is the server, so a second server framework would add machinery with no job |
| Server | A small HTTP server inside the CLI (`node:http`): static assets with single-page fallback, plus `/api/*` endpoints | Keeps the published package tiny and startup instant |
| Diff engine | `@pierre/diffs` (docs: https://diffs.com) | Requested by the owner |
| File tree | `@pierre/trees` | Same vendor, used by DiffsHub alongside the diff engine |
| Workspace scope | `@azdiffs/*` for internal packages; the CLI package is published as `azdiffs` | Matches the repository and command name |
| Canonical origin | `http://127.0.0.1:4747` (default port 4747) | A stable origin keeps browser-stored state (viewed files, preferences) across runs. Always open `127.0.0.1`, never `localhost`, so the origin is the same every time |

### Versions seen on npm at planning (reference only)

`turbo 2.11.13`, `@tanstack/react-router 1.170.46`, `@tanstack/router-plugin 1.169.0`,
`@tanstack/react-query 5.108.4`, `vite 8.4.0`, `react 19.3.1`, `typescript 7.0.2`,
`@biomejs/biome 2.6.9`, `tailwindcss 4.3.5`, `@playwright/test 1.65.1`,
`@pierre/diffs 1.7.2`, `@pierre/trees 1.0.0`.

Install the latest stable of each with `bun add`; do not copy these numbers into
`package.json` by hand. If a tool rejects another tool's latest major (for example
TypeScript 7 with a plugin), use the newest version that tool supports and record
the pin and reason in Maintenance notes.

### Diff engine facts (verified from the `@pierre/diffs@1.7.2` type definitions)

- Entry points: `@pierre/diffs` (vanilla + parsing), `@pierre/diffs/react`,
  `@pierre/diffs/worker`, `@pierre/diffs/worker/worker.js`,
  `@pierre/diffs/worker/worker-portable.js`, `@pierre/diffs/ssr`.
  There is no CSS export; components render in shadow DOM and ship their own styles.
- React peer range: `^18.3.1 || ^19.0.0`.
- `parseDiffFromFile(oldFile: FileContents | null, newFile: FileContents | null, options?): FileDiffMetadata`
  where `FileContents = { name: string; contents: string; lang?; cacheKey? }`.
- `CodeView` (from `@pierre/diffs/react`) is the virtualized multi-file surface:
  `<CodeView items={items} options={options} ref={handle} />` with
  `items: CodeViewItem[]`, each `{ id: string; type: 'diff'; fileDiff: FileDiffMetadata; annotations?; version?; collapsed? }`.
- Syntax highlighting can run in a worker pool:
  `<WorkerPoolContextProvider poolOptions={{ workerFactory: () => Worker, poolSize? }} highlighterOptions={{ theme?, langs? }}>`.
- Options used here: `diffStyle: 'split' | 'unified'`, `overflow: 'scroll' | 'wrap'`,
  `themeType: 'system' | 'light' | 'dark'`, `theme: string | { dark: string; light: string }`.

The worker factory idiom for Vite is expected to be
`() => new Worker(new URL('@pierre/diffs/worker/worker.js', import.meta.url), { type: 'module' })`.
Confirm it against the "Worker Pool" section of https://diffs.com/docs and the
installed `node_modules/@pierre/diffs/dist/worker/*.d.ts`. `worker-portable.js` is the
self-contained alternative if module-worker resolution fails in the production build.

## Target layout

```
azdiffs/
├── package.json              # private; "workspaces": ["apps/*", "packages/*"]; "packageManager": "bun@<local version>"
├── bun.lock
├── turbo.json
├── tsconfig.base.json        # strict, noUncheckedIndexedAccess, verbatimModuleSyntax, moduleResolution bundler
├── biome.json                # formatter + linter for the whole repo
├── .gitignore                # node_modules, dist, .turbo, .tanstack, playwright-report, test-results, *.tgz, *.local
├── README.md                 # what the project is, usage, the commands below, the layout
├── apps/
│   ├── web/                  # @azdiffs/web (private) — the interface, built to static files
│   │   ├── package.json
│   │   ├── index.html
│   │   ├── vite.config.ts    # react, TanStack Router plugin, tailwind; dev proxy /api → the CLI server
│   │   ├── tsconfig.json
│   │   ├── playwright.config.ts
│   │   ├── e2e/smoke.spec.ts
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── router.tsx
│   │       ├── routes/__root.tsx
│   │       ├── routes/index.tsx
│   │       ├── routes/dev.diff.tsx          # fixture page; not reachable in the published build
│   │       ├── styles/app.css               # Tailwind v4 entry + design tokens
│   │       ├── lib/query-client.ts
│   │       └── lib/diffs/worker-pool.tsx    # the single place that creates the worker pool
│   └── cli/                  # published as "azdiffs"
│       ├── package.json      # "name": "azdiffs", "bin": { "azdiffs": "dist/cli.js" }, "files": ["dist"], "engines": { "node": ">=20" }
│       ├── tsconfig.json
│       └── src/
│           ├── cli.ts        # entry: parse arguments, start or reuse the server, open the browser
│           ├── args.ts       # pure: argv → command
│           ├── server.ts     # node:http server: /api/health, static files, single-page fallback, security headers
│           ├── static.ts     # pure-ish: URL path → file under the web root (no traversal), content types, caching
│           ├── open-browser.ts
│           └── *.test.ts
└── packages/
    └── azure-devops/         # @azdiffs/azure-devops (private) — pure TypeScript REST client and URL parsing
        ├── package.json      # "exports": { ".": "./src/index.ts" } (consumed as source; no build step)
        ├── tsconfig.json
        └── src/
            ├── index.ts
            ├── url.ts
            └── url.test.ts
```

Build output of the CLI package: `apps/cli/dist/cli.js` (one bundled ES module with
a `#!/usr/bin/env node` first line, targeting Node, with `@azdiffs/azure-devops`
bundled in) and `apps/cli/dist/web/` (a copy of `apps/web/dist`). The CLI finds its
web root relative to its own file location.

## Commands you will need

These commands do not exist yet; this plan creates them. They are the contract
every later plan relies on.

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Install | `bun install` | exit 0, `bun.lock` written |
| Develop | `bun run dev` | Vite dev server for the interface plus the CLI's server for `/api`, with reload |
| Build | `bun run build` | exit 0; `apps/web/dist` and `apps/cli/dist` (including `dist/web`) |
| Run the built tool | `bun run start -- <args>` | runs `node apps/cli/dist/cli.js <args>` |
| Typecheck | `bun run typecheck` | exit 0, no errors, across all workspaces |
| Lint + format check | `bun run lint` | exit 0 |
| Auto-fix lint/format | `bun run lint:fix` | exit 0 |
| Unit tests | `bun run test` | all pass (Bun's test runner in each workspace) |
| Browser tests | `bun run e2e` | all pass (Playwright, Chromium, against the built CLI) |
| Browser install (once) | `bunx playwright install chromium` | exit 0 |
| Package check | `bun run pack:check` | builds, runs `npm pack` in `apps/cli`, installs the tarball in a temporary directory, and runs it under Node |

Root scripts call `turbo run <task>`. Each workspace defines its own scripts.

## CLI contract (this plan's part)

```
azdiffs [pull-request-url] [options]

  pull-request-url   An Azure DevOps pull request URL. Optional; without it the home page opens.
                     (Plan 004 later replaces the no-URL behavior with a terminal picker.)

  -p, --port <n>     Port to listen on (default 4747)
      --no-open      Do not open the browser; print the URL only
  -h, --help
  -v, --version
```

- The server listens on `127.0.0.1` only.
- A pull request URL is validated with `parsePullRequestUrl`. Invalid input prints
  one line explaining the expected form and exits with code 2, without starting a server.
- The browser is opened at `http://127.0.0.1:<port>/<mirrored path>`, where the
  mirrored path is rebuilt from the parsed, re-encoded parts
  (`/{org}/{project}/_git/{repo}/pullrequest/{id}`), never from the raw input.
- **Single instance**: if the port is in use, request `GET /api/health`. If it
  answers `{ "name": "azdiffs", … }`, open the browser against the running instance
  and exit 0. If something else holds the port, print a message suggesting
  `--port` and exit 1.
- The process prints the URL it serves, stays in the foreground, and exits cleanly on Ctrl+C.
- Output is plain text on stdout; errors on stderr. No color when stdout is not a terminal.

Server behavior:

| Request | Response |
|---|---|
| `GET /api/health` | `200` JSON `{ "name": "azdiffs", "version": "<package version>" }` |
| Any other `/api/*` | `404` JSON (Plan 002 adds endpoints) |
| `GET` a file that exists under the web root | the file, with a correct content type; hashed assets `Cache-Control: public, max-age=31536000, immutable`; `index.html` `no-cache` |
| `GET` any other path | `index.html` (single-page fallback), `200` |
| Path that escapes the web root after decoding and normalizing | `404` |
| Non-`GET`/`HEAD` outside `/api` | `405` |

Every response carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
and `Cross-Origin-Resource-Policy: same-origin`. Plan 002 adds a Content Security Policy.

## Implementation rules relevant to this plan

- Smallest working setup. No shared config packages, no UI package, no CI workflow,
  no publishing, no Docker. Add those when a plan needs them.
- The CLI's source may use only Node built-ins and code that gets bundled.
  No `Bun.*`, no `import.meta.dir`. Verify by running the built file with `node`.
- Opening the browser and every other child process: no shell, fixed executable,
  arguments as an array. Per platform: `open` (macOS), `cmd /c start ""` (Windows),
  `xdg-open` (Linux). Failure to open is not fatal: print the URL.
- Static file serving must not follow a request outside the web root
  (`..`, encoded separators, absolute paths, NUL bytes). Resolve, then check the prefix.
- One owner per concern: worker pool creation lives only in
  `apps/web/src/lib/diffs/worker-pool.tsx`; the QueryClient only in `lib/query-client.ts`;
  argument parsing only in `args.ts`.
- TypeScript is strict everywhere. No `any`, no `// @ts-ignore`. A cast needs a
  one-line comment stating why the type system cannot express it.
- Dependency direction: `apps/web` and `apps/cli` may import `@azdiffs/azure-devops`.
  `packages/azure-devops` imports neither, nor React, nor `@pierre/*`.
  `apps/cli` never imports `apps/web` source; it only serves its build output.
- Do not hand-edit generated files (`routeTree.gen.ts`); exclude them from Biome.
- Styling: Tailwind v4 through its Vite plugin. Design tokens are CSS custom
  properties in `styles/app.css`. Dark is the default look; light follows
  `prefers-color-scheme` and must be legible. Direction for all later UI: a dense,
  quiet, keyboard-first developer tool. Neutral gray surfaces, one accent color,
  system UI font for chrome, monospace for code. Diff colors come from the diff
  engine's theme; do not restyle additions and deletions.
- No third-party scripts, fonts, or network requests from the interface.

## Scope

**In scope** (create):
- Everything listed under "Target layout".
- `.factory/plans/README.md` (status row only).

**Out of scope**:
- Any Azure DevOps network call, Azure CLI call, or sign-in (Plan 002).
- The real pull-request pages (Plan 005 onward).
- Publishing to npm, CI, release automation, update notifications, telemetry.
- A component library. Add headless primitives only when a later plan needs a dialog or menu.

## Git workflow

- The repository has no commits and no established convention. Work on `main`
  or a branch named `factory/001-monorepo-foundation`, as the operator prefers.
- Commit only if the operator asked for commits. Suggested message style:
  Conventional Commits (`chore: scaffold monorepo and azdiffs cli`).
- Do not push, open a pull request, or run `npm publish` unless instructed.

## Steps

### Step 1: Workspace root

Create the root `package.json`, `turbo.json`, `tsconfig.base.json`, `biome.json`,
`.gitignore`, and `README.md`.

`turbo.json` tasks:

| Task | Settings |
|---|---|
| `build` | `dependsOn: ["^build"]`; the CLI's build additionally depends on `@azdiffs/web#build` because it copies that output |
| `dev` | `cache: false`, `persistent: true` |
| `typecheck` | `dependsOn: ["^typecheck"]` |
| `lint` | no outputs |
| `test` | no outputs |
| `e2e` | `dependsOn: ["build"]`, `cache: false` |

**Evidence**: `bun install` exits 0; `bunx turbo run lint --dry` lists all three workspaces.

### Step 2: `packages/azure-devops` — URL parsing

```ts
// src/url.ts
export interface PullRequestRef {
  organization: string
  project: string
  repository: string
  pullRequestId: number
}
/** Returns null when the input is not an Azure DevOps pull request URL or app path. */
export function parsePullRequestUrl(input: string): PullRequestRef | null
/** The app path that mirrors Azure DevOps, with every part re-encoded. */
export function toAppPath(ref: PullRequestRef): string
```

Accepted inputs (names arrive URL-encoded and must be decoded; a query string or
trailing slash is ignored):

| Input | Result |
|---|---|
| `https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}` | all four fields |
| `https://dev.azure.com/{org}/_git/{repo}/pullrequest/{id}` | `project = repository` (Azure DevOps omits the project when it has the same name as the repository) |
| `https://{org}.visualstudio.com/{project}/_git/{repo}/pullrequest/{id}` | legacy host; org from the subdomain |
| `https://{org}.visualstudio.com/DefaultCollection/{project}/_git/{repo}/pullrequest/{id}` | `DefaultCollection` segment dropped |
| `/{org}/{project}/_git/{repo}/pullrequest/{id}` | app-relative path |
| anything else, or a non-positive-integer id | `null` |

**Evidence**: `bun run test` passes the table above as table-driven tests.

### Step 3: `apps/web` — single-page app

Vite + React with the TanStack Router Vite plugin (file-based routes) and TanStack Query.

- `src/routes/__root.tsx`: app chrome (a thin top bar with the product name),
  `<QueryClientProvider>`, a pending fallback, a not-found component, an error component.
- `src/routes/index.tsx`: a placeholder home page stating what the product is and
  showing the command to open a pull request. Plan 002 replaces its body.
- `src/router.tsx`: router with `defaultPreload: 'intent'` and the QueryClient in context.
- `vite.config.ts`: proxy `/api` to the CLI server used in development (see Step 5), preserving the `Host` header.

**Evidence**: `bun run dev` serves the home page with hot reload.

### Step 4: Diff engine fixture page

Create `src/lib/diffs/worker-pool.tsx` exporting a provider component that sets up
`WorkerPoolContextProvider` once, and `src/routes/dev.diff.tsx`, a page that exists
in development and in e2e builds (`VITE_E2E=1` at build time) and renders the
not-found component in a normal production build.

The page builds three items with `parseDiffFromFile` from hard-coded strings and
renders them in one `CodeView`:

1. a modified TypeScript file (several changed lines, one unchanged region long enough to collapse),
2. an added file (`oldFile: null`),
3. a deleted file (`newFile: null`).

It also has two controls: split/unified and wrap/scroll, wired to `options.diffStyle`
and `options.overflow`.

**Evidence**: in `bun run dev`, `/dev/diff` shows three syntax-highlighted file
diffs; toggling the two controls changes the layout; the browser console is clean.

### Step 5: `apps/cli` — the `azdiffs` command

Implement `args.ts`, `static.ts`, `server.ts`, `open-browser.ts`, `cli.ts` to the
"CLI contract". Build script: bundle `src/cli.ts` for Node into `dist/cli.js`
(`bun build --target=node` or an equivalent bundler; keep the shebang; mark the
file executable) and copy `apps/web/dist` to `dist/web`.

Development mode: the CLI's `dev` script runs the server from source in watch mode
on a fixed development port with `--no-open`, serving only `/api/*`; the Vite dev
server proxies `/api` to it. `bun run dev` starts both.

**Evidence**: `bun run build && node apps/cli/dist/cli.js --no-open` prints the URL;
`curl -s http://127.0.0.1:4747/api/health` returns the health JSON; a deep path such
as `/a/b/_git/c/pullrequest/1` returns the app's HTML; starting a second instance
reports the first and exits 0.

### Step 6: Browser smoke test and package check

`apps/web/playwright.config.ts` starts the **built CLI** under Node
(`node ../cli/dist/cli.js --no-open --port <test port>`) from an e2e build
(`VITE_E2E=1`), Chromium only.

`e2e/smoke.spec.ts`:

- Home page renders the product name.
- A deep link to a nested unknown path loads the app and shows the not-found component.
- The fixture page shows the three file names, at least one rendered line of code
  (Playwright locators pierce shadow DOM by default), and switching to unified changes the layout.
- No `console.error` and no failed network request during the run.

`pack:check`: build without `VITE_E2E`, `npm pack` in `apps/cli`, install the
tarball into a fresh temporary directory with `npm install <tarball>`, run
`npx azdiffs --version` and `npx azdiffs --no-open --port <free port>` there,
request `/api/health` and `/`, then stop it. Confirm the tarball contains only
`dist/**`, `package.json`, `README.md`, and a license file, and that `/dev/diff`
shows not-found in this build.

**Evidence**: `bun run e2e` and `bun run pack:check` pass.

## Test plan

- `packages/azure-devops/src/url.test.ts`: every row of the table, URL-encoded names
  with spaces, mixed-case hosts, id `0`, and `toAppPath(parsePullRequestUrl(x))` round trips.
- `apps/cli/src/args.test.ts`: URL only; no arguments; `--port`; `--no-open`;
  `--help`; `--version`; invalid URL → exit code 2 command; unknown flag; non-numeric port.
- `apps/cli/src/static.test.ts`: existing file; hashed asset caching; unknown path →
  fallback; traversal attempts (`/../x`, `/%2e%2e/x`, `/..%2fx`, NUL) → not served.
- `apps/cli/src/server.test.ts` (real server on an ephemeral port): health;
  unknown `/api` path → 404 JSON; security headers present; `POST /` → 405; binds to loopback only.
- `apps/web/e2e/smoke.spec.ts`: the four checks in Step 6.
- No snapshot tests.

## Done criteria

- [ ] `bun install`, `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`, `bun run e2e`, `bun run pack:check` all exit 0 from a clean clone
- [ ] `node apps/cli/dist/cli.js <a dev.azure.com pull request URL>` opens the browser at `http://127.0.0.1:4747/{org}/{project}/_git/{repo}/pullrequest/{id}` and the app loads (the page itself is a placeholder until Plan 002)
- [ ] A second invocation reuses the running instance
- [ ] The packed tarball runs under plain Node with no Bun installed on `PATH` for that step, and contains no source maps of secrets, tests, or fixtures
- [ ] `/dev/diff` renders three highlighted diffs with working toggles in development and e2e builds, and is absent from the normal build
- [ ] `packages/azure-devops` has no dependency on React, the apps, or `@pierre/*`
- [ ] `README.md` documents usage, the commands table, and the layout
- [ ] `.factory/plans/README.md` row for 001 updated

## STOP conditions

Pause and report when:

- `@pierre/diffs` cannot render in the production build with or without the worker
  pool (both `worker.js` and `worker-portable.js` tried). Report the failing mode and error.
- The bundled CLI cannot run under Node ≥ 20 without Bun-specific APIs.
- A required package is unpublished or its license changed from Apache-2.0.
- The name `azdiffs` has been taken on npm since planning. Naming is an owner decision; continue the rest of the plan.

A version mismatch, a renamed option, or a changed guide step is routine: adapt and continue.

## Maintenance notes

- Later plans add routes whose path contains a literal `_git` segment. In TanStack
  Router file naming a leading underscore marks a pathless layout, so that segment
  needs escaping or virtual file routes. Plan 002 handles it; do not pre-empt it here.
- The fixture page doubles as a place to reproduce diff engine bugs. Keep it small.
- Browser state is tied to the origin, so changing the default port or switching
  between `127.0.0.1` and `localhost` silently discards users' viewed marks and preferences.
- Reviewer focus: path handling in `static.ts`; no shell in `open-browser.ts`; the
  worker pool is created exactly once; the CLI bundle has no Bun-only API.
- Deferred on purpose: `npm publish` and release automation (owner action), CI,
  update checks, a component library, a theme toggle.
- Executor (2026-11-27): `@types/node` is pinned to `^20` (not latest 26) so the CLI
  typechecks against the oldest Node it supports (`engines: >=20`). Raise it with `engines`.
- Executor (2026-11-27): e2e builds write to `dist-e2e/` (`build:e2e` tasks) instead of
  `dist/`. Turbo replays cached outputs without deleting extra files, so sharing `dist/`
  leaked the fixture chunk into the published build. Playwright runs `../cli/dist-e2e/cli.js`.
