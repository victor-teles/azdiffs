import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseReleaseTag, writePackageVersion } from './set-version.ts'

describe('parseReleaseTag', () => {
  test.each([
    ['v1.2.3', '1.2.3'],
    ['v0.0.1', '0.0.1'],
    ['v1.2.3-beta.1', '1.2.3-beta.1'],
    ['v1.2.3-rc.0', '1.2.3-rc.0'],
    ['v10.20.30-alpha-2.x', '10.20.30-alpha-2.x'],
  ])('%s → %s', (tag, version) => {
    expect(parseReleaseTag(tag)).toBe(version)
  })

  test.each([
    ['1.2.3'],
    ['v1.2'],
    ['v1.02.3'],
    ['v01.2.3'],
    ['v1.2.3+build'],
    ['v1.2.3-beta+build'],
    ['v1.2.3-01'],
    ['v1.2.3-'],
    ['v1.2.3 '],
    [' v1.2.3'],
    ['v1.2.3\n'],
    ['refs/tags/v1.2.3'],
    ['V1.2.3'],
    [''],
  ])('rejects %j', (tag) => {
    expect(parseReleaseTag(tag)).toBeNull()
  })
})

describe('writePackageVersion', () => {
  let dir: string | undefined
  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
  })

  test('changes only the version, keeping key order and the 2-space format', async () => {
    dir = await mkdtemp(join(tmpdir(), 'azdiffs-set-version-'))
    const path = join(dir, 'package.json')
    const original = {
      name: 'azdiffs',
      version: '0.1.0',
      bin: { azdiffs: 'dist/cli.js' },
      files: ['dist', 'THIRD_PARTY_NOTICES.md'],
      devDependencies: { '@azdiffs/azure-devops': 'workspace:*' },
    }
    await writeFile(path, `${JSON.stringify(original, null, 2)}\n`)

    await writePackageVersion(path, '1.2.3-rc.1')

    const written = await readFile(path, 'utf8')
    expect(written).toBe(`${JSON.stringify({ ...original, version: '1.2.3-rc.1' }, null, 2)}\n`)
    expect(Object.keys(JSON.parse(written))).toEqual(Object.keys(original))
  })
})
