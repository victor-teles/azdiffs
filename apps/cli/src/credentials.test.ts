import { describe, expect, test } from 'bun:test'
import type { FetchLike } from '@azdiffs/azure-devops'
import { AzCliError, type AzCliToken } from '@azdiffs/azure-devops/az-cli'
import {
  CredentialError,
  checkSignIn,
  createAzureCliSource,
  createCredentials,
  REFRESH_WINDOW_MS,
} from './credentials.ts'
import { emptySettings, type Settings, withOrganization } from './settings.ts'

// Obviously fake tokens.
const FAKE_TOKEN = 'fake-access-token-for-credential-tests'
const FAKE_PAT = 'fake-pat-for-credential-tests'
const FAKE_OTHER_PAT = 'fake-other-pat-for-credential-tests'
const basic = (pat: string): string => `Basic ${Buffer.from(`:${pat}`).toString('base64')}`

function settingsWith(): Settings {
  let settings = withOrganization(
    emptySettings(),
    'contoso',
    { project: null, auth: { method: 'azure-cli', tenant: 'contoso.onmicrosoft.com' } },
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
    'tailspin',
    { project: null, auth: { method: 'pat' } },
    { token: FAKE_OTHER_PAT, makeDefault: false },
  )
  // A PAT organization whose token is missing from credentials.json.
  settings = withOrganization(
    settings,
    'northwind',
    { project: null, auth: { method: 'pat' } },
    { token: null, makeDefault: false },
  )
  return settings
}

function credentials(options: { tenantOverride?: string | null; fallbackTenant?: string } = {}) {
  const tenants: Array<string | null> = []
  const result = createCredentials({
    getAzCliToken: async (tenant) => {
      tenants.push(tenant)
      return { accessToken: FAKE_TOKEN, expiresAt: Date.now() + 3_600_000, tenantId: 't' }
    },
    ...options,
  })
  return { credentials: result, tenants }
}

describe('createAzureCliSource (token cache)', () => {
  function controlled(expiresInMs: number) {
    let clock = 1_000_000
    let calls = 0
    const source = createAzureCliSource(
      async () => {
        calls++
        return {
          accessToken: `${FAKE_TOKEN}-${calls}`,
          expiresAt: clock + expiresInMs,
          tenantId: 't',
        }
      },
      () => clock,
    )
    return {
      source,
      calls: () => calls,
      advance: (ms: number) => {
        clock += ms
      },
    }
  }

  test('reuses a fresh token and refreshes inside the 5-minute window', async () => {
    const c = controlled(60 * 60_000)
    expect((await c.source.getAuthorization()).authorization).toBe(`Bearer ${FAKE_TOKEN}-1`)
    c.advance(50 * 60_000)
    expect((await c.source.getAuthorization()).authorization).toBe(`Bearer ${FAKE_TOKEN}-1`)
    expect(c.calls()).toBe(1)
    c.advance(6 * 60_000) // 4 minutes left
    expect((await c.source.getAuthorization()).authorization).toBe(`Bearer ${FAKE_TOKEN}-2`)
    expect(c.calls()).toBe(2)
  })

  test('a token already inside the window is fetched every time', async () => {
    const c = controlled(REFRESH_WINDOW_MS - 1)
    await c.source.getToken()
    await c.source.getToken()
    expect(c.calls()).toBe(2)
  })

  test('concurrent callers share one az invocation', async () => {
    const c = controlled(60 * 60_000)
    const results = await Promise.all([
      c.source.getToken(),
      c.source.getToken(),
      c.source.getAuthorization(),
    ])
    expect(c.calls()).toBe(1)
    expect(results[0]).toBe(results[1])
  })

  test('failures are not cached', async () => {
    let attempt = 0
    const source = createAzureCliSource(async () => {
      attempt++
      if (attempt === 1) throw new AzCliError('not-logged-in', 'x')
      return { accessToken: FAKE_TOKEN, expiresAt: Date.now() + 3_600_000, tenantId: 't' }
    })
    await expect(source.getToken()).rejects.toBeInstanceOf(AzCliError)
    expect((await source.getToken()).accessToken).toBe(FAKE_TOKEN)
  })
})

