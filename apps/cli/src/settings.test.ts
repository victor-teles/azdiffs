import { afterEach, describe, expect, test } from 'bun:test'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import {
  CONFIG_FILE,
  CREDENTIALS_FILE,
  createSettingsStore,
  emptySettings,
  findOrganization,
  isSettingsFileError,
  parseOrganizationInput,
  type Settings,
  StoredTokens,
  withOrganization,
  withoutOrganization,
} from './settings.ts'

// Obviously fake.
const FAKE_PAT = 'fake-pat-for-settings-tests'

const directories: string[] = []
afterEach(async () => {
  for (const dir of directories.splice(0)) {
    await chmod(dir, 0o700).catch(() => undefined)
    await rm(dir, { recursive: true, force: true })
  }
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'azdiffs-settings-'))
  directories.push(root)
  return join(root, 'azdiffs')
}

function sample(): Settings {
  let settings = withOrganization(
    emptySettings(),
    'Contoso',
    { project: 'Payments', auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' } },
    { token: null, makeDefault: true },
  )
  settings = withOrganization(
    settings,
    'fabrikam',
    { project: null, auth: { method: 'pat' } },
    { token: FAKE_PAT, makeDefault: false },
  )
  return settings
}

describe('parseOrganizationInput', () => {
  test('accepts a name or either URL form and returns the lower-cased name', () => {
    for (const input of [
      'Contoso',
      ' contoso ',
      'https://dev.azure.com/Contoso',
      'https://dev.azure.com/contoso/Payments/_git/api',
      'dev.azure.com/contoso',
      'contoso.visualstudio.com',
      'https://contoso.visualstudio.com/DefaultCollection',
    ]) {
      expect(parseOrganizationInput(input)).toBe('contoso')
    }
  })

  test('rejects anything else', () => {
    for (const input of [
      '',
      'has space',
      '-leading',
      'a'.repeat(51),
      'https://evil.example/contoso',
      'https://dev.azure.com/',
      'https://user@dev.azure.com/contoso',
      'ftp://dev.azure.com/contoso',
      '../etc',
    ]) {
      expect(parseOrganizationInput(input)).toBeNull()
    }
  })
})

describe('settings values', () => {
  test('organization keys are lower-cased; lookups ignore case', () => {
    const settings = sample()
    expect([...settings.organizations.keys()]).toEqual(['contoso', 'fabrikam'])
    expect(settings.defaultOrganization).toBe('contoso')
    expect(findOrganization(settings, 'CONTOSO')?.project).toBe('Payments')
    expect(findOrganization(settings, 'constructor')).toBeNull()
    expect(settings.tokens.get('FABRIKAM')).toBe(FAKE_PAT)
    expect(settings.tokens.get('contoso')).toBeNull()
  })

  test('stored tokens never show up when printed, inspected or serialized', () => {
    const settings = sample()
    expect(JSON.stringify(settings.tokens)).not.toContain(FAKE_PAT)
    expect(
      JSON.stringify({ ...settings, organizations: [...settings.organizations] }),
    ).not.toContain(FAKE_PAT)
    expect(inspect(settings, { depth: 10 })).not.toContain(FAKE_PAT)
    expect(String(settings.tokens)).not.toContain(FAKE_PAT)
    expect(`${new StoredTokens([['a', FAKE_PAT]])}`).not.toContain(FAKE_PAT)
  })

  test('removing an organization deletes its token and fixes the default', () => {
    const removed = withoutOrganization(sample(), 'contoso')
    expect(removed.defaultOrganization).toBe('fabrikam')
    expect(removed.tokens.get('fabrikam')).toBe(FAKE_PAT)
    const both = withoutOrganization(removed, 'FABRIKAM')
    expect(both.defaultOrganization).toBeNull()
    expect(both.organizations.size).toBe(0)
    expect(both.tokens.has('fabrikam')).toBe(false)
  })

  test('saving an organization with token null deletes its stored token', () => {
    const switched = withOrganization(
      sample(),
      'fabrikam',
      { project: null, auth: { method: 'azure-cli', tenant: null } },
      { token: null, makeDefault: false },
    )
    expect(switched.tokens.has('fabrikam')).toBe(false)
    expect(switched.defaultOrganization).toBe('contoso')
  })
})

describe('settings store', () => {
  test('round trip, with the documented file shapes', async () => {
    const dir = await tempDir()
    const store = createSettingsStore(dir)
    expect(await store.load()).toEqual(emptySettings())

    expect(await store.save(sample())).toEqual([])
    const loaded = await store.load()
    expect(loaded.defaultOrganization).toBe('contoso')
    expect([...loaded.organizations]).toEqual([...sample().organizations])
    expect(loaded.tokens.get('fabrikam')).toBe(FAKE_PAT)

    const config = JSON.parse(await readFile(join(dir, CONFIG_FILE), 'utf8'))
    expect(config).toEqual({
      version: 1,
      defaultOrganization: 'contoso',
      organizations: {
        contoso: {
          project: 'Payments',
          auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' },
        },
        fabrikam: { project: null, auth: { method: 'pat' } },
      },
    })
    expect(await readFile(join(dir, CONFIG_FILE), 'utf8')).not.toContain(FAKE_PAT)
    expect(JSON.parse(await readFile(join(dir, CREDENTIALS_FILE), 'utf8'))).toEqual({
      version: 1,
      pats: { fabrikam: FAKE_PAT },
    })
  })

  test('files are 0600 in a 0700 directory, with no temporary files left', async () => {
    const dir = await tempDir()
    await createSettingsStore(dir).save(sample())
    expect((await stat(dir)).mode & 0o777).toBe(0o700)
    expect((await stat(join(dir, CONFIG_FILE))).mode & 0o777).toBe(0o600)
    expect((await stat(join(dir, CREDENTIALS_FILE))).mode & 0o777).toBe(0o600)
    const { readdir } = await import('node:fs/promises')
    expect((await readdir(dir)).sort()).toEqual([CONFIG_FILE, CREDENTIALS_FILE])
  })

  test('no credentials file is written while no token was ever stored', async () => {
    const dir = await tempDir()
    const store = createSettingsStore(dir)
    await store.save(withoutOrganization(sample(), 'fabrikam'))
    await expect(stat(join(dir, CREDENTIALS_FILE))).rejects.toThrow()
  })

  test('a loose credentials file or directory is reported and fixed before writing', async () => {
    const dir = await tempDir()
    const store = createSettingsStore(dir)
    await store.save(sample())
    await chmod(dir, 0o755)
    await chmod(join(dir, CREDENTIALS_FILE), 0o644)
    expect(await store.permissionWarnings()).toHaveLength(2)
    expect((await stat(dir)).mode & 0o777).toBe(0o755)

    const warnings = await store.save(sample())
    expect(warnings).toHaveLength(2)
    expect(warnings.join('\n')).toContain('readable by other users')
    expect(warnings.join('\n')).not.toContain(FAKE_PAT)
    expect((await stat(dir)).mode & 0o777).toBe(0o700)
    expect((await stat(join(dir, CREDENTIALS_FILE))).mode & 0o777).toBe(0o600)
  })

  test('a failed write leaves the old files intact', async () => {
    const dir = await tempDir()
    const store = createSettingsStore(dir)
    await store.save(sample())
    const before = await readFile(join(dir, CONFIG_FILE), 'utf8')
    const beforeCredentials = await readFile(join(dir, CREDENTIALS_FILE), 'utf8')

    await chmod(dir, 0o500)
    await expect(store.save(withoutOrganization(sample(), 'fabrikam'))).rejects.toThrow()
    await chmod(dir, 0o700)

    expect(await readFile(join(dir, CONFIG_FILE), 'utf8')).toBe(before)
    expect(await readFile(join(dir, CREDENTIALS_FILE), 'utf8')).toBe(beforeCredentials)
  })

  test('a malformed file is reported with its path and not overwritten silently', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const cases: Array<[string, string]> = [
      [CONFIG_FILE, '{not json'],
      [CONFIG_FILE, JSON.stringify({ version: 2, organizations: {} })],
      [CONFIG_FILE, JSON.stringify({ version: 1, defaultOrganization: 'x', organizations: {} })],
      [
        CONFIG_FILE,
        JSON.stringify({
          version: 1,
          defaultOrganization: null,
          organizations: { Contoso: { project: null, auth: { method: 'azure-cli' } } },
        }),
      ],
      [
        CONFIG_FILE,
        JSON.stringify({
          version: 1,
          defaultOrganization: null,
          organizations: { contoso: { project: null, auth: { method: 'password' } } },
        }),
      ],
      [CREDENTIALS_FILE, `{"version":1,"pats":{"fabrikam":${JSON.stringify(FAKE_PAT)},`],
      [CREDENTIALS_FILE, JSON.stringify({ version: 1, pats: { fabrikam: 5 } })],
    ]
    for (const [name, contents] of cases) {
      await rm(join(dir, CONFIG_FILE), { force: true })
      await rm(join(dir, CREDENTIALS_FILE), { force: true })
      await writeFile(join(dir, name), contents, { mode: 0o600 })
      const store = createSettingsStore(dir)
      const error = await store.load().then(
        () => null,
        (caught: unknown) => caught,
      )
      expect(isSettingsFileError(error)).toBe(true)
      if (!isSettingsFileError(error)) continue
      expect(error.path).toBe(join(dir, name))
      expect(error.message).toContain(join(dir, name))
      expect(error.message).not.toContain(FAKE_PAT)
      expect(await readFile(join(dir, name), 'utf8')).toBe(contents)

      // setup's "replace it": the invalid file reads as empty, and saving replaces it.
      expect((await store.load({ replaceInvalid: true })).organizations.size).toBe(0)
    }
  })

  test('saving after removing the last token rewrites credentials.json without it', async () => {
    const dir = await tempDir()
    const store = createSettingsStore(dir)
    await store.save(sample())
    await store.save(withoutOrganization(sample(), 'fabrikam'))
    expect(await readFile(join(dir, CREDENTIALS_FILE), 'utf8')).not.toContain(FAKE_PAT)
    expect((await store.load()).organizations.has('fabrikam')).toBe(false)
  })
})
