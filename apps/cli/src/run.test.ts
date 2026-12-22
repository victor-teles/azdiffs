import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FetchLike } from '@azdiffs/azure-devops'
import { AzCliError, type AzCliToken } from '@azdiffs/azure-devops/az-cli'
import type { PromptIO } from './prompts/index.ts'
import { type RunDependencies, type RunResult, run } from './run.ts'
import { type RunningServer, startServer } from './server.ts'
import { createSettingsStore } from './settings.ts'
import { fakeTerminal, KEY as KEYS } from './testing/fake-terminal.ts'

const KEY = 'fake-launch-key-for-run-tests-000000000000'
const FAKE_TOKEN = 'fake-access-token-for-run-tests'

// Obviously fake.
const FAKE_PAT = 'fake-pat-for-run-tests'
const FAKE_BASIC = `Basic ${Buffer.from(`:${FAKE_PAT}`).toString('base64')}`

interface Recorder {
  deps: RunDependencies
  stdout: string[]
  stderr: string[]
  opened: string[]
  tenants: Array<string | null>
  requests: string[]
  configDir: string
}

const USER_ID = '11111111-2222-3333-4444-555555555555'

/** A pull request list item (hand-written fixture) with `reviewerId` as a reviewer. */
function queuePullRequest(
  id: number,
  project: string,
  reviewerId: string,
  extra: Record<string, unknown> = {},
) {
  return {
    pullRequestId: id,
    title: `Fixture change ${id}`,
    status: 'active',
    createdBy: { id: 'author-id', displayName: 'Ada Example' },
    creationDate: '2026-11-20T10:00:00Z',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    reviewers: [{ id: reviewerId, displayName: 'Test User', vote: 0 }],
    repository: {
      id: `repo-${project}`,
      name: 'payments-api',
      project: { id: 'p', name: project },
    },
    ...extra,
  }
}

/** One saved Azure CLI organization, `contoso`, as the default. */
const CONTOSO_CONFIG = {
  version: 1,
  defaultOrganization: 'contoso',
  organizations: { contoso: { project: null, auth: { method: 'azure-cli', tenant: null } } },
}

interface RecorderOptions {
  openResult?: boolean
  token?: AzCliToken | AzCliError
  env?: Record<string, string>
  /** config.json contents (null: no file). */
  config?: unknown
  /** credentials.json contents (null: no file). */
  credentials?: unknown
  terminal?: PromptIO | null
  /** Answers Azure DevOps requests the CLI makes itself. */
  azureDevOps?: (url: string, authorization: string | null) => Response
}

const tempDirs: string[] = []

function recorder({
  openResult = true,
  token,
  env = {},
  config = CONTOSO_CONFIG,
  credentials = null,
  terminal = null,
  azureDevOps = () => new Response('{}', { status: 404 }),
}: RecorderOptions = {}): Recorder {
  const stdout: string[] = []
  const stderr: string[] = []
  const opened: string[] = []
  const tenants: Array<string | null> = []
  const requests: string[] = []
  const root = mkdtempSync(join(tmpdir(), 'azdiffs-run-'))
  tempDirs.push(root)
  const configDir = join(root, 'azdiffs')
  mkdirSync(configDir, { mode: 0o700 })
  if (config !== null) {
    writeFileSync(join(configDir, 'config.json'), JSON.stringify(config), { mode: 0o600 })
  }
  if (credentials !== null) {
    writeFileSync(join(configDir, 'credentials.json'), JSON.stringify(credentials), {
      mode: 0o600,
    })
  }
  const fetch: FetchLike = async (input, init) => {
    const authorization = new Headers(init.headers).get('authorization')
    requests.push(`${String(input)} ${authorization}`)
    return azureDevOps(String(input), authorization)
  }
  return {
    stdout,
    stderr,
    opened,
    tenants,
    requests,
    configDir,
    deps: {
      version: '1.2.3',
      webRoot: null,
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
      openBrowser: async (url) => {
        opened.push(url)
        return openResult
      },
      env,
      getAzCliToken: async (tenant) => {
        tenants.push(tenant)
        const result = token ?? {
          accessToken: FAKE_TOKEN,
          expiresAt: Date.now() + 3_600_000,
          tenantId: 'fake-tenant',
        }
        if (result instanceof AzCliError) throw result
        return result
      },
      loadLaunchKey: async () => KEY,
      settings: createSettingsStore(configDir),
      terminal,
      fetch,
    },
  }
}

