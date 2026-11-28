import { afterEach, describe, expect, test } from 'bun:test'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runConfig } from './config-command.ts'
import {
  createSettingsStore,
  emptySettings,
  type Settings,
  type SettingsStore,
  withOrganization,
} from './settings.ts'

// Obviously fake.
const FAKE_PAT = 'FAKEpat0Qz9xYw7vUt5sRq3pOn1mLkJ'

const directories: string[] = []
afterEach(async () => {
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function storeWith(settings: Settings): Promise<SettingsStore> {
  const root = await mkdtemp(join(tmpdir(), 'azdiffs-config-'))
  directories.push(root)
  const store = createSettingsStore(join(root, 'azdiffs'))
  await store.save(settings)
  return store
}

function mixed(): Settings {
  let settings = withOrganization(
    emptySettings(),
    'contoso',
    { project: 'Payments', auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' } },
    { token: null, makeDefault: true },
  )
  settings = withOrganization(
    settings,
    'fabrikam',
    { project: null, auth: { method: 'pat' } },
    { token: FAKE_PAT, makeDefault: false },
  )
  settings = withOrganization(
    settings,
    'northwind',
    { project: 'Ops\u001b[2J', auth: { method: 'pat' } },
    { token: null, makeDefault: false },
  )
  return settings
}

function capture(store: SettingsStore) {
  const stdout: string[] = []
  const stderr: string[] = []
  return {
    deps: { store, stdout: (l: string) => stdout.push(l), stderr: (l: string) => stderr.push(l) },
    stdout,
    stderr,
  }
}

/** Every 6-character piece of the token: none may appear in the output. */
function tokenPieces(token: string): string[] {
  return Array.from({ length: token.length - 5 }, (_, index) => token.slice(index, index + 6))
}

describe('azdiffs config', () => {
  test('prints settings for mixed organizations without any part of a token', async () => {
    const store = await storeWith(mixed())
    const c = capture(store)
    expect(await runConfig(null, c.deps)).toBe(0)
    expect(c.stdout).toEqual([
      `Settings: ${store.configPath}`,
      `Tokens:   ${store.credentialsPath}`,
      'Default organization: contoso',
      '',
      'contoso (default)',
      '  project: Payments',
      '  sign-in: Azure CLI (tenant: contoso.onmicrosoft.com)',
      '',
      'fabrikam',
      '  project: all projects',
      '  sign-in: Personal Access Token (stored)',
      '',
      'northwind',
      '  project: Ops',
      '  sign-in: Personal Access Token (missing)',
    ])
    const output = [...c.stdout, ...c.stderr].join('\n')
    for (const piece of tokenPieces(FAKE_PAT)) expect(output).not.toContain(piece)
  })

  test('nothing saved', async () => {
    const store = await storeWith(emptySettings())
    const c = capture(store)
    expect(await runConfig(null, c.deps)).toBe(0)
    expect(c.stdout.at(-1)).toBe('Nothing is saved yet. Run: npx azdiffs setup')
  })

  test('warns about a credentials file other users can read', async () => {
    const store = await storeWith(mixed())
    await chmod(store.credentialsPath, 0o644)
    const c = capture(store)
    expect(await runConfig(null, c.deps)).toBe(0)
    expect(c.stderr.join('\n')).toContain('readable by other users')
  })

  test('--remove deletes the organization and its token and fixes the default', async () => {
    const store = await storeWith(mixed())
    const c = capture(store)
    expect(await runConfig('contoso', c.deps)).toBe(0)
    expect(c.stdout).toEqual(['Removed contoso.', 'Default organization: fabrikam'])

    const d = capture(store)
    expect(await runConfig('fabrikam', d.deps)).toBe(0)
    expect(d.stdout[0]).toBe('Removed fabrikam and its stored token.')
    expect(await readFile(store.credentialsPath, 'utf8')).not.toContain(FAKE_PAT)
    const saved = await store.load()
    expect([...saved.organizations.keys()]).toEqual(['northwind'])
    expect(saved.tokens.has('fabrikam')).toBe(false)
  })

  test('--remove of an unknown organization exits 1', async () => {
    const store = await storeWith(mixed())
    const c = capture(store)
    expect(await runConfig('unknown-org', c.deps)).toBe(1)
    expect(c.stderr).toEqual(['unknown-org is not saved. Run azdiffs config to see what is.'])
  })

  test('an invalid file is reported with its path', async () => {
    const store = await storeWith(mixed())
    await writeFile(store.credentialsPath, `{"version":1,"pats":{"fabrikam":"${FAKE_PAT}"`)
    const c = capture(store)
    expect(await runConfig(null, c.deps)).toBe(1)
    expect(c.stderr[0]).toContain(store.credentialsPath)
    expect(c.stderr.join('\n')).not.toContain(FAKE_PAT)
  })
})
