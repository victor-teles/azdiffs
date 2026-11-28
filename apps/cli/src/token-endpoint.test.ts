import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { request as httpRequest } from 'node:http'
import { AzCliError, type AzCliToken } from '@azdiffs/azure-devops/az-cli'
import { CredentialError, type CredentialSource, createCredentials } from './credentials.ts'
import { type RunningServer, startServer } from './server.ts'
import { emptySettings, withOrganization } from './settings.ts'
import { createTokenRoute } from './token-endpoint.ts'

const KEY = 'fake-launch-key-for-endpoint-tests-00000000'
const FAKE_TOKEN = 'fake-access-token-for-endpoint-tests'

describe('POST /api/token', () => {
  let running: RunningServer
  let next: AzCliToken | AzCliError | CredentialError
  const requested: Array<string | null> = []

  beforeAll(async () => {
    const azureCli: CredentialSource = {
      method: 'azure-cli',
      getAuthorization: async () => {
        if (next instanceof Error) throw next
        return { authorization: `Bearer ${next.accessToken}`, expiresAt: next.expiresAt }
      },
    }
    running = await startServer(
      {
        version: '0.0.0',
        webRoot: null,
        apiRoutes: [
          createTokenRoute({
            launchKey: KEY,
            credentialSourceFor: (organization) => {
              requested.push(organization)
              return azureCli
            },
          }),
        ],
      },
      0,
    )
  })
  afterAll(() => running.close())

  interface Raw {
    status: number
    headers: Record<string, string | string[] | undefined>
    body: string
  }

  function post(
    headers: Record<string, string>,
    body = '{"organization":"contoso"}',
    method = 'POST',
  ): Promise<Raw> {
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: running.port,
          method,
          path: '/api/token',
          headers: {
            host: `127.0.0.1:${running.port}`,
            'content-type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk: string) => {
            text += chunk
          })
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }),
          )
        },
      )
      req.on('error', reject)
      req.end(method === 'GET' || method === 'OPTIONS' ? undefined : body)
    })
  }

  test('returns the authorization value, expiry and method with no-store and no CORS', async () => {
    next = { accessToken: FAKE_TOKEN, expiresAt: 1_900_000_000_000, tenantId: 't' }
    const response = await post({
      'x-azdiffs-key': KEY,
      origin: `http://127.0.0.1:${running.port}`,
    })
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toEqual({
      authorization: `Bearer ${FAKE_TOKEN}`,
      expiresAt: 1_900_000_000_000,
      method: 'azure-cli',
    })
    expect(response.headers['cache-control']).toBe('no-store')
    expect(
      Object.keys(response.headers).filter((name) => name.startsWith('access-control-')),
    ).toEqual([])
    expect(requested.at(-1)).toBe('contoso')
  })

  test('null or absent organization asks for the account-level credential', async () => {
    next = { accessToken: FAKE_TOKEN, expiresAt: 1_900_000_000_000, tenantId: 't' }
    expect((await post({ 'x-azdiffs-key': KEY }, '{"organization":null}')).status).toBe(200)
    expect(requested.at(-1)).toBeNull()
    expect((await post({ 'x-azdiffs-key': KEY }, '{}')).status).toBe(200)
    expect(requested.at(-1)).toBeNull()
  })

  test('refuses with an empty 403 when the guard fails', async () => {
    next = { accessToken: FAKE_TOKEN, expiresAt: 1_900_000_000_000, tenantId: 't' }
    const port = running.port
    const cases: Array<[Record<string, string>, string?]> = [
      [{}],
      [{ 'x-azdiffs-key': 'wrong' }],
      [{ 'x-azdiffs-key': KEY, host: `evil.example:${port}` }],
      [{ 'x-azdiffs-key': KEY, origin: 'http://evil.example' }],
      [{ 'x-azdiffs-key': KEY, origin: `http://127.0.0.1:${port + 1}` }],
      [{ 'x-azdiffs-key': KEY, 'sec-fetch-site': 'cross-site' }],
      [{ 'x-azdiffs-key': KEY }, 'GET'],
      [{ 'x-azdiffs-key': KEY }, 'OPTIONS'],
      [{ 'x-azdiffs-key': KEY }, 'PUT'],
    ]
    for (const [headers, method] of cases) {
      const response = await post(headers, undefined, method)
      expect(response.status).toBe(403)
      expect(response.body).toBe('')
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.headers['access-control-allow-origin']).toBeUndefined()
    }
  })

  test('rejects an invalid organization or body with 400', async () => {
    for (const body of [
      '{"organization":"has space"}',
      '{"organization":"-leading"}',
      `{"organization":"${'a'.repeat(51)}"}`,
      '{"organization":"../etc"}',
      '{"organization":5}',
      'not json',
      '[]',
      `{"organization":"${'a'.repeat(2000)}"}`,
    ]) {
      expect((await post({ 'x-azdiffs-key': KEY }, body)).status).toBe(400)
    }
    expect((await post({ 'x-azdiffs-key': KEY, 'content-type': 'text/plain' })).status).toBe(400)
  })

  test('maps Azure CLI failures to 503 with the kind, never the token', async () => {
    for (const kind of ['not-installed', 'not-logged-in', 'timeout', 'failed'] as const) {
      next = new AzCliError(kind, 'message')
      const response = await post({ 'x-azdiffs-key': KEY })
      expect(response.status).toBe(503)
      expect(JSON.parse(response.body)).toEqual({ error: kind })
    }
  })

  test('maps a missing PAT and an unavailable account credential to 503 with the kind', async () => {
    for (const kind of ['pat-missing', 'account-unavailable'] as const) {
      next = new CredentialError(kind, 'message')
      const response = await post({ 'x-azdiffs-key': KEY })
      expect(response.status).toBe(503)
      expect(JSON.parse(response.body)).toEqual({ error: kind })
    }
  })
})