async function unreachable(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/api/health`).then(
    () => false,
    () => true,
  )
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function track(result: RunResult): RunResult {
  if (result.kind === 'serving') cleanups.push(() => result.server.close())
  return result
}

async function listenForeign(): Promise<Server> {
  const foreign = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ name: 'something-else' }))
  })
  await new Promise<void>((resolve) => foreign.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => new Promise((resolve) => foreign.close(() => resolve())))
  return foreign
}

/** Reserves a free port by listening on 0, then releasing it. */
async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  // A TCP listener's address() is always an AddressInfo, never a pipe name.
  const { port } = probe.address() as AddressInfo
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  return port
}

describe('run', () => {
  test('--version prints the version and exits 0', async () => {
    const r = recorder()
    expect(await run(['--version'], r.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(r.stdout).toEqual(['1.2.3'])
  })

  test('an invalid URL prints one line to stderr, exits 2, and starts nothing', async () => {
    const r = recorder()
    const port = await freePort()
    expect(await run(['not-a-url', '--port', String(port)], r.deps)).toEqual({
      kind: 'exit',
      code: 2,
    })
    expect(r.stderr).toHaveLength(1)
    expect(r.stdout).toEqual([])
    expect(r.tenants).toEqual([])
    expect(await unreachable(port)).toBe(true)
  })

  test('serves and opens the mirrored, re-encoded pull request path', async () => {
    const r = recorder()
    const port = await freePort()
    const result = track(
      await run(
        [
          'https://dev.azure.com/contoso/Big%20Project/_git/api/pullrequest/12?_a=files',
          '-p',
          String(port),
        ],
        r.deps,
      ),
    )
    expect(result.kind).toBe('serving')
    const url = `http://127.0.0.1:${port}/contoso/Big%20Project/_git/api/pullrequest/12`
    expect(r.opened).toEqual([`${url}#key=${KEY}`])
    expect(r.stdout[0]).toBe('Signed in via Azure CLI (tenant fake-tenant)')
    expect(r.stdout[1]).toBe(`azdiffs is serving ${url}`)
    const health = await fetch(`http://127.0.0.1:${port}/api/health`)
    expect(await health.json()).toEqual({ name: 'azdiffs', version: '1.2.3' })
  })

  test('--no-open prints the URL with the launch key without opening a browser', async () => {
    const r = recorder()
    const port = await freePort()
    track(await run(['--web', '--no-open', '--port', String(port)], r.deps))
    expect(r.opened).toEqual([])
    expect(r.stdout[1]).toBe(`azdiffs is serving http://127.0.0.1:${port}/#key=${KEY}`)
  })

  test('the token endpoint reuses the start-up token and never prints it', async () => {
    const r = recorder()
    const port = await freePort()
    track(await run(['--web', '--no-open', '--port', String(port)], r.deps))
    const response = await fetch(`http://127.0.0.1:${port}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-azdiffs-key': KEY },
      body: JSON.stringify({ organization: 'contoso' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      authorization: `Bearer ${FAKE_TOKEN}`,
      method: 'azure-cli',
    })
    expect(r.tenants).toEqual([null])
    expect([...r.stdout, ...r.stderr].join('\n')).not.toContain(FAKE_TOKEN)
  })

  test('the server offers the injected AI tools behind the launch key; none without them', async () => {
    const tool = {
      id: 'claude',
      name: 'Claude Code',
      provider: 'Anthropic',
      executable: '/fake/claude',
    } as const
    const withAi = recorder()
    const port = await freePort()
    track(
      await run(['--web', '--no-open', '--port', String(port)], {
        ...withAi.deps,
        ai: {
          detectTools: async () => [tool],
          summarize: async () => ({ kind: 'error', error: 'failed' }),
        },
      }),
    )
    const ask = (key: string, at = port) =>
      fetch(`http://127.0.0.1:${at}/api/ai/tools`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-azdiffs-key': key },
        body: '{}',
      })
    expect((await ask('wrong')).status).toBe(403)
    const answer = await ask(KEY)
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({
      tools: [
        {
          id: 'claude',
          name: 'Claude Code',
          provider: 'Anthropic',
          models: [
            { id: 'opus', name: 'Opus' },
            { id: 'sonnet', name: 'Sonnet' },
            { id: 'haiku', name: 'Haiku' },
          ],
        },
      ],
    })

    const without = recorder()
    const otherPort = await freePort()
    track(await run(['--web', '--no-open', '--port', String(otherPort)], without.deps))
    expect(await (await ask(KEY, otherPort)).json()).toEqual({ tools: [] })
  })

  test('--tenant, then AZDIFFS_TENANT, choose the tenant', async () => {
    const flag = recorder({ env: { AZDIFFS_TENANT: 'env.example.com' } })
    track(
      await run(
        ['--web', '--no-open', '--port', String(await freePort()), '--tenant', 'flag.example.com'],
        flag.deps,
      ),
    )
    expect(flag.tenants).toEqual(['flag.example.com'])

    const env = recorder({ env: { AZDIFFS_TENANT: 'env.example.com' } })
    track(await run(['--web', '--no-open', '--port', String(await freePort())], env.deps))
    expect(env.tenants).toEqual(['env.example.com'])
  })

  test('an invalid AZDIFFS_TENANT exits 2 without asking az', async () => {
    const r = recorder({ env: { AZDIFFS_TENANT: 'not a tenant' } })
    expect(await run(['--web', '--no-open', '--port', String(await freePort())], r.deps)).toEqual({
      kind: 'exit',
      code: 2,
    })
    expect(r.tenants).toEqual([])
  })

  test('each Azure CLI failure prints its guidance, exits 1 and starts no server', async () => {
    const cases: Array<[AzCliError, string]> = [
      [
        new AzCliError('not-installed', 'Azure CLI not found'),
        'Azure CLI not found. Install it (https://aka.ms/azure-cli), then run: az login',
      ],
      [
        new AzCliError('not-logged-in', "Please run 'az login' to setup account."),
        'Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)',
      ],
      [
        new AzCliError('timeout', 'The Azure CLI did not answer within 30 seconds'),
        'Azure CLI: The Azure CLI did not answer within 30 seconds',
      ],
      [
        new AzCliError('failed', 'AADSTS700082: The refresh token\nhas expired'),
        'Azure CLI: AADSTS700082: The refresh token has expired',
      ],
    ]
    for (const [error, message] of cases) {
      const r = recorder({ token: error })
      const port = await freePort()
      expect(await run(['--web', '--port', String(port)], r.deps)).toEqual({
        kind: 'exit',
        code: 1,
      })
      expect(r.stderr).toEqual([message])
      expect(r.opened).toEqual([])
      expect(await unreachable(port)).toBe(true)
    }
  })

  test('a browser that fails to open is not fatal', async () => {
    const r = recorder({ openResult: false })
    const port = await freePort()
    const result = track(await run(['--web', '--port', String(port)], r.deps))
    expect(result.kind).toBe('serving')
    expect(r.stdout.join('\n')).toContain('Could not open a browser')
  })

  test('a second invocation reuses the running instance and exits 0', async () => {
    const first: RunningServer = await startServer({ version: '1.2.3', webRoot: null }, 0)
    cleanups.push(() => first.close())

    // The sign-in check is skipped: this Azure CLI would fail.
    const r = recorder({ token: new AzCliError('not-logged-in', 'x') })
    const result = await run(
      ['/contoso/Payments/_git/api/pullrequest/5', '--port', String(first.port)],
      r.deps,
    )
    expect(result).toEqual({ kind: 'exit', code: 0 })
    expect(r.opened).toEqual([`${first.origin}/contoso/Payments/_git/api/pullrequest/5#key=${KEY}`])
    expect(r.stdout[0]).toBe(`azdiffs is already running at ${first.origin}`)
    expect(r.tenants).toEqual([])
  })

  test('a port held by another program exits 1 and suggests --port', async () => {
    const foreign = await listenForeign()
    // A TCP listener's address() is always an AddressInfo, never a pipe name.
    const { port } = foreign.address() as AddressInfo

    const r = recorder()
    expect(await run(['--web', '--port', String(port)], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toHaveLength(1)
    expect(r.stderr[0]).toContain('--port')
    expect(r.opened).toEqual([])
  })
})

