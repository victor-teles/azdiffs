# Contributing to azdiffs

Bug reports and pull requests are welcome at
[github.com/victor-teles/azdiffs](https://github.com/victor-teles/azdiffs). This page
describes the development commands, the layout of the repository, and how a release is
published.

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
dist-tag; any other tag publishes to `latest`. After the npm publish, it builds the browser extension
with the tag's version and uploads `azdiffs-{chrome,firefox}-<version>.zip` to the tag's
GitHub release. When there is no release for the tag yet, it creates a draft with generated
notes, to edit and publish. A prerelease tag's manifests have the numeric `version` (`1.2.3`);
Chrome also gets `version_name` (`1.2.3-rc.1`). The workflow uses npm trusted publishing, so
no npm token is stored in GitHub. One-time setup: publish the first version by hand
(`bun run build`, then `npm publish --access public` from `apps/cli`), then add a trusted
publisher on npmjs.com (package settings: GitHub Actions, `victor-teles/azdiffs`, workflow
`release.yml`, direct `npm publish` allowed) and push a release tag within 2 days.
