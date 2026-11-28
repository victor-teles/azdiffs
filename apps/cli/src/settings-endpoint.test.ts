import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { request as httpRequest } from 'node:http'
import { type RunningServer, startServer } from './server.ts'
import { emptySettings, type Settings, withOrganization } from './settings.ts'
import { createSettingsRoute, toSettingsResponse } from './settings-endpoint.ts'

const KEY = 'fake-launch-key-for-settings-tests-0000000'
// Obviously fake.
const FAKE_PAT = 'fake-pat-for-settings-endpoint-tests'

function savedSettings(): Settings {
  let settings = withOrganization(
    emptySettings(),
    'zeta',
    { project: 'Web', auth: { method: 'pat' } },
    { token: FAKE_PAT, makeDefault: false },
  )
  settings = withOrganization(
    settings,
    'Contoso',
    { project: null, auth: { method: 'azure-cli', tenant: 'fake-tenant' } },
    { token: null, makeDefault: false },
  )
  settings = withOrganization(
    settings,
    'middle',
    { project: 'Payments', auth: { method: 'azure-cli', tenant: null } },
    { token: null, makeDefault: true },
  )
  return settings
}

describe('POST /api/settings', () => {
  let running: RunningServer
  let current: Settings | Error = savedSettings()
  let loads = 0

  beforeAll(async () => {
    running = await startServer(
      {
        version: '0.0.0',
        webRoot: null,
        apiRoutes: [
          createSettingsRoute({
            launchKey: KEY,
            loadSettings: () => {
              loads++
              if (current instanceof Error) throw current
              return current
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

  function post(headers: Record<string, string>, method = 'POST', body = '{}'): Promise<Raw> {
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: running.port,
          method,
          path: '/api/settings',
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

  test('answers organizations, default projects and methods; never a token', async () => {
    current = savedSettings()
    const response = await post({
      'x-azdiffs-key': KEY,
      origin: `http://127.0.0.1:${running.port}`,
      'sec-fetch-site': 'same-origin',
    })
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toEqual({
      defaultOrganization: 'middle',
      organizations: [
        { name: 'middle', project: 'Payments', method: 'azure-cli' },
        { name: 'contoso', project: null, method: 'azure-cli' },
        { name: 'zeta', project: 'Web', method: 'pat' },
      ],
    })
    expect(response.body).not.toContain(FAKE_PAT)
    expect(response.body).not.toContain('fake-tenant')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(
      Object.keys(response.headers).filter((name) => name.startsWith('access-control-')),
    ).toEqual([])
  })

  test('reads the settings on every request', async () => {
    current = savedSettings()
    const before = loads
    await post({ 'x-azdiffs-key': KEY })
    current = emptySettings()
    const response = await post({ 'x-azdiffs-key': KEY })
    expect(loads).toBe(before + 2)
    expect(JSON.parse(response.body)).toEqual({ defaultOrganization: null, organizations: [] })
  })

  test('refuses with an empty 403 when any of the five guard conditions fails', async () => {
    current = savedSettings()
    const port = running.port
    const before = loads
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
      const response = await post(headers, method)
      expect(response.status).toBe(403)
      expect(response.body).toBe('')
      expect(response.headers['access-control-allow-origin']).toBeUndefined()
    }
    expect(loads).toBe(before)
  })

  test('an oversized body is 400; an unreadable settings file is 503', async () => {
    current = savedSettings()
    expect((await post({ 'x-azdiffs-key': KEY }, 'POST', 'x'.repeat(5000))).status).toBe(400)
    current = new Error('broken file')
    const response = await post({ 'x-azdiffs-key': KEY })
    expect(response.status).toBe(503)
    expect(JSON.parse(response.body)).toEqual({ error: 'settings-unreadable' })
  })
})

describe('toSettingsResponse', () => {
  test('only names, projects and methods: the serialized answer has no token', () => {
    const answer = toSettingsResponse(savedSettings())
    expect(JSON.stringify(answer)).not.toContain(FAKE_PAT)
    for (const entry of answer.organizations) {
      expect(Object.keys(entry).sort()).toEqual(['method', 'name', 'project'])
    }
  })
})
