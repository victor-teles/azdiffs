# Plan 010: Pushing a `vX.Y.Z` tag publishes `azdiffs` to npm with that version

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and `git log --oneline -3` (at planning time
> the repository had no commits and every file was untracked). Confirm
> `apps/cli/package.json` still has `"name": "azdiffs"`, `"version": "0.1.0"`, and no
> `repository` field; `apps/cli/scripts/pack-check.ts` still compares
> `npx azdiffs --version` with the package.json version; there is no `.github/` folder.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (publishes to a public registry; a wrong version cannot be unpublished after 72 hours)
- **Depends on**: none (Plan 001's `build` and `pack:check` must pass)
- **Category**: dx
- **Planned at**: no commits on `main`, 2026-11-28

## Why this matters

Releasing today means running `npm publish` by hand from `apps/cli` after remembering to
bump the version. The owner wants a tag push to be the whole release: CI takes the version
from the tag, writes it into the package before building (so `azdiffs --version` matches),
runs the gates, and publishes with npm provenance. No npm token is stored in GitHub.

## Decisions already made (owner, 2026-11-28)

- **The tag is the source of truth.** CI writes the tag's version into
  `apps/cli/package.json` in the runner only. Nothing is committed or pushed back to `main`.
  The version in the repository stays as a placeholder (`0.1.0`), and CI does not check it.
- **npm trusted publishing (OIDC)** with provenance. No `NPM_TOKEN` secret.

## Current state

- `apps/cli/package.json`: the published package. `name: "azdiffs"`, `version: "0.1.0"`,
  `bin: { azdiffs: "dist/cli.js" }`, `files: ["dist", "THIRD_PARTY_NOTICES.md"]`,
  `engines.node: ">=20"`, `devDependencies: { "@azdiffs/azure-devops": "workspace:*" }`
  (bundled into `dist/cli.js`; npm does not install devDependencies of a dependency, and
  `pack:check` already installs the packed tarball with npm, so this is not a problem).
  It has **no `repository` field**. npm provenance needs one that matches the GitHub repository.
- `apps/cli/src/main.ts:3`: `import packageJson from '../package.json' with { type: 'json' }`.
  `--version` prints `packageJson.version`, which is **inlined at build time** by
  `apps/cli/scripts/build.ts` (Bun.build bundles the JSON). So the version must be written
  **before** `bun run build`, or the published CLI prints `0.1.0`.
- `apps/cli/scripts/pack-check.ts`: runs `npm pack`, installs the tarball into a temporary
  folder with npm, and runs it under plain Node with Bun removed from PATH. Line ~150 checks
  `npx azdiffs --version` against the package.json version. After the version is written, this
  check proves the embedded version.
- Root `package.json`: `packageManager: "bun@1.4.4"`; scripts `lint`, `typecheck`, `test`,
  `build`, `pack:check` (turbo; `pack:check` depends on `build`).
- `apps/cli/tsconfig.test.json` includes `scripts`, so a script plus its test under
  `apps/cli/scripts/` is typechecked by `bun run typecheck` and run by `bun test` (from `apps/cli`).
- Git remote: `https://github.com/victor-teles/azdiffs`. There is no `.github/` folder and no CI.
- Biome formats JSON with 2-space indent (see `biome.json`); `bun run lint` checks it.

## Commands you will need

| Purpose | Command (repo root) | Expected on success |
|---|---|---|
| Install | `bun install --frozen-lockfile` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Typecheck | `bun run typecheck` | exit 0 |
| Unit tests | `bun run test` | all pass |
| Build and package check | `bun run pack:check` | `pack:check passed` |
| Set version locally (throwaway) | `bun apps/cli/scripts/set-version.ts v1.2.3` then `git diff apps/cli/package.json` | version is `1.2.3`; revert afterwards |
| Workflow lint (if available) | `actionlint .github/workflows/release.yml` | no findings (skip if not installed; say so) |
| Dry-run publish | `cd apps/cli && npm publish --dry-run --access public` | lists the same files as `pack:check` |

## Implementation rules relevant to this plan

- The version script is pure and tested: a `parseReleaseTag(tag: string): string | null`
  function that accepts `v` + SemVer 2.0 (`v1.2.3`, `v1.2.3-beta.1`, `v1.2.3-rc.0`) and
  returns the version without the `v`. It rejects anything else (`1.2.3` without `v`,
  `v1.2`, `v01.2.3`, build metadata `+x`, whitespace, `refs/tags/...`). The script exits 1
  with a one-line message for an invalid tag and writes nothing.
- Write `package.json` as `JSON.stringify(data, null, 2) + '\n'`, changing only `version`.
  Key order and every other field stay as they are.
- Workflow security:
  - `on: push: tags: ['v*']`, and the job verifies the tag with the script. Do not use
    `pull_request_target` or any trigger that runs code from forks.
  - Top-level `permissions: {}`. The job gets only `contents: read` and `id-token: write`.
  - Pin third-party actions by full commit SHA, with the version as a comment
    (`uses: actions/checkout@<sha> # v5.x.x`). Check the current major of `actions/checkout`,
    `actions/setup-node` and `oven-sh/setup-bun` on their GitHub release pages when you implement this.
  - `actions/checkout` with `persist-credentials: false` and `fetch-depth: 0` (needed for
    the main-branch check below).
  - Never print `GITHUB_TOKEN` or OIDC tokens. Do not add `NODE_AUTH_TOKEN`.
- Trusted publishing needs npm CLI ≥ 11.5.1 (Node 24 ships npm 11). Use
  `actions/setup-node` with `node-version: 24` and `registry-url: https://registry.npmjs.org`.
  Print `npm --version`. If it is older than 11.5.1, upgrade with `npm install -g npm@11`.
  Reference: https://docs.npmjs.com/trusted-publishers.
- Bun: `oven-sh/setup-bun` with the version from `packageManager` (`bun-version-file: package.json`
  if the action supports it, otherwise `bun-version: 1.4.4`).
- Dist-tag: a prerelease version (it contains `-`) publishes with `--tag next`. Anything
  else publishes with `--tag latest`.
- The tagged commit must be on `main`: `git merge-base --is-ancestor "$GITHUB_SHA" origin/main`,
  else fail with "Tag vX is not on main". (This stops a tag on an unreviewed branch from shipping.)

## Scope

**In scope**:
- `apps/cli/scripts/set-version.ts` (create): `parseReleaseTag` + the CLI entry that rewrites `apps/cli/package.json`.
- `apps/cli/scripts/set-version.test.ts` (create).
- `apps/cli/package.json`: add `repository` (`{ "type": "git", "url": "git+https://github.com/victor-teles/azdiffs.git", "directory": "apps/cli" }`), `homepage`, and `bugs`. Do not change the version.
- `.github/workflows/release.yml` (create).
- `apps/cli/README.md` or root `README.md`: a short "Releasing" section (maintainers).
- `.factory/plans/README.md` (status row).

**Out of scope**:
- A CI workflow for pull requests and pushes. It is useful, but it is a separate decision (see Maintenance notes).
- GitHub Releases or changelog generation.
- Running e2e (Playwright) in the release job. `pack:check` already runs the packed CLI under Node.
- Publishing the private workspace packages (`@azdiffs/web`, `@azdiffs/azure-devops`).
- Actually publishing. Executors never run `npm publish` without `--dry-run`.

## Steps

### Step 1: Version script

Create `apps/cli/scripts/set-version.ts`. Export `parseReleaseTag`. When run directly
(`import.meta.main`), read `process.argv[2]`, validate it, and rewrite
`apps/cli/package.json` (resolve the path from `import.meta.dirname`, not from the cwd).
Print `azdiffs version set to X`.

### Step 2: Package metadata

Add `repository`, `homepage` (`https://github.com/victor-teles/azdiffs#readme`) and `bugs`
(`https://github.com/victor-teles/azdiffs/issues`) to `apps/cli/package.json`. `pack:check`
must still pass. Its allowed-file list is about files, not fields.

### Step 3: Workflow

`.github/workflows/release.yml`, one job `publish` on `ubuntu-latest`, `concurrency: release`:

1. Checkout (pinned, `fetch-depth: 0`, `persist-credentials: false`).
2. Tag on `main` check.
3. Set up Bun and Node 24 (registry URL). Check the npm version.
4. `bun install --frozen-lockfile`.
5. `bun apps/cli/scripts/set-version.ts "$GITHUB_REF_NAME"`.
6. `bun run lint && bun run typecheck && bun run test`.
7. `bun run pack:check`. It builds, and it proves `--version` equals the tag.
8. `npm publish --provenance --access public --tag <latest|next>` with `working-directory: apps/cli`.

Pass `GITHUB_REF_NAME` through `env:` and quote it. Never interpolate `${{ github.ref_name }}`
straight into `run:` scripts (script injection).

### Step 4: Docs

Add "Releasing" (5–8 lines): push `vX.Y.Z` from `main`, prereleases go to `next`, and the
owner's one-time setup (see "Things that need the owner").

## Test plan

- `apps/cli/scripts/set-version.test.ts` (bun:test, model after `apps/cli/src/args.test.ts`):
  valid `v1.2.3` → `1.2.3`; `v1.2.3-beta.1` → `1.2.3-beta.1`; `v0.0.1`; rejects `1.2.3`,
  `v1.2`, `v1.02.3`, `v1.2.3+build`, `v1.2.3 `, `refs/tags/v1.2.3`, empty.
- One test that the rewrite keeps every other field: run the rewrite on a temporary copy
  (put the file logic in a function that takes a path), and compare the parsed JSON except `version`.
- Locally: `bun apps/cli/scripts/set-version.ts v9.9.9-rc.1 && bun run pack:check`. The
  `--version` check passes with `9.9.9-rc.1`. Then revert `apps/cli/package.json` to `0.1.0`.
- `npm publish --dry-run --access public` from `apps/cli` after the build. It shows the tarball contents.
- If `actionlint` is installed, run it. Otherwise inspect the YAML by hand against the security rules above.

## Done criteria

- [ ] `bun run lint`, `bun run typecheck`, `bun run test` exit 0. The new tests pass.
- [ ] With a throwaway version set, `bun run pack:check` passes and reports that version. The repository is back at `0.1.0` afterwards.
- [ ] `.github/workflows/release.yml` triggers only on `v*` tags, has job permissions `contents: read` + `id-token: write` only, pins actions by SHA, checks the tag is on `main`, writes the version before the build, and publishes with `--provenance`.
- [ ] `apps/cli/package.json` has `repository.url` `git+https://github.com/victor-teles/azdiffs.git` with `directory: apps/cli`.
- [ ] No `npm publish` without `--dry-run` was run. No secrets were added.
- [ ] README "Releasing" section exists. The plan row is updated, with the live release reported as NOT RUN.

## STOP conditions

- npm's trusted-publishing documentation, as of implementation, needs settings this plan
  does not cover (for example a required GitHub environment). Add it only if it is a
  workflow-file change. Report anything that needs the owner's npm account.
- `pack:check` fails after the version is written, because something besides `package.json`
  carries the version. Investigate. Do not hard-code a version.
- The repository still has no commits when you finish. That is fine: the workflow cannot run
  until the owner pushes. Report the live release as NOT RUN, not as passed.

## Things that need the owner

1. Push the repository to GitHub (`victor-teles/azdiffs`).
2. **First publish is manual**: npm only lets you configure a trusted publisher on a package
   that already exists. Run `npm publish --access public` once from `apps/cli` after
   `bun run build` (version `0.1.0`), with 2FA.
3. On npmjs.com → package `azdiffs` → Settings → Trusted Publisher: GitHub Actions,
   owner `victor-teles`, repository `azdiffs`, workflow `release.yml`.
4. Optionally, after step 3, set "Require two-factor authentication and disallow tokens" in
   the package settings, so only the workflow can publish.
5. Release: `git tag v0.1.1 && git push origin v0.1.1`.

## Maintenance notes

- The version lives only in tags. Anyone running `bun run build` locally gets `0.1.0` in
  `--version`, which is expected.
- A follow-up `ci.yml` (lint, typecheck, test, e2e on pull requests) would share steps 3–4.
  Consider a composite action then.
- If more packages become public, the script needs a package path argument.

## Executor notes (2026-11-28)

**Drift check**: matched the plan (no commits, `apps/cli/package.json` at `0.1.0` with no
`repository`, `pack-check.ts` compares `npx azdiffs --version`, no `.github/`).

**Delivered**
- `apps/cli/scripts/set-version.ts`: `parseReleaseTag` (anchored `v` + SemVer 2.0 regex, no
  build metadata) and `writePackageVersion(path, version)`. The CLI entry resolves
  `../package.json` from `import.meta.dirname` and exits 1 with one line for an invalid tag.
- `apps/cli/scripts/set-version.test.ts`: 20 tests (5 valid, 14 rejected including `v01.2.3`,
  `v1.2.3-01`, a trailing newline and `V1.2.3`, plus the rewrite test on a temporary file).
- `apps/cli/package.json`: `repository` (`git+https://github.com/victor-teles/azdiffs.git`,
  `directory: apps/cli`), `homepage`, `bugs` (string form). The version is unchanged.
- `.github/workflows/release.yml`: as specified in Step 3.
- Root `README.md`: a "Releasing" section (it is about 10 lines because of the owner setup).

**Adaptations**
- Pinned actions (latest releases, all lightweight tags, so each tag SHA is the commit SHA):
  `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1),
  `actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1` (v7.1.0),
  `oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6` (v2.2.0).
- `oven-sh/setup-bun` v2.2.0 reads `packageManager` (`bun@…`) from `package.json`
  (`src/utils.ts`), so the workflow uses `bun-version-file: package.json`.
- `GITHUB_REF_NAME` and `GITHUB_SHA` are read as quoted runner environment variables. There
  is no extra `env:` block, because the runner already exports them, and no `${{ }}` appears
  anywhere in the file.
- The dist-tag comes from the version written into `apps/cli/package.json` (a `-` gives
  `next`). The npm version check uses `sort -V` against 11.5.1.
- `--provenance` is kept. npm's documentation says trusted publishing adds provenance by
  default, so the flag is redundant but harmless.

**npm trusted-publishing docs (checked 2026-11-28)**: they require npm 11.5.1 or later,
Node 22.14.0 or later, `id-token: write` and GitHub-hosted runners. A GitHub environment is
optional. No workflow change was needed beyond the plan. Owner-account items that add to
"Things that need the owner":
(a) a new trusted-publisher configuration expires unless it completes a publish within
**2 days**, so push the first release tag soon after configuring it;
(b) the configuration lets you choose stage-only or direct `npm publish`; the workflow runs
`npm publish`, so direct publishing must be allowed.

**Checks run**
- `cd apps/cli && bun test scripts/set-version.test.ts`: 20 pass.
- `cd apps/cli && bunx tsc --noEmit -p tsconfig.test.json`: exit 0.
- `bunx biome check` on the four touched source/JSON/MD files: clean.
- Script on a temporary copy of `package.json`: `v0.1.0` gives a byte-identical file (the
  output matches Biome's JSON format); `v9.9.9-rc.1` changes only `version`; `9.9.9` and no
  argument exit 1 and write nothing. The real file is still at `0.1.0`.
- The workflow YAML parses (Bun.YAML). Triggers, permissions and steps were checked by hand
  against the security rules. The npm-version and dist-tag shell logic was tested locally.
  `git merge-base --is-ancestor <annotated tag object SHA> main` was tested in a scratch
  repo and works, both on main and off main.

**NOT RUN**
- `actionlint`: not installed.
- Root `bun run lint/typecheck/test`, throwaway-version `bun run pack:check`, and
  `npm publish --dry-run`: deferred to the coordinator because other agents share the checkout.
- Live release: the repository has no commits and is not pushed.