describe('credentialSourceFor', () => {
  test('a saved Azure CLI entry uses its tenant and gives Bearer', async () => {
    const { credentials: c, tenants } = credentials()
    const source = c.credentialSourceFor('contoso', settingsWith())
    expect(source.method).toBe('azure-cli')
    expect(await source.getAuthorization()).toMatchObject({ authorization: `Bearer ${FAKE_TOKEN}` })
    expect(tenants).toEqual(['contoso.onmicrosoft.com'])
  })

  test('--tenant wins over the saved tenant; AZDIFFS_TENANT only fills in', async () => {
    const flag = credentials({ tenantOverride: 'flag.example.com', fallbackTenant: 'env.example' })
    await flag.credentials.credentialSourceFor('contoso', settingsWith()).getAuthorization()
    expect(flag.tenants).toEqual(['flag.example.com'])

    const env = credentials({ fallbackTenant: 'env.example.com' })
    await env.credentials.credentialSourceFor('contoso', settingsWith()).getAuthorization()
    await env.credentials.credentialSourceFor('unknown-org', settingsWith()).getAuthorization()
    expect(env.tenants).toEqual(['contoso.onmicrosoft.com', 'env.example.com'])
  })

  test('a saved PAT entry gives the exact Basic value, for that organization only', async () => {
    const { credentials: c, tenants } = credentials()
    const settings = settingsWith()
    expect(await c.credentialSourceFor('fabrikam', settings).getAuthorization()).toEqual({
      authorization: basic(FAKE_PAT),
      expiresAt: null,
    })
    expect(await c.credentialSourceFor('Tailspin', settings).getAuthorization()).toEqual({
      authorization: basic(FAKE_OTHER_PAT),
      expiresAt: null,
    })
    expect(tenants).toEqual([])
  })

  test('an unknown organization, and account-level calls, use the Azure CLI', async () => {
    const { credentials: c } = credentials()
    for (const organization of ['unknown-org', 'constructor', '__proto__', null]) {
      const source = c.credentialSourceFor(organization, settingsWith())
      expect(source.method).toBe('azure-cli')
      expect((await source.getAuthorization()).authorization).toBe(`Bearer ${FAKE_TOKEN}`)
    }
  })

  test('a PAT entry without a stored token fails clearly, with no fallback to another token', async () => {
    const { credentials: c, tenants } = credentials()
    const source = c.credentialSourceFor('northwind', settingsWith())
    expect(source.method).toBe('pat')
    const error = await source.getAuthorization().then(
      () => null,
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(CredentialError)
    expect(error instanceof CredentialError && error.kind).toBe('pat-missing')
    expect(tenants).toEqual([])
  })

  test('account-level calls are unavailable when every saved organization uses a PAT', async () => {
    const { credentials: c, tenants } = credentials()
    const onlyPat = withOrganization(
      emptySettings(),
      'fabrikam',
      { project: null, auth: { method: 'pat' } },
      { token: FAKE_PAT, makeDefault: true },
    )
    const error = await c
      .credentialSourceFor(null, onlyPat)
      .getAuthorization()
      .then(
        () => null,
        (caught: unknown) => caught,
      )
    expect(error instanceof CredentialError && error.kind).toBe('account-unavailable')
    expect(tenants).toEqual([])
  })

  test('one Azure CLI token cache per tenant, shared across calls', async () => {
    const { credentials: c, tenants } = credentials()
    const settings = settingsWith()
    await c.credentialSourceFor('unknown-a', settings).getAuthorization()
    await c.credentialSourceFor('unknown-b', settings).getAuthorization()
    await c.credentialSourceFor('contoso', settings).getAuthorization()
    expect(tenants).toEqual([null, 'contoso.onmicrosoft.com'])
  })
})

describe('checkSignIn', () => {
  const CONNECTION_DATA = {
    authenticatedUser: {
      id: '11111111-2222-3333-4444-555555555555',
      providerDisplayName: 'Test\u001b[31m User',
    },
  }

  function run(
    organization: string | null,
    settings: Settings,
    answer: (url: string, authorization: string | null) => Response,
    token: AzCliToken | AzCliError = {
      accessToken: FAKE_TOKEN,
      expiresAt: Date.now() + 3_600_000,
      tenantId: 'fake-tenant',
    },
  ) {
    const stdout: string[] = []
    const stderr: string[] = []
    const requests: string[] = []
    const fetch: FetchLike = async (input, init) => {
      const authorization = new Headers(init.headers).get('authorization')
      requests.push(`${String(input)} ${authorization}`)
      return answer(String(input), authorization)
    }
    const c = createCredentials({
      getAzCliToken: async () => {
        if (token instanceof AzCliError) throw token
        return token
      },
    })
    const result = checkSignIn(c.credentialSourceFor(organization, settings), {
      organization,
      settings,
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
      fetch,
    })
    return { result, stdout, stderr, requests }
  }

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })

  test('a saved PAT is validated with one connectionData call to dev.azure.com', async () => {
    const r = run('fabrikam', settingsWith(), () => json(CONNECTION_DATA))
    expect(await r.result).toBe(true)
    expect(r.requests).toEqual([
      `https://dev.azure.com/fabrikam/_apis/connectionData?api-version=7.1-preview.1 ${basic(FAKE_PAT)}`,
    ])
    expect(r.stdout).toEqual(['Signed in to fabrikam as Test User via PAT'])
    expect([...r.stdout, ...r.stderr].join('\n')).not.toContain(FAKE_PAT)
  })

  test('a refused PAT prints what to do and returns false', async () => {
    for (const response of [
      () => json({ message: 'TF400813' }, 401),
      () =>
        new Response('<html>sign in</html>', {
          status: 203,
          headers: { 'content-type': 'text/html' },
        }),
    ]) {
      const r = run('fabrikam', settingsWith(), response)
      expect(await r.result).toBe(false)
      expect(r.stderr).toEqual([
        'The saved token for fabrikam was not accepted: it may have expired or been revoked. Run: npx azdiffs setup --org fabrikam',
      ])
    }
  })

  test('a missing PAT makes no request', async () => {
    const r = run('northwind', settingsWith(), () => json(CONNECTION_DATA))
    expect(await r.result).toBe(false)
    expect(r.requests).toEqual([])
    expect(r.stderr).toEqual([
      'No token is stored for northwind. Run: npx azdiffs setup --org northwind',
    ])
  })

  test('an Azure CLI organization asks az only', async () => {
    const r = run('contoso', settingsWith(), () => json(CONNECTION_DATA))
    expect(await r.result).toBe(true)
    expect(r.requests).toEqual([])
    expect(r.stdout).toEqual(['Signed in via Azure CLI (tenant fake-tenant)'])
  })

  test('an organization that is not saved: Azure CLI, then the setup hint on failure', async () => {
    const r = run(
      'unknown-org',
      settingsWith(),
      () => json(CONNECTION_DATA),
      new AzCliError('not-logged-in', 'x'),
    )
    expect(await r.result).toBe(false)
    expect(r.stderr).toEqual([
      'Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)',
      'No sign-in for unknown-org. Run: npx azdiffs setup --org unknown-org',
    ])
  })

  test('a saved Azure CLI organization that fails gets the az guidance only', async () => {
    const r = run(
      'contoso',
      settingsWith(),
      () => json(CONNECTION_DATA),
      new AzCliError('not-installed', 'x'),
    )
    expect(await r.result).toBe(false)
    expect(r.stderr).toEqual([
      'Azure CLI not found. Install it (https://aka.ms/azure-cli), then run: az login',
    ])
  })
})
