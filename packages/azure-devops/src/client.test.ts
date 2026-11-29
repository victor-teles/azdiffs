import { describe, expect, test } from 'bun:test'
import * as v from 'valibot'
import {
  backoffDelay,
  createAzureDevOpsClient,
  type FetchLike,
  type RequestOptions,
} from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import { listOf, parseResponse } from './parse.ts'

const AUTH = 'Bearer fake-test-token'

interface Call {
  url: string
  init: RequestInit | undefined
}

function fakeFetch(responses: Array<Response | Error>) {
  const calls: Call[] = []
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init })
    const next = responses.shift()
    if (next === undefined) throw new Error('no more responses')
    if (next instanceof Error) throw next
    return next
  }
  const fetchLike: FetchLike = impl
  return { calls, fetch: fetchLike }
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })
}

function setup(responses: Array<Response | Error>, organization: string | null = 'contoso') {
  const fake = fakeFetch(responses)
  const sleeps: number[] = []
  const rejected: string[] = []
  const client = createAzureDevOpsClient({
    organization,
    getAuthorization: () => AUTH,
    onUnauthorized: (authorization) => rejected.push(authorization),
    fetch: fake.fetch,
    retry: {
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      random: () => 0.5,
    },
  })
  return { client, calls: fake.calls, sleeps, rejected }
}

async function errorOf(promise: Promise<unknown>): Promise<AzureDevOpsError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof AzureDevOpsError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

const GET: RequestOptions = { path: ['_apis', 'connectionData'] }

