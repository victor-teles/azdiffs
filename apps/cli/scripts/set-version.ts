// Writes a release tag's version into apps/cli/package.json, or into the package.json given as
// the second argument. The release workflow runs it with the pushed tag
// (`bun scripts/set-version.ts v1.2.3`) before the build, because the build inlines
// package.json into dist/cli.js and `azdiffs --version` prints that value. It also runs it for
// apps/extension/package.json, whose version the extension build writes into the manifests.
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/** `v` + SemVer 2.0 without build metadata: npm ignores `+…`, so a tag with it would collide. */
const RELEASE_TAG =
  /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?)$/

/** The version a release tag names (`v1.2.3-rc.0` → `1.2.3-rc.0`), or null if it is not one. */
export function parseReleaseTag(tag: string): string | null {
  return RELEASE_TAG.exec(tag)?.[1] ?? null
}

/** Rewrites only the `version` field; key order and every other field stay as they are. */
export async function writePackageVersion(packageJsonPath: string, version: string) {
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as Record<string, unknown>
  packageJson.version = version
  await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`)
}

if (import.meta.main) {
  const tag = process.argv[2] ?? ''
  const version = parseReleaseTag(tag)
  if (version === null) {
    console.error(`Not a release tag: "${tag}" (expected v<major>.<minor>.<patch>[-<prerelease>])`)
    process.exit(1)
  }
  const target = process.argv[3]
  const packageJsonPath =
    target === undefined ? join(import.meta.dirname, '..', 'package.json') : resolve(target)
  await writePackageVersion(packageJsonPath, version)
  console.log(`${packageJsonPath}: version set to ${version}`)
}