describe('POST /api/token with saved settings', () => {
  // Obviously fake.
  const FAKE_PAT = 'fake-pat-for-endpoint-tests'
  let running: RunningServer

  beforeAll(async () => {
    let settings = withOrganization(
      emptySettings(),
      'contoso',
      { project: null, auth: { method: 'azure-cli', tenant: null } },
      { token: null, makeDefault: true },
    )
    settings = withOrganization(
      settings,
      'fabrikam',
      { project: 'Web', auth: { method: 'pat' } },
      { token: FAKE_PAT, makeDefault: false },
    )
    const credentials = createCredentials({
      getAzCliToken: async () => ({
        accessToken: FAKE_TOKEN,
        expiresAt: Date.now() + 3_600_000,
        tenantId: 't',
      }),
    })
    running = await startServer(
      {
        version: '0.0.0',
        webRoot: null,
        apiRoutes: [
          createTokenRoute({
            launchKey: KEY,
            credentialSourceFor: async (organization) =>
              credentials.credentialSourceFor(organization, settings),
          }),
        ],
      },
      0,
    )
  })
  afterAll(() => running.close())

  async function token(organization: string | null): Promise<unknown> {
    const response = await fetch(`http://127.0.0.1:${running.port}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-azdiffs-key': KEY },
      body: JSON.stringify({ organization }),
    })
    return response.json()
  }

  test('a PAT organization gets Basic, an Azure CLI organization gets Bearer', async () => {
    expect(await token('fabrikam')).toEqual({
      authorization: `Basic ${Buffer.from(`:${FAKE_PAT}`).toString('base64')}`,
      expiresAt: null,
      method: 'pat',
    })
    expect(await token('FABRIKAM')).toMatchObject({ method: 'pat' })
    expect(await token('contoso')).toMatchObject({
      authorization: `Bearer ${FAKE_TOKEN}`,
      method: 'azure-cli',
    })
  })

  test('an unknown organization and account-level calls never get the PAT', async () => {
    for (const organization of ['unknown-org', 'constructor', null]) {
      expect(await token(organization)).toMatchObject({
        authorization: `Bearer ${FAKE_TOKEN}`,
        method: 'azure-cli',
      })
    }
  })
})
