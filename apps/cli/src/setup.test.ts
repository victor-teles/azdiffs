import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FetchLike } from '@azdiffs/azure-devops'
import { AzCliError } from '@azdiffs/azure-devops/az-cli'
import type { SetupOptions } from './args.ts'
import { PromptCancelledError, type Prompts } from './prompts/index.ts'
import type { SelectPromptOptions } from './prompts/select.ts'
import {
  CONFIG_FILE,
  createSettingsStore,
  emptySettings,
  type SettingsStore,
  withOrganization,
} from './settings.ts'
import { patRefusedMessage, runSetup, type SetupDependencies } from './setup.ts'

// Obviously fake tokens and names.
const FAKE_PAT = 'fake-pat-for-setup-tests-0000'
const FAKE_BAD_PAT = 'fake-revoked-pat-for-setup-tests'
const azToken = (tenant: string | null): string => `fake-az-token-${tenant ?? 'home'}`
const basic = (pat: string): string => `Basic ${Buffer.from(`:${pat}`).toString('base64')}`

const directories: string[] = []
afterEach(async () => {
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function tempStore(): Promise<SettingsStore> {
  const root = await mkdtemp(join(tmpdir(), 'azdiffs-setup-'))
  directories.push(root)
  return createSettingsStore(join(root, 'azdiffs'))
}

const CANCEL = Symbol('cancel')
type Answer = unknown

/** Prompts that answer from a script and record what they were asked. */
function scripted(answers: Answer[]) {
  const asked: string[] = []
  const selects: Array<SelectPromptOptions<unknown>> = []
  const next = (kind: string, message: string): unknown => {
    asked.push(`${kind}: ${message}`)
    if (answers.length === 0) throw new Error(`no scripted answer for ${kind} "${message}"`)
    const answer = answers.shift()
    if (answer === CANCEL) throw new PromptCancelledError('ctrl-c')
    return answer
  }
  const prompts: Prompts = {
    text: async (options) => next('text', options.message) as string,
    secret: async (options) => next('secret', options.message) as string,
    select: async <T>(options: SelectPromptOptions<T>) => {
      selects.push(options as SelectPromptOptions<unknown>)
      const answer = next('select', options.message)
      // A label picks the item with that label; anything else is the value itself.
      const byLabel = options.items.find((item) => item.label === answer)
      return (byLabel === undefined ? answer : byLabel.value) as T
    },
  }
  return { prompts, asked, selects, remaining: () => answers.length }
}

interface OrgFixture {
  /** Authorization header values the organization accepts. */
  accepts: string[]
  projects: string[]
}

/** A fake Azure DevOps: connectionData and the project list per organization. */
function fakeAzureDevOps(organizations: Record<string, OrgFixture>) {
  const requests: string[] = []
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(String(input))
    const authorization = new Headers(init.headers).get('authorization') ?? ''
    requests.push(`${url.origin}${url.pathname} ${authorization}`)
    const [organization, ...rest] = url.pathname.split('/').slice(1)
    const fixture = organizations[organization ?? '']
    if (url.origin !== 'https://dev.azure.com' || fixture === undefined) {
      return new Response('{"message":"not found"}', {
        status: 404,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (!fixture.accepts.includes(authorization)) {
      return new Response('{"message":"TF400813"}', {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    }
    const path = rest.join('/')
    const body =
      path === '_apis/connectionData'
        ? {
            authenticatedUser: {
              id: '11111111-2222-3333-4444-555555555555',
              providerDisplayName: 'Test User',
            },
          }
        : { value: fixture.projects.map((name, index) => ({ id: String(index), name })) }
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  }
  return { fetch, requests }
}

function deps(
  store: SettingsStore,
  prompts: Prompts | null,
  azure: ReturnType<typeof fakeAzureDevOps>,
  options: { env?: Record<string, string>; az?: (tenant: string | null) => AzCliError | null } = {},
) {
  const stdout: string[] = []
  const stderr: string[] = []
  const tenants: Array<string | null> = []
  const value: SetupDependencies = {
    prompts,
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
    env: options.env ?? {},
    store,
    fetch: azure.fetch,
    getAzCliToken: async (tenant) => {
      tenants.push(tenant)
      const failure = options.az?.(tenant) ?? null
      if (failure !== null) throw failure
      return { accessToken: azToken(tenant), expiresAt: Date.now() + 3_600_000, tenantId: 't' }
    },
  }
  return { value, stdout, stderr, tenants, all: () => [...stdout, ...stderr].join('\n') }
}

const NO_FLAGS: SetupOptions = { organization: null, project: undefined, auth: null, tenant: null }
const AZ_LABEL = 'Azure CLI (uses your "az login" session; nothing is stored)'
const PAT_LABEL = 'Personal Access Token (stored on this computer)'

async function files(store: SettingsStore): Promise<string[]> {
  return readdir(store.directory).catch(() => [])
}

describe('setup wizard', () => {
  test('Azure CLI: organization, method, verification, project, save', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({
      contoso: { accepts: [`Bearer ${azToken(null)}`], projects: ['Payments', 'Web'] },
    })
    const script = scripted(['https://dev.azure.com/Contoso/', AZ_LABEL, 'Payments'])
    const d = deps(store, script.prompts, azure)

    const result = await runSetup(NO_FLAGS, d.value)
    expect(result.kind).toBe('saved')
    expect(script.asked).toEqual([
      'text: Organization',
      'select: Sign-in method',
      'select: Default project',
    ])
    // The method list offers the Azure CLI first and preselects it.
    const method = script.selects[0]
    expect(method?.items.map((item) => item.label)).toEqual([AZ_LABEL, PAT_LABEL])
    expect(typeof method?.initial === 'function' && method.initial('azure-cli')).toBe(true)
    // Projects: type-to-filter, "All projects" first.
    const project = script.selects[1]
    expect(project?.filter).toBe(true)
    expect(project?.items.map((item) => item.label)).toEqual(['All projects', 'Payments', 'Web'])

    expect(d.stdout).toContain('Signed in to contoso as Test User')
    expect(d.stdout.at(-1)).toBe('Next: npx azdiffs')
    expect(await files(store)).toEqual([CONFIG_FILE])
    expect(JSON.parse(await readFile(store.configPath, 'utf8'))).toEqual({
      version: 1,
      defaultOrganization: 'contoso',
      organizations: {
        contoso: { project: 'Payments', auth: { method: 'azure-cli', tenant: null } },
      },
    })
    // Verified with both reads before saving.
    expect(azure.requests).toEqual([
      `https://dev.azure.com/contoso/_apis/connectionData Bearer ${azToken(null)}`,
      `https://dev.azure.com/contoso/_apis/projects Bearer ${azToken(null)}`,
    ])
  })

  test('PAT: token page and scopes, hidden prompt, Basic only to dev.azure.com, stored 0600', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: ['Api'] } })
    const script = scripted(['fabrikam', PAT_LABEL, FAKE_PAT, 'All projects'])
    const d = deps(store, script.prompts, azure)

    expect((await runSetup(NO_FLAGS, d.value)).kind).toBe('saved')
    expect(script.asked).toEqual([
      'text: Organization',
      'select: Sign-in method',
      'secret: Personal Access Token',
      'select: Default project',
    ])
    expect(d.stdout).toContain(
      'Create a token at https://dev.azure.com/fabrikam/_usersSettings/tokens with these scopes:',
    )
    expect(d.stdout.join('\n')).toContain('Code: Read & write')
    expect(d.stdout.join('\n')).toContain('Code: Read (enough for read-only use)')
    expect(d.all()).not.toContain(FAKE_PAT)
    expect(d.all()).not.toContain(basic(FAKE_PAT).slice(6, 20))
    expect(d.tenants).toEqual([])
    expect(azure.requests.every((request) => request.startsWith('https://dev.azure.com/'))).toBe(
      true,
    )

    const config = await readFile(store.configPath, 'utf8')
    expect(config).not.toContain(FAKE_PAT)
    expect(JSON.parse(config).organizations).toEqual({
      fabrikam: { project: null, auth: { method: 'pat' } },
    })
    expect(JSON.parse(await readFile(store.credentialsPath, 'utf8'))).toEqual({
      version: 1,
      pats: { fabrikam: FAKE_PAT },
    })
  })

  test('Azure CLI refused by the organization → enter a tenant → success', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({
      contoso: { accepts: [`Bearer ${azToken('contoso.onmicrosoft.com')}`], projects: ['Web'] },
    })
    const script = scripted([
      'contoso',
      AZ_LABEL,
      'Enter a tenant (GUID or domain)',
      'contoso.onmicrosoft.com',
      'Web',
    ])
    const d = deps(store, script.prompts, azure)

    expect((await runSetup(NO_FLAGS, d.value)).kind).toBe('saved')
    expect(script.asked).toEqual([
      'text: Organization',
      'select: Sign-in method',
      'select: What next?',
      'text: Tenant',
      'select: Default project',
    ])
    expect(d.stderr[0]).toContain('did not accept your Azure CLI sign-in for contoso')
    expect(d.tenants).toEqual([null, 'contoso.onmicrosoft.com'])
    expect(JSON.parse(await readFile(store.configPath, 'utf8')).organizations.contoso).toEqual({
      project: 'Web',
      auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' },
    })
  })

  test('an Azure CLI failure shows the start-up guidance and offers Retry or Back', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({
      contoso: { accepts: [`Bearer ${azToken(null)}`], projects: [] },
    })
    let failures = 1
    const script = scripted(['contoso', AZ_LABEL, 'Retry', 'All projects'])
    const d = deps(store, script.prompts, azure, {
      az: () => (failures-- > 0 ? new AzCliError('not-logged-in', 'x') : null),
    })
    expect((await runSetup(NO_FLAGS, d.value)).kind).toBe('saved')
    expect(d.stderr).toEqual([
      'Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)',
    ])
    expect(script.selects[1]?.items.map((item) => item.label)).toEqual(['Retry', 'Back'])
  })

  test('a refused PAT explains and returns to the method choice', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: [] } })
    const script = scripted([
      'fabrikam',
      PAT_LABEL,
      FAKE_BAD_PAT,
      PAT_LABEL,
      FAKE_PAT,
      'All projects',
    ])
    const d = deps(store, script.prompts, azure)
    expect((await runSetup(NO_FLAGS, d.value)).kind).toBe('saved')
    expect(script.asked.filter((asked) => asked === 'select: Sign-in method')).toHaveLength(2)
    expect(d.stderr).toEqual([patRefusedMessage('fabrikam')])
    expect(patRefusedMessage('fabrikam')).toBe(
      'That token was not accepted. Check that it belongs to fabrikam, has not expired, and includes Code (Read).',
    )
    expect(d.all()).not.toContain(FAKE_BAD_PAT)
    expect(JSON.parse(await readFile(store.credentialsPath, 'utf8')).pats).toEqual({
      fabrikam: FAKE_PAT,
    })
  })

  test('Ctrl+C at any step exits without saving anything', async () => {
    const steps = ['fabrikam', PAT_LABEL, FAKE_PAT, 'All projects']
    for (let at = 0; at < steps.length; at++) {
      const store = await tempStore()
      const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: [] } })
      const script = scripted([...steps.slice(0, at), CANCEL])
      const d = deps(store, script.prompts, azure)
      expect(await runSetup(NO_FLAGS, d.value)).toEqual({ kind: 'exit', code: 130 })
      expect(d.stderr.at(-1)).toBe('Setup cancelled. Nothing was saved.')
      expect(await files(store)).toEqual([])
    }

    // With an existing organization, cancelling at the default question changes nothing.
    const store = await tempStore()
    const existing = withOrganization(
      emptySettings(),
      'contoso',
      { project: null, auth: { method: 'azure-cli', tenant: null } },
      { token: null, makeDefault: true },
    )
    await store.save(existing)
    const before = await readFile(store.configPath, 'utf8')
    const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: [] } })
    const d = deps(store, scripted([...steps, CANCEL]).prompts, azure)
    expect(await runSetup(NO_FLAGS, d.value)).toEqual({ kind: 'exit', code: 130 })
    expect(await readFile(store.configPath, 'utf8')).toBe(before)
    expect(await files(store)).toEqual([CONFIG_FILE])
  })

  test('a second organization keeps the first, and asks about the default (yes by default)', async () => {
    const store = await tempStore()
    await store.save(
      withOrganization(
        emptySettings(),
        'contoso',
        { project: 'Payments', auth: { method: 'azure-cli', tenant: null } },
        { token: null, makeDefault: true },
      ),
    )
    const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: ['Api'] } })
    const script = scripted(['fabrikam', PAT_LABEL, FAKE_PAT, 'Api', 'No, keep contoso'])
    const d = deps(store, script.prompts, azure)
    expect((await runSetup(NO_FLAGS, d.value)).kind).toBe('saved')
    const question = script.selects.at(-1)
    expect(question?.message).toBe('Make fabrikam the default organization?')
    expect(question?.items[0]?.label).toBe('Yes')

    const saved = await store.load()
    expect(saved.defaultOrganization).toBe('contoso')
    expect([...saved.organizations.keys()]).toEqual(['contoso', 'fabrikam'])
    expect(saved.organizations.get('contoso')?.project).toBe('Payments')
  })

  test('flags prefill and skip their steps; the saved project is preselected', async () => {
    const store = await tempStore()
    await store.save(
      withOrganization(
        emptySettings(),
        'contoso',
        { project: 'Web', auth: { method: 'azure-cli', tenant: null } },
        { token: null, makeDefault: true },
      ),
    )
    const azure = fakeAzureDevOps({
      contoso: { accepts: [`Bearer ${azToken(null)}`], projects: ['Payments', 'Web'] },
    })
    const script = scripted(['Web'])
    const d = deps(store, script.prompts, azure)
    const result = await runSetup(
      { organization: 'contoso', project: undefined, auth: 'azure-cli', tenant: null },
      d.value,
    )
    expect(result.kind).toBe('saved')
    expect(script.asked).toEqual(['select: Default project'])
    const initial = script.selects[0]?.initial
    expect(typeof initial === 'function' && initial('Web')).toBe(true)
  })

  test('switching an organization from PAT to Azure CLI deletes its stored token', async () => {
    const store = await tempStore()
    await store.save(
      withOrganization(
        emptySettings(),
        'fabrikam',
        { project: null, auth: { method: 'pat' } },
        { token: FAKE_PAT, makeDefault: true },
      ),
    )
    const azure = fakeAzureDevOps({
      fabrikam: { accepts: [`Bearer ${azToken(null)}`], projects: [] },
    })
    const script = scripted(['fabrikam', AZ_LABEL, 'All projects'])
    expect((await runSetup(NO_FLAGS, deps(store, script.prompts, azure).value)).kind).toBe('saved')
    expect(await readFile(store.credentialsPath, 'utf8')).not.toContain(FAKE_PAT)
    expect((await store.load()).tokens.has('fabrikam')).toBe(false)
  })

  test('an invalid settings file is reported and replaced only when the user agrees', async () => {
    const store = await tempStore()
    await store.save(emptySettings())
    await writeFile(store.configPath, '{broken', { mode: 0o600 })
    const azure = fakeAzureDevOps({
      contoso: { accepts: [`Bearer ${azToken(null)}`], projects: [] },
    })

    const no = scripted(['Cancel'])
    const declined = deps(store, no.prompts, azure)
    expect(await runSetup(NO_FLAGS, declined.value)).toEqual({ kind: 'exit', code: 1 })
    expect(declined.stderr[0]).toContain(store.configPath)
    expect(await readFile(store.configPath, 'utf8')).toBe('{broken')

    const yes = scripted(['Replace it', 'contoso', AZ_LABEL, 'All projects'])
    expect((await runSetup(NO_FLAGS, deps(store, yes.prompts, azure).value)).kind).toBe('saved')
    expect((await store.load()).organizations.has('contoso')).toBe(true)
  })
})