describe('transport', () => {
  test('builds the organization URL, encodes segments and sends the header', async () => {
    const { client, calls } = setup([json({ ok: true })])
    const response = await client.json({ path: ['Big Project', '_apis', 'git', 'pullrequests', 7] })
    expect(response.data).toEqual({ ok: true })
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/Big%20Project/_apis/git/pullrequests/7?api-version=7.1',
    )
    const headers = new Headers(calls[0]?.init?.headers)
    expect(headers.get('authorization')).toBe(AUTH)
    expect(headers.get('x-tfs-fedauthredirect')).toBe('Suppress')
    expect(calls[0]?.init?.credentials).toBe('omit')
  })

  test('encodes non-ASCII and reserved characters in path segments', async () => {
    const { client, calls } = setup([json({})])
    await client.json({ path: ['Projeto Ação/#?', '_apis'] })
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/Projeto%20A%C3%A7%C3%A3o%2F%23%3F/_apis?api-version=7.1',
    )
  })

  test('encodes dotted and $-prefixed query names, skips empty values, overrides api-version', async () => {
    const { client, calls } = setup([json([])])
    await client.json({
      path: ['_apis', 'x'],
      apiVersion: '7.1-preview.1',
      query: {
        'searchCriteria.status': 'active',
        $top: 10,
        skipped: undefined,
        none: null,
        ids: [1, 2],
        text: 'a&b=c d',
      },
    })
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/_apis/x?searchCriteria.status=active&$top=10&ids=1%2C2&text=a%26b%3Dc%20d&api-version=7.1-preview.1',
    )
  })

  test('account-level calls go to app.vssps.visualstudio.com and need no organization', async () => {
    const { client, calls } = setup([json({})], null)
    await client.json({ base: 'account', path: ['_apis', 'profile', 'profiles', 'me'] })
    expect(calls[0]?.url).toBe(
      'https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1',
    )
    const error = await errorOf(client.json(GET))
    expect(error.kind).toBe('unexpected')
  })

  test('refuses an origin outside the allow-list before calling fetch', async () => {
    const { client, calls } = setup([json({})])
    for (const url of [
      'https://evil.example/_apis/x',
      'http://dev.azure.com/contoso/_apis/x',
      'https://dev.azure.com.evil.example/x',
      'https://user@evil.example/x',
    ]) {
      const error = await errorOf(client.json({ url }))
      expect(error.kind).toBe('unexpected')
      expect(error.message).not.toContain('fake-test-token')
    }
    expect(calls).toHaveLength(0)
  })

  test('accepts an absolute URL on an allowed origin and keeps its query', async () => {
    const { client, calls } = setup([json({})])
    await client.json({ url: 'https://dev.azure.com/contoso/_apis/x?continuationToken=abc' })
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/_apis/x?continuationToken=abc&api-version=7.1',
    )
  })

  test('maps each status to an error kind', async () => {
    const cases: Array<[Response, AzureDevOpsError['kind']]> = [
      [json({ message: 'TF400813: not authorized' }, 401), 'unauthorized'],
      [json({}, 403), 'forbidden'],
      [json({}, 404), 'not-found'],
      [json({}, 500), 'unexpected'],
      [
        new Response(null, { status: 302, headers: { location: 'https://x/_signin' } }),
        'unauthorized',
      ],
    ]
    for (const [response, kind] of cases) {
      const { client } = setup([response])
      const error = await errorOf(client.json({ ...GET, method: 'POST', body: {} }))
      expect(error.kind).toBe(kind)
      expect(error.status).toBe(response.status)
    }
  })

  test("uses Azure DevOps's message when the error body is JSON", async () => {
    const { client } = setup([
      json({ message: 'TF401019: The Git repository does not exist' }, 404),
    ])
    const error = await errorOf(client.json(GET))
    expect(error.message).toBe('TF401019: The Git repository does not exist')
  })

  test('203 with an HTML sign-in page is unauthorized and reports the rejected header', async () => {
    const { client, rejected } = setup([
      new Response('<html>Sign in</html>', {
        status: 203,
        headers: { 'content-type': 'text/html' },
      }),
    ])
    const error = await errorOf(client.json(GET))
    expect(error.kind).toBe('unauthorized')
    expect(rejected).toEqual([AUTH])
  })

  test('a 200 HTML body where JSON was requested is unauthorized', async () => {
    const { client } = setup([
      new Response('<html>Sign in</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    ])
    expect((await errorOf(client.json(GET))).kind).toBe('unauthorized')
  })

  test('invalid JSON is unexpected', async () => {
    const { client } = setup([
      new Response('{not json', { status: 200, headers: { 'content-type': 'application/json' } }),
    ])
    expect((await errorOf(client.json(GET))).kind).toBe('unexpected')
  })

  test('binary mode returns the bytes', async () => {
    const { client, calls } = setup([new Response(new Uint8Array([1, 2, 3]))])
    const response = await client.binary({
      path: ['_apis', 'blob'],
      accept: 'application/octet-stream',
    })
    expect([...new Uint8Array(response.data)]).toEqual([1, 2, 3])
    expect(new Headers(calls[0]?.init?.headers).get('accept')).toBe('application/octet-stream')
  })

  test('GET retries 429 and network failures with backoff, at most 3 attempts', async () => {
    const { client, calls, sleeps } = setup([
      json({}, 429),
      new TypeError('fetch failed'),
      json({ ok: 1 }),
    ])
    expect((await client.json(GET)).data).toEqual({ ok: 1 })
    expect(calls).toHaveLength(3)
    expect(sleeps).toEqual([backoffDelay(1, () => 0.5), backoffDelay(2, () => 0.5)])

    const exhausted = setup([json({}, 429), json({}, 429), json({}, 429), json({})])
    const error = await errorOf(exhausted.client.json(GET))
    expect(error.kind).toBe('rate-limited')
    expect(exhausted.calls).toHaveLength(3)

    const offline = setup([new TypeError('x'), new TypeError('x'), new TypeError('x')])
    expect((await errorOf(offline.client.json(GET))).kind).toBe('network')
  })

  test('non-GET requests are never retried', async () => {
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE'] as const) {
      const { client, calls } = setup([json({}, 429), json({})])
      expect((await errorOf(client.json({ ...GET, method, body: { a: 1 } }))).kind).toBe(
        'rate-limited',
      )
      expect(calls).toHaveLength(1)
      const network = setup([new TypeError('x'), json({})])
      expect((await errorOf(network.client.json({ ...GET, method }))).kind).toBe('network')
      expect(network.calls).toHaveLength(1)
    }
  })

  test('other errors are not retried', async () => {
    const { client, calls } = setup([json({}, 401), json({})])
    await errorOf(client.json(GET))
    expect(calls).toHaveLength(1)
  })

  test('backoff grows exponentially with jitter and caps at 30 s', () => {
    expect(backoffDelay(1, () => 0)).toBe(250)
    expect(backoffDelay(1, () => 0.999)).toBeLessThanOrEqual(500)
    expect(backoffDelay(2, () => 0)).toBe(500)
    expect(backoffDelay(20, () => 0.999)).toBeLessThanOrEqual(30_000)
    expect(backoffDelay(20, () => 0)).toBe(15_000)
  })

  test('an abort is passed through, not wrapped or retried', async () => {
    const controller = new AbortController()
    controller.abort()
    const seen: Array<AbortSignal | null | undefined> = []
    const aborting = createAzureDevOpsClient({
      organization: 'contoso',
      getAuthorization: () => AUTH,
      fetch: fakeFetchThat(async (init) => {
        seen.push(init?.signal)
        throw init?.signal?.reason
      }),
    })
    const outcome: unknown = await aborting
      .json({ ...GET, signal: controller.signal })
      .catch((e) => e)
    expect(outcome).not.toBeInstanceOf(AzureDevOpsError)
    expect(outcome).toBe(controller.signal.reason)
    expect(seen).toEqual([controller.signal])
  })

  test('JSON bodies are serialized with a content type', async () => {
    const { client, calls } = setup([json({})])
    await client.json({ ...GET, method: 'POST', body: { a: 1 } })
    expect(calls[0]?.init?.body).toBe('{"a":1}')
    expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json')
  })

  test('byte bodies are sent unchanged with their content type', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0])
    const buffer = new Uint8Array([1, 2, 3]).buffer
    const blob = new Blob([new Uint8Array([4, 5])], { type: 'image/png' })
    const { client, calls } = setup([json({}), json({}), json({})])
    const send = (body: unknown) =>
      client.json({ ...GET, method: 'POST', body, contentType: 'application/octet-stream' })
    await send(bytes)
    await send(buffer)
    await send(blob)
    expect(calls.map((call) => call.init?.body)).toEqual([bytes, buffer, blob])
    for (const call of calls) {
      expect(new Headers(call.init?.headers).get('content-type')).toBe('application/octet-stream')
    }
  })

  test('a string body with its own content type and an object body are unchanged', async () => {
    const { client, calls } = setup([json({}), json({})])
    await client.json({ ...GET, method: 'POST', body: 'raw text', contentType: 'text/plain' })
    await client.json({ ...GET, method: 'PATCH', body: [{ op: 'add' }] })
    expect(calls[0]?.init?.body).toBe('raw text')
    expect(calls[1]?.init?.body).toBe('[{"op":"add"}]')
  })

  test('a byte body without a content type is refused before any request', async () => {
    const { client, calls } = setup([json({})])
    const error = await errorOf(client.json({ ...GET, method: 'POST', body: new Uint8Array(1) }))
    expect(error.kind).toBe('unexpected')
    expect(calls).toHaveLength(0)
  })
})

function fakeFetchThat(handler: (init: RequestInit | undefined) => Promise<Response>): FetchLike {
  return (_input, init) => handler(init)
}

describe('parsing helpers', () => {
  const Item = v.object({ name: v.string() })

  test('listOf accepts both the envelope and a bare array', () => {
    expect(parseResponse(listOf(Item), { value: [{ name: 'a' }], count: 1 }, 'list')).toEqual([
      { name: 'a' },
    ])
    expect(parseResponse(listOf(Item), [{ name: 'b' }], 'list')).toEqual([{ name: 'b' }])
  })

  test('a malformed payload is unexpected and does not echo values', () => {
    let caught: unknown
    try {
      parseResponse(listOf(Item), { value: [{ name: 42, secret: 'do-not-echo' }] }, 'list')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AzureDevOpsError)
    expect(caught instanceof AzureDevOpsError && caught.kind).toBe('unexpected')
    expect(caught instanceof Error && caught.message).not.toContain('do-not-echo')
  })
})
