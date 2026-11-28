import { createServer, request as httpRequest, type Server } from 'node:http'
import { E2E_LAUNCH_KEY, FAKE_ACCESS_TOKEN } from './support/env.ts'
import { expect, test } from './support/test.ts'

const PORT = 4799
const TOKEN_URL = `http://127.0.0.1:${PORT}/api/token`

function rawPost(headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ organization: 'fixture-org' })
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: PORT,
        method: 'POST',
        path: '/api/token',
        headers: { 'content-type': 'application/json', ...headers },
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          text += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

test('a raw request with the right key but a foreign Host header is refused', async () => {
  const refused = await rawPost({ host: `evil.example:${PORT}`, 'x-azdiffs-key': E2E_LAUNCH_KEY })
  expect(refused).toEqual({ status: 403, body: '' })

  // The same request from a loopback Host succeeds, so the Host check is what refused it.
  const granted = await rawPost({ host: `127.0.0.1:${PORT}`, 'x-azdiffs-key': E2E_LAUNCH_KEY })
  expect(granted.status).toBe(200)
  expect(granted.body).toContain(`Bearer ${FAKE_ACCESS_TOKEN}`)
})

test.describe('another website', () => {
  let foreign: Server
  let foreignOrigin: string

  test.beforeAll(async () => {
    foreign = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end('<!doctype html><title>Some other site</title><p>other site</p>')
    })
    await new Promise<void>((resolve) => foreign.listen(0, '127.0.0.1', resolve))
    const address = foreign.address()
    foreignOrigin = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
  })

  test.afterAll(async () => {
    await new Promise<void>((resolve) => foreign.close(() => resolve()))
  })

  test('cannot obtain a token from a page on another origin, with or without the key', async ({
    page,
  }) => {
    await page.goto(foreignOrigin)
    const outcomes = await page.evaluate(
      async ({ url, key }) => {
        const attempt = async (init: RequestInit): Promise<string> => {
          try {
            const response = await fetch(url, init)
            if (response.type === 'opaque') return 'opaque'
            return `readable ${response.status}: ${await response.text()}`
          } catch {
            return 'blocked'
          }
        }
        const body = JSON.stringify({ organization: 'fixture-org' })
        return [
          await attempt({ method: 'POST', headers: { 'content-type': 'application/json' }, body }),
          await attempt({
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-azdiffs-key': key },
            body,
          }),
          // A "simple" request needs no preflight. The guard refuses it (cross-site, foreign
          // Origin, no key) and Cross-Origin-Resource-Policy keeps even the refusal unreadable.
          await attempt({ method: 'POST', body, mode: 'no-cors' }),
          await attempt({ method: 'POST', body, headers: { 'content-type': 'text/plain' } }),
        ]
      },
      { url: TOKEN_URL, key: E2E_LAUNCH_KEY },
    )
    expect(outcomes).toEqual(['blocked', 'blocked', 'blocked', 'blocked'])
  })
})