describe('run: how saved settings are used', () => {
  const PAT_URL = 'https://dev.azure.com/fabrikam/Web/_git/site/pullrequest/7'
  const PAT_CONFIG = {
    version: 1,
    defaultOrganization: 'fabrikam',
    organizations: {
      contoso: { project: null, auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' } },
      fabrikam: { project: 'Web', auth: { method: 'pat' } },
    },
  }
  const PAT_CREDENTIALS = { version: 1, pats: { fabrikam: FAKE_PAT } }
  const CONNECTION_DATA = JSON.stringify({
    authenticatedUser: {
      id: '11111111-2222-3333-4444-555555555555',
      providerDisplayName: 'Test User',
    },
  })
  const acceptsPat = (_url: string, authorization: string | null): Response =>
    authorization === FAKE_BASIC
      ? new Response(CONNECTION_DATA, { headers: { 'content-type': 'application/json' } })
      : new Response('{"message":"TF400813"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })

  async function token(port: number, organization: string | null): Promise<unknown> {
    const response = await fetch(`http://127.0.0.1:${port}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-azdiffs-key': KEY },
      body: JSON.stringify({ organization }),
    })
    return response.json()
  }

  test('<url> of a saved PAT organization: validated with connectionData, served as Basic', async () => {
    const r = recorder({
      config: PAT_CONFIG,
      credentials: PAT_CREDENTIALS,
      azureDevOps: acceptsPat,
    })
    const port = await freePort()
    const result = track(await run([PAT_URL, '--no-open', '--port', String(port)], r.deps))
    expect(result.kind).toBe('serving')
    expect(r.stdout[0]).toBe('Signed in to fabrikam as Test User via PAT')
    expect(r.requests).toEqual([
      `https://dev.azure.com/fabrikam/_apis/connectionData?api-version=7.1-preview.1 ${FAKE_BASIC}`,
    ])
    expect(r.tenants).toEqual([])
    expect(await token(port, 'fabrikam')).toEqual({
      authorization: FAKE_BASIC,
      expiresAt: null,
      method: 'pat',
    })
    // Another organization, and account-level calls, never get the PAT.
    expect(await token(port, 'contoso')).toMatchObject({ method: 'azure-cli' })
    expect(await token(port, null)).toMatchObject({ method: 'azure-cli' })
    expect(r.tenants).toEqual(['contoso.onmicrosoft.com', null])
    expect([...r.stdout, ...r.stderr].join('\n')).not.toContain(FAKE_PAT)
  })

  test('<url> of a saved PAT organization whose token was revoked exits 1', async () => {
    const r = recorder({
      config: PAT_CONFIG,
      credentials: { version: 1, pats: { fabrikam: 'fake-revoked-pat' } },
      azureDevOps: acceptsPat,
    })
    const port = await freePort()
    expect(await run([PAT_URL, '--port', String(port)], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual([
      'The saved token for fabrikam was not accepted: it may have expired or been revoked. Run: npx azdiffs setup --org fabrikam',
    ])
    expect(await unreachable(port)).toBe(true)
  })

  test('<url> of a saved Azure CLI organization uses its saved tenant', async () => {
    const r = recorder({ config: PAT_CONFIG, credentials: PAT_CREDENTIALS })
    track(
      await run(
        [
          'https://dev.azure.com/contoso/P/_git/r/pullrequest/1',
          '--no-open',
          '--port',
          String(await freePort()),
        ],
        r.deps,
      ),
    )
    expect(r.tenants).toEqual(['contoso.onmicrosoft.com'])
    expect(r.requests).toEqual([])
  })

  test('<url> of an organization that is not saved: the Azure CLI, as before setup existed', async () => {
    const r = recorder({ config: null })
    const result = track(
      await run(
        [
          'https://dev.azure.com/other-org/P/_git/r/pullrequest/1',
          '--no-open',
          '--port',
          String(await freePort()),
        ],
        r.deps,
      ),
    )
    expect(result.kind).toBe('serving')
    expect(r.stdout[0]).toBe('Signed in via Azure CLI (tenant fake-tenant)')
  })

  test('<url> of an organization that is not saved, Azure CLI failing: points to setup', async () => {
    const r = recorder({ config: null, token: new AzCliError('not-logged-in', 'x') })
    expect(
      await run(['https://dev.azure.com/other-org/P/_git/r/pullrequest/1', '--port', '1'], r.deps),
    ).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual([
      'Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)',
      'No sign-in for other-org. Run: npx azdiffs setup --org other-org',
    ])
  })

  test('--web with saved settings: the home page, checked with the default organization', async () => {
    const r = recorder({
      config: PAT_CONFIG,
      credentials: PAT_CREDENTIALS,
      azureDevOps: acceptsPat,
    })
    const port = await freePort()
    track(await run(['--web', '--no-open', '--port', String(port)], r.deps))
    expect(r.stdout[0]).toBe('Signed in to fabrikam as Test User via PAT')
    expect(r.stdout[1]).toBe(`azdiffs is serving http://127.0.0.1:${port}/#key=${KEY}`)
  })

  test('no URL, nothing saved, not interactive: Run: npx azdiffs setup, exit 1', async () => {
    const r = recorder({ config: null })
    const port = await freePort()
    expect(await run(['--port', String(port)], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual(['Run: npx azdiffs setup'])
    expect(r.tenants).toEqual([])
    expect(await unreachable(port)).toBe(true)
  })

  test('no URL, nothing saved, interactive: the wizard runs, then the picker', async () => {
    const terminal = fakeTerminal([
      `contoso${KEYS.enter}`,
      KEYS.enter, // Azure CLI (preselected)
      KEYS.enter, // All projects
      KEYS.escape, // The picker: quit
    ])
    const r = recorder({
      config: null,
      terminal,
      azureDevOps: (url) =>
        new Response(
          url.includes('connectionData')
            ? CONNECTION_DATA
            : url.includes('/_apis/git/pullrequests')
              ? JSON.stringify({ value: [queuePullRequest(1234, 'Payments', USER_ID)] })
              : '{"value":[{"id":"1","name":"Web"}]}',
          { headers: { 'content-type': 'application/json' } },
        ),
    })
    const port = await freePort()
    expect(await run(['--port', String(port)], r.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(terminal.output.plain).toContain('Pull requests waiting for your review (1)')
    expect(terminal.output.plain).toContain('!1234')
    expect(terminal.input.isRaw).toBe(false)
    expect(terminal.input.remaining).toBe(0)
    expect(await createSettingsStore(r.configDir).load()).toMatchObject({
      defaultOrganization: 'contoso',
    })
    expect(r.opened).toEqual([])
    expect(await unreachable(port)).toBe(true)
  })

  test('an invalid settings file is reported with its path, exit 1', async () => {
    const r = recorder({ config: { version: 99 } })
    expect(await run(['--port', '1'], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr[0]).toContain(join(r.configDir, 'config.json'))
  })

  test('setup and config run as subcommands', async () => {
    const r = recorder({ config: PAT_CONFIG, credentials: PAT_CREDENTIALS })
    expect(await run(['config'], r.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(r.stdout.join('\n')).toContain('Personal Access Token (stored)')
    expect(r.stdout.join('\n')).not.toContain(FAKE_PAT)

    const s = recorder({ config: null })
    expect(await run(['setup'], s.deps)).toEqual({ kind: 'exit', code: 2 })
    expect(s.stderr[0]).toContain('needs --org')
  })

  test('a token written after start-up is picked up by the running server', async () => {
    const r = recorder()
    const port = await freePort()
    track(await run(['--web', '--no-open', '--port', String(port)], r.deps))
    expect(await token(port, 'fabrikam')).toMatchObject({ method: 'azure-cli' })
    writeFileSync(join(r.configDir, 'config.json'), JSON.stringify(PAT_CONFIG), { mode: 0o600 })
    writeFileSync(join(r.configDir, 'credentials.json'), JSON.stringify(PAT_CREDENTIALS), {
      mode: 0o600,
    })
    expect(await token(port, 'fabrikam')).toMatchObject({ authorization: FAKE_BASIC })
  })
})

describe('run: the review queue (no URL)', () => {
  const CONNECTION_DATA = JSON.stringify({
    authenticatedUser: { id: USER_ID, providerDisplayName: 'Test User' },
  })
  const TWO_ORGS = {
    version: 1,
    defaultOrganization: 'contoso',
    organizations: {
      contoso: { project: 'Payments', auth: { method: 'azure-cli', tenant: null } },
      fabrikam: { project: 'Web', auth: { method: 'pat' } },
    },
  }
  const PAT_CREDENTIALS = { version: 1, pats: { fabrikam: FAKE_PAT } }
  const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })

  /** Answers connectionData and pull request lists for the given organization/project lists. */
  function queues(
    lists: Record<string, unknown[]>,
    accepted: Record<string, string> = {},
  ): (url: string, authorization: string | null) => Response {
    return (url, authorization) => {
      const { pathname } = new URL(url)
      const organization = pathname.split('/')[1] ?? ''
      const expected = accepted[organization]
      if (expected !== undefined && authorization !== expected) {
        return jsonResponse({ message: 'TF400813' }, 401)
      }
      if (pathname.endsWith('/_apis/connectionData'))
        return new Response(CONNECTION_DATA, {
          headers: { 'content-type': 'application/json' },
        })
      const key = pathname.replace(/\/_apis\/git\/pullrequests$/, '').slice(1)
      const list = lists[decodeURIComponent(key)]
      return list === undefined
        ? jsonResponse({ message: 'no' }, 404)
        : jsonResponse({ value: list })
    }
  }

  test('without a terminal: one tab-separated line per pull request, no server, exit 0', async () => {
    const r = recorder({
      config: {
        ...CONTOSO_CONFIG,
        organizations: {
          contoso: { project: 'Payments', auth: { method: 'azure-cli', tenant: null } },
        },
      },
      azureDevOps: queues({
        'contoso/Payments': [
          queuePullRequest(1, 'Payments', USER_ID, {
            title: 'Evil\u001b[2J\u001b]0;pwned\u0007\ttitle\r\n',
          }),
          queuePullRequest(2, 'Payments', USER_ID, {
            createdBy: { id: USER_ID, displayName: 'Me' },
          }),
        ],
      }),
    })
    const port = await freePort()
    expect(await run(['--port', String(port)], r.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(r.stdout).toEqual([
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1\tEviltitle\tAda Example',
    ])
    expect(r.stderr).toEqual([])
    expect(r.requests.map((request) => request.split(' ')[0])).toEqual([
      'https://dev.azure.com/contoso/_apis/connectionData?api-version=7.1-preview.1',
      `https://dev.azure.com/contoso/Payments/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${USER_ID}&$top=100&api-version=7.1`,
    ])
    expect(r.opened).toEqual([])
    expect(await unreachable(port)).toBe(true)
  })

  test('--list in a terminal prints the list and leaves the terminal alone', async () => {
    const terminal = fakeTerminal([])
    const r = recorder({
      terminal,
      azureDevOps: queues({ contoso: [queuePullRequest(9, 'Web', USER_ID)] }),
    })
    expect(await run(['--list'], r.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(r.stdout).toEqual([
      'https://dev.azure.com/contoso/Web/_git/payments-api/pullrequest/9\tFixture change 9\tAda Example',
    ])
    expect(terminal.input.rawModes).toEqual([])
    expect(terminal.output.text).toBe('')
  })

  test('an empty queue prints the two lines and exits 0', async () => {
    const piped = recorder({ azureDevOps: queues({ contoso: [] }) })
    expect(await run([], piped.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(piped.stdout).toEqual([])
    expect(piped.stderr).toEqual([
      'Nothing is waiting for your review.',
      'Open a pull request directly: npx azdiffs <url>',
    ])

    const terminal = fakeTerminal([])
    const interactive = recorder({ terminal, azureDevOps: queues({ contoso: [] }) })
    expect(await run([], interactive.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(interactive.stdout).toEqual([
      'Nothing is waiting for your review.',
      'Open a pull request directly: npx azdiffs <url>',
    ])
    expect(terminal.input.rawModes).toEqual([])
  })

  test('two organizations, both sign-in methods: each sends its own Authorization', async () => {
    const r = recorder({
      config: TWO_ORGS,
      credentials: PAT_CREDENTIALS,
      azureDevOps: queues(
        {
          'contoso/Payments': [queuePullRequest(1, 'Payments', USER_ID)],
          'fabrikam/Web': [queuePullRequest(2, 'Web', USER_ID)],
        },
        { contoso: `Bearer ${FAKE_TOKEN}`, fabrikam: FAKE_BASIC },
      ),
    })
    expect(await run(['--org', 'contoso', '--org', 'fabrikam'], r.deps)).toEqual({
      kind: 'exit',
      code: 0,
    })
    expect(r.stdout).toHaveLength(2)
    expect(r.stderr).toEqual([])
    const sent = (organization: string) =>
      new Set(
        r.requests
          .filter((request) => request.startsWith(`https://dev.azure.com/${organization}/`))
          .map((request) => request.slice(request.indexOf(' ') + 1)),
      )
    expect(sent('contoso')).toEqual(new Set([`Bearer ${FAKE_TOKEN}`]))
    expect(sent('fabrikam')).toEqual(new Set([FAKE_BASIC]))
    expect([...r.stdout, ...r.stderr].join('\n')).not.toContain(FAKE_PAT)
    expect([...r.stdout, ...r.stderr].join('\n')).not.toContain(FAKE_TOKEN)
  })

  test('one organization failing: the other one is listed, the failure goes to stderr', async () => {
    const r = recorder({
      config: TWO_ORGS,
      credentials: { version: 1, pats: { fabrikam: 'fake-revoked-pat' } },
      azureDevOps: queues(
        { 'contoso/Payments': [queuePullRequest(1, 'Payments', USER_ID)] },
        { fabrikam: FAKE_BASIC },
      ),
    })
    expect(await run(['--org', 'contoso', '--org', 'fabrikam'], r.deps)).toEqual({
      kind: 'exit',
      code: 0,
    })
    expect(r.stdout).toHaveLength(1)
    expect(r.stderr).toEqual([
      'fabrikam: could not load (sign-in not accepted; run npx azdiffs setup --org fabrikam)',
    ])
  })

  test('every organization failing exits 1', async () => {
    const r = recorder({ token: new AzCliError('not-logged-in', 'x') })
    expect(await run([], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual(['contoso: could not load (not signed in; run az login)'])
    expect(r.stdout).toEqual([])
  })

  test('an organization that is not saved: setup guidance, exit 1, nothing requested', async () => {
    const r = recorder()
    expect(await run(['--org', 'Northwind'], r.deps)).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual(['northwind is not set up. Run: npx azdiffs setup --org northwind'])
    expect(r.requests).toEqual([])
    expect(r.tenants).toEqual([])
  })

  test('the loading line is shown on a terminal stdout and cleared', async () => {
    const status: string[] = []
    const r = recorder({ azureDevOps: queues({ contoso: [] }) })
    await run([], { ...r.deps, statusOutput: { write: (text) => status.push(text) } })
    expect(status).toEqual(['Loading pull requests…', '\r\u001b[2K'])
  })

  test('selecting a pull request opens it like azdiffs <url>: mirrored path and key fragment', async () => {
    const terminal = fakeTerminal([`${KEYS.down}${KEYS.enter}`])
    const r = recorder({
      terminal,
      azureDevOps: queues({
        contoso: [
          queuePullRequest(1, 'Payments', USER_ID, { creationDate: '2026-11-25T10:00:00Z' }),
          queuePullRequest(2, 'Big Project', USER_ID),
        ],
      }),
    })
    const port = await freePort()
    const result = track(await run(['--port', String(port)], r.deps))
    expect(result.kind).toBe('serving')
    expect(r.opened).toEqual([
      `http://127.0.0.1:${port}/contoso/Big%20Project/_git/payments-api/pullrequest/2#key=${KEY}`,
    ])
    expect(terminal.input.isRaw).toBe(false)
    expect(terminal.output.text).toContain('\u001b[?25h')
    // One Azure CLI run serves the queue, the start-up check and the token endpoint.
    expect(r.tenants).toEqual([null])
  })

  test('the last entry opens the home page; Esc and Ctrl+C quit with exit 0 and no server', async () => {
    const home = fakeTerminal([`${KEYS.end}${KEYS.enter}`])
    const r = recorder({
      terminal: home,
      azureDevOps: queues({ contoso: [queuePullRequest(1, 'P', USER_ID)] }),
    })
    const port = await freePort()
    track(await run(['--port', String(port)], r.deps))
    expect(r.opened).toEqual([`http://127.0.0.1:${port}/#key=${KEY}`])

    for (const key of [KEYS.escape, KEYS.ctrlC]) {
      const terminal = fakeTerminal([key])
      const q = recorder({
        terminal,
        azureDevOps: queues({ contoso: [queuePullRequest(1, 'P', USER_ID)] }),
      })
      const quitPort = await freePort()
      expect(await run(['--port', String(quitPort)], q.deps)).toEqual({ kind: 'exit', code: 0 })
      expect(q.opened).toEqual([])
      expect(terminal.input.rawModes).toEqual([true, false])
      expect(await unreachable(quitPort)).toBe(true)
    }
  })

  test('the picker shows organizations that failed under the list', async () => {
    const terminal = fakeTerminal([KEYS.escape], 120)
    const r = recorder({
      terminal,
      config: TWO_ORGS,
      credentials: { version: 1, pats: {} },
      azureDevOps: queues({ 'contoso/Payments': [queuePullRequest(1, 'Payments', USER_ID)] }),
    })
    expect(await run(['--org', 'contoso', '--org', 'fabrikam'], r.deps)).toEqual({
      kind: 'exit',
      code: 0,
    })
    expect(terminal.output.plain).toContain(
      'fabrikam: could not load (no token stored; run npx azdiffs setup --org fabrikam)',
    )
  })

  test('NO_COLOR turns color off; otherwise the status word is colored', async () => {
    const draft = queuePullRequest(1, 'P', USER_ID, { isDraft: true })
    const colored = fakeTerminal([KEYS.escape])
    await run([], recorder({ terminal: colored, azureDevOps: queues({ contoso: [draft] }) }).deps)
    expect(colored.output.text).toContain('\u001b[2mdraft\u001b[0m')

    const plain = fakeTerminal([KEYS.escape])
    await run(
      [],
      recorder({
        terminal: plain,
        env: { NO_COLOR: '1' },
        azureDevOps: queues({ contoso: [draft] }),
      }).deps,
    )
    expect(plain.output.text).toContain('draft')
    expect(plain.output.text).not.toContain('\u001b[2m')
  })
})

describe('run: inside an Azure Repos clone (no URL)', () => {
  const CONNECTION_DATA = JSON.stringify({
    authenticatedUser: { id: USER_ID, providerDisplayName: 'Test User' },
  })
  const CONTEXT = {
    remote: { organization: 'contoso', project: 'Payments', repository: 'payments-api' },
    branch: 'feature/retry',
  }
  const REPOSITORY_PATH = '/contoso/Payments/_apis/git/repositories/payments-api/pullrequests'
  const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })

  /** The current branch's pull request, written by the signed-in user, not in the queue. */
  const mine = queuePullRequest(1240, 'Payments', 'someone-else', {
    title: 'Retry tenant events on 429',
    createdBy: { id: USER_ID, displayName: 'Test User' },
    creationDate: '2026-11-27T10:00:00Z',
    sourceRefName: 'refs/heads/feature/retry',
  })

  /**
   * Answers the repository's list (its branch, queue and other pull requests together),
   * other organizations' lists, and setup's calls.
   */
  function repositoryApi(
    lists: {
      branch?: unknown[]
      queue?: unknown[]
      other?: unknown[]
      others?: Record<string, unknown[]>
    } = {},
  ): (url: string) => Response {
    return (url) => {
      const { pathname } = new URL(url)
      if (pathname.endsWith('/_apis/connectionData'))
        return jsonResponse(JSON.parse(CONNECTION_DATA))
      if (pathname.endsWith('/_apis/projects')) {
        return jsonResponse({ value: [{ id: 'p', name: 'Payments' }] })
      }
      if (pathname === REPOSITORY_PATH) {
        return jsonResponse({
          value: [...(lists.branch ?? []), ...(lists.queue ?? []), ...(lists.other ?? [])],
        })
      }
      const other = lists.others?.[pathname.replace(/\/_apis\/git\/pullrequests$/, '').slice(1)]
      return other === undefined
        ? jsonResponse({ message: 'no' }, 404)
        : jsonResponse({ value: other })
    }
  }

  function inClone(r: Recorder, context: unknown = CONTEXT): RunDependencies & { probes: number } {
    const deps = {
      ...r.deps,
      probes: 0,
      readRepository: async () => {
        deps.probes++
        return context as typeof CONTEXT | null
      },
    }
    return deps
  }

  test('a saved organization: every active pull request, in sections, this branch first', async () => {
    const terminal = fakeTerminal([KEYS.escape], 100)
    const r = recorder({
      terminal,
      azureDevOps: repositoryApi({
        branch: [mine],
        queue: [queuePullRequest(1234, 'Payments', USER_ID)],
        other: [queuePullRequest(1250, 'Payments', 'someone-else')],
      }),
    })
    expect(await run([], inClone(r))).toEqual({ kind: 'exit', code: 0 })
    const plain = terminal.output.plain
    expect(plain).toContain('? Pull requests in payments-api (3)')
    expect(plain).toMatch(
      /❯ payments-api {2}!1240 {2}Retry tenant events on 429 +this branch {2}you /,
    )
    const order = [
      'This branch',
      '!1240',
      'Waiting for your review',
      '!1234',
      'Other pull requests',
      '!1250',
    ].map((text) => plain.indexOf(text))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(r.stderr).toEqual([])
    expect(
      r.requests.every((request) => !request.includes('/Payments/_apis/git/pullrequests')),
    ).toBe(true)
  })

  test('--list: the branch pull request is the first line, in the usual format', async () => {
    const r = recorder({
      azureDevOps: repositoryApi({
        branch: [mine],
        queue: [queuePullRequest(1234, 'Payments', USER_ID)],
      }),
    })
    expect(await run(['--list'], inClone(r))).toEqual({ kind: 'exit', code: 0 })
    expect(r.stdout).toEqual([
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1240\tRetry tenant events on 429\tTest User',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234\tFixture change 1234\tAda Example',
    ])
    expect(r.stderr).toEqual([])
  })

  test('a repository without active pull requests: two lines, stdout in a terminal, stderr piped', async () => {
    const lines = [
      'No active pull requests in payments-api.',
      'Run npx azdiffs --no-repo to see your reviews in every repository.',
    ]
    const piped = recorder({ azureDevOps: repositoryApi() })
    expect(await run([], inClone(piped))).toEqual({ kind: 'exit', code: 0 })
    expect(piped.stdout).toEqual([])
    expect(piped.stderr).toEqual(lines)

    const terminal = fakeTerminal([])
    const interactive = recorder({ terminal, azureDevOps: repositoryApi() })
    expect(await run([], inClone(interactive))).toEqual({ kind: 'exit', code: 0 })
    expect(interactive.stdout).toEqual(lines)
  })

  test('an organization that is not saved, others are: one note, then the default organization', async () => {
    const r = recorder({
      config: {
        version: 1,
        defaultOrganization: 'fabrikam',
        organizations: {
          fabrikam: { project: 'Web', auth: { method: 'azure-cli', tenant: null } },
        },
      },
      azureDevOps: repositoryApi({
        others: { 'fabrikam/Web': [queuePullRequest(9, 'Web', USER_ID)] },
      }),
    })
    expect(await run(['--list'], inClone(r))).toEqual({ kind: 'exit', code: 0 })
    expect(r.stderr).toEqual([
      'This repository is in contoso, which is not set up. Showing fabrikam. Run: npx azdiffs setup --org contoso',
    ])
    expect(r.stdout).toEqual([
      'https://dev.azure.com/fabrikam/Web/_git/payments-api/pullrequest/9\tFixture change 9\tAda Example',
    ])
    expect(r.requests.some((request) => request.includes('/contoso/'))).toBe(false)
  })

  test('nothing saved, no terminal: the setup hint names the organization and project, exit 1', async () => {
    const r = recorder({ config: null })
    expect(await run([], inClone(r))).toEqual({ kind: 'exit', code: 1 })
    expect(r.stderr).toEqual(['Run: npx azdiffs setup --org contoso --project Payments'])

    const spaced = recorder({ config: null })
    const context = { ...CONTEXT, remote: { ...CONTEXT.remote, project: 'Big Project' } }
    expect(await run([], inClone(spaced, context))).toEqual({ kind: 'exit', code: 1 })
    expect(spaced.stderr).toEqual(['Run: npx azdiffs setup --org contoso --project "Big Project"'])
  })

  test('nothing saved, in a terminal: setup asks only for the sign-in method, then the repository list', async () => {
    const terminal = fakeTerminal([
      KEYS.enter, // Azure CLI (preselected); organization and project come from the clone
      KEYS.escape, // The picker: quit
    ])
    const r = recorder({
      config: null,
      terminal,
      azureDevOps: repositoryApi({ branch: [mine] }),
    })
    expect(await run([], inClone(r))).toEqual({ kind: 'exit', code: 0 })
    const plain = terminal.output.plain
    expect(plain).not.toContain('Organization')
    expect(plain).not.toContain('Default project')
    expect(plain).toContain('Sign-in method')
    expect(plain).toContain('Pull requests in payments-api (1)')
    expect(terminal.input.remaining).toBe(0)
    expect(await createSettingsStore(r.configDir).load()).toMatchObject({
      defaultOrganization: 'contoso',
      organizations: new Map([
        ['contoso', { project: 'Payments', auth: { method: 'azure-cli', tenant: null } }],
      ]),
    })
  })

  test('--no-repo, --org, --project and --all-projects never look at the clone', async () => {
    for (const argv of [
      ['--no-repo'],
      ['--org', 'contoso'],
      ['--project', 'Payments'],
      ['--all-projects'],
    ]) {
      const r = recorder({
        azureDevOps: repositoryApi({ others: { contoso: [], 'contoso/Payments': [] } }),
      })
      const deps = inClone(r)
      expect(await run(['--list', ...argv], deps)).toEqual({ kind: 'exit', code: 0 })
      expect(deps.probes).toBe(0)
      expect(r.stderr).toEqual([
        'Nothing is waiting for your review.',
        'Open a pull request directly: npx azdiffs <url>',
      ])
    }
  })

  test('a URL or --web never looks at the clone', async () => {
    const r = recorder()
    const deps = inClone(r)
    track(await run(['--web', '--no-open', '--port', String(await freePort())], deps))
    expect(deps.probes).toBe(0)
  })

  test('outside a repository: the same output as without detection', async () => {
    const lists = repositoryApi({ others: { contoso: [queuePullRequest(9, 'Web', USER_ID)] } })
    const without = recorder({ azureDevOps: lists })
    const outside = recorder({ azureDevOps: lists })
    expect(await run([], without.deps)).toEqual({ kind: 'exit', code: 0 })
    expect(await run([], inClone(outside, null))).toEqual({ kind: 'exit', code: 0 })
    expect(outside.stdout).toEqual(without.stdout)
    expect(outside.stderr).toEqual(without.stderr)
    expect(outside.requests).toEqual(without.requests)
    expect(outside.stdout).toEqual([
      'https://dev.azure.com/contoso/Web/_git/payments-api/pullrequest/9\tFixture change 9\tAda Example',
    ])
  })
})

describe('run: a pull request by id (<id>, <repo> <id>)', () => {
  const CLONE = {
    remote: { organization: 'contoso', project: 'Big Project', repository: 'payments-api' },
    branch: 'feature/retry',
  }
  const CONFIG = {
    version: 1,
    defaultOrganization: 'fabrikam',
    organizations: {
      contoso: { project: null, auth: { method: 'azure-cli', tenant: null } },
      fabrikam: { project: 'Web', auth: { method: 'azure-cli', tenant: null } },
      tailspin: { project: null, auth: { method: 'azure-cli', tenant: null } },
    },
  }

  function withClone(r: Recorder, context: typeof CLONE | null): RunDependencies {
    return { ...r.deps, readRepository: async () => context }
  }

  /** Runs with --no-open on a free port; the app path served, or the exit result. */
  async function open(
    argv: string[],
    context: typeof CLONE | null,
    config: unknown = CONFIG,
  ): Promise<{ path: string | RunResult; stderr: string[] }> {
    const r = recorder({ config })
    const port = await freePort()
    const result = track(
      await run([...argv, '--no-open', '--port', String(port)], withClone(r, context)),
    )
    if (result.kind !== 'serving') return { path: result, stderr: r.stderr }
    const line = r.stdout.find((text) => text.startsWith('azdiffs is serving ')) ?? ''
    const url = new URL(line.slice('azdiffs is serving '.length))
    return { path: url.pathname, stderr: r.stderr }
  }

  test('<id> in a clone: the clone repository, project and organization', async () => {
    expect(await open(['1240'], CLONE)).toEqual({
      path: '/contoso/Big%20Project/_git/payments-api/pullrequest/1240',
      stderr: [],
    })
  })

  test('<id> in a clone of an organization that is not saved, nothing saved at all', async () => {
    expect((await open(['1240'], CLONE, null)).path).toBe(
      '/contoso/Big%20Project/_git/payments-api/pullrequest/1240',
    )
  })

  test('<id> outside a clone exits 1 and points to <repo> <id>', async () => {
    expect(await open(['1240'], null)).toEqual({
      path: { kind: 'exit', code: 1 },
      stderr: [
        'azdiffs <id> works inside a clone of an Azure Repos repository. Elsewhere, run: npx azdiffs <repo> <id>',
      ],
    })
  })

  test('<repo> <id> in a clone: the clone organization and project', async () => {
    expect((await open(['web-app', '7'], CLONE)).path).toBe(
      '/contoso/Big%20Project/_git/web-app/pullrequest/7',
    )
  })

  test('<repo> <id> outside a clone: the default organization and its default project', async () => {
    expect((await open(['site', '7'], null)).path).toBe('/fabrikam/Web/_git/site/pullrequest/7')
  })

  test('--org and --project choose another organization and project', async () => {
    expect((await open(['site', '7', '--project', 'Other'], CLONE)).path).toBe(
      '/contoso/Other/_git/site/pullrequest/7',
    )
    // Another organization than the clone's: its saved default project, not the clone's.
    expect((await open(['site', '7', '--org', 'fabrikam'], CLONE)).path).toBe(
      '/fabrikam/Web/_git/site/pullrequest/7',
    )
    expect((await open(['site', '7', '--org', 'tailspin', '--project', 'Ops'], null)).path).toBe(
      '/tailspin/Ops/_git/site/pullrequest/7',
    )
  })

  test('<repo> <id> without a known project exits 1 and says how to give one', async () => {
    expect(await open(['my repo', '7', '--org', 'tailspin'], null)).toEqual({
      path: { kind: 'exit', code: 1 },
      stderr: [
        'Which project is my repo in? Run: npx azdiffs "my repo" 7 --project <name>, or save a default project with npx azdiffs setup --org tailspin',
      ],
    })
  })

  test('<repo> <id> with nothing saved, outside a clone, not interactive: setup first', async () => {
    expect(await open(['site', '7'], null, null)).toEqual({
      path: { kind: 'exit', code: 1 },
      stderr: ['Run: npx azdiffs setup'],
    })
  })
})