describe('non-interactive setup', () => {
  test('all flags with the Azure CLI', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({
      contoso: {
        accepts: [`Bearer ${azToken('contoso.onmicrosoft.com')}`],
        projects: ['Payments'],
      },
    })
    const d = deps(store, null, azure)
    const result = await runSetup(
      {
        organization: 'contoso',
        project: 'payments',
        auth: 'azure-cli',
        tenant: 'contoso.onmicrosoft.com',
      },
      d.value,
    )
    expect(result.kind).toBe('saved')
    expect((await store.load()).organizations.get('contoso')).toEqual({
      project: 'Payments',
      auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' },
    })
  })

  test('--auth pat reads AZDIFFS_PAT, and every value given by flags skips the prompts', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({ fabrikam: { accepts: [basic(FAKE_PAT)], projects: [] } })
    const script = scripted([])
    const d = deps(store, script.prompts, azure, { env: { AZDIFFS_PAT: ` ${FAKE_PAT}\n` } })
    const result = await runSetup(
      { organization: 'fabrikam', project: null, auth: 'pat', tenant: null },
      d.value,
    )
    expect(result.kind).toBe('saved')
    expect(script.asked).toEqual([])
    expect((await store.load()).tokens.get('fabrikam')).toBe(FAKE_PAT)
    expect(d.all()).not.toContain(FAKE_PAT)
  })

  test('missing --org or --auth: one line naming what is missing, exit 2', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({})
    for (const [options, expected] of [
      [
        NO_FLAGS,
        'azdiffs setup needs --org <name> and --auth <azure-cli|pat> when it cannot ask in a terminal.',
      ],
      [
        { ...NO_FLAGS, auth: 'azure-cli' },
        'azdiffs setup needs --org <name> when it cannot ask in a terminal.',
      ],
      [
        { ...NO_FLAGS, organization: 'contoso' },
        'azdiffs setup needs --auth <azure-cli|pat> when it cannot ask in a terminal.',
      ],
    ] as const) {
      const d = deps(store, null, azure)
      expect(await runSetup(options, d.value)).toEqual({ kind: 'exit', code: 2 })
      expect(d.stderr).toEqual([expected])
    }
    expect(azure.requests).toEqual([])
    expect(await files(store)).toEqual([])
  })

  test('--auth pat without AZDIFFS_PAT exits 2', async () => {
    const store = await tempStore()
    const d = deps(store, null, fakeAzureDevOps({}))
    expect(
      await runSetup(
        { organization: 'fabrikam', project: null, auth: 'pat', tenant: null },
        d.value,
      ),
    ).toEqual({ kind: 'exit', code: 2 })
    expect(d.stderr).toEqual([
      '--auth pat reads the token from the AZDIFFS_PAT environment variable, which is not set.',
    ])
  })

  test('validation failure exits 1 and saves nothing', async () => {
    const store = await tempStore()
    const azure = fakeAzureDevOps({
      fabrikam: { accepts: [basic(FAKE_PAT)], projects: ['Api'] },
      contoso: { accepts: [], projects: [] },
    })
    const refused = deps(store, null, azure, { env: { AZDIFFS_PAT: FAKE_BAD_PAT } })
    expect(
      await runSetup(
        { organization: 'fabrikam', project: null, auth: 'pat', tenant: null },
        refused.value,
      ),
    ).toEqual({ kind: 'exit', code: 1 })
    expect(refused.stderr).toEqual([patRefusedMessage('fabrikam'), 'Nothing was saved.'])

    const noProject = deps(store, null, azure, { env: { AZDIFFS_PAT: FAKE_PAT } })
    expect(
      await runSetup(
        { organization: 'fabrikam', project: 'Missing', auth: 'pat', tenant: null },
        noProject.value,
      ),
    ).toEqual({ kind: 'exit', code: 1 })

    const azRefused = deps(store, null, azure)
    expect(
      await runSetup(
        { organization: 'contoso', project: null, auth: 'azure-cli', tenant: null },
        azRefused.value,
      ),
    ).toEqual({ kind: 'exit', code: 1 })
    expect(azRefused.stderr[0]).toContain('--tenant')

    const azMissing = deps(store, null, azure, {
      az: () => new AzCliError('not-installed', 'x'),
    })
    expect(
      await runSetup(
        { organization: 'contoso', project: null, auth: 'azure-cli', tenant: null },
        azMissing.value,
      ),
    ).toEqual({ kind: 'exit', code: 1 })
    expect(azMissing.stderr[0]).toBe(
      'Azure CLI not found. Install it (https://aka.ms/azure-cli), then run: az login',
    )

    expect(await files(store)).toEqual([])
  })
})
