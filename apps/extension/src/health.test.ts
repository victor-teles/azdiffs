import { expect, test } from 'bun:test'
import { checkServer, type Fetch } from './health.ts'

const answering =
  (body: unknown, status = 200): Fetch =>
  async () =>
    new Response(JSON.stringify(body), { status })

test('azdiffs answering its health check is running', async () => {
  let requested = ''
  const fetchImpl: Fetch = async (input) => {
    requested = input
    return new Response(JSON.stringify({ name: 'azdiffs', version: '0.1.0' }))
  }
  expect(await checkServer('http://127.0.0.1:4747', fetchImpl)).toEqual({
    running: true,
    version: '0.1.0',
  })
  expect(requested).toBe('http://127.0.0.1:4747/api/health')
})

test('another server on the port is not azdiffs', async () => {
  expect(await checkServer('http://x', answering({ name: 'vite' }))).toEqual({ running: false })
})

test('an error status is not running', async () => {
  expect(await checkServer('http://x', answering({ name: 'azdiffs' }, 500))).toEqual({
    running: false,
  })
})

test('a page that is not JSON is not running', async () => {
  const html: Fetch = async () => new Response('<!doctype html>')
  expect(await checkServer('http://x', html)).toEqual({ running: false })
})

test('a refused connection is not running', async () => {
  const refused: Fetch = async () => {
    throw new TypeError('fetch failed')
  }
  expect(await checkServer('http://x', refused)).toEqual({ running: false })
})

test('a server that does not answer in time is not running', async () => {
  const hanging: Fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })
  expect(await checkServer('http://x', hanging, 20)).toEqual({ running: false })
})
