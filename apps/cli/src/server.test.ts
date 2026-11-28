import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTENT_SECURITY_POLICY, type RunningServer, startServer } from './server.ts'

let root: string
let running: RunningServer

interface RawResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

/** Sends the path byte-for-byte; fetch() would normalize `..` segments before sending. */
function rawRequest(method: string, path: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: running.port, method, path }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        body += chunk
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'azdiffs-server-'))
  const webRoot = join(root, 'web')
  await mkdir(join(webRoot, 'assets'), { recursive: true })
  await writeFile(join(webRoot, 'index.html'), '<!doctype html><title>azdiffs</title>')
  await writeFile(join(webRoot, 'assets', 'index-Bx3kQ9_a.js'), 'export {}')
  await writeFile(join(root, 'secret.txt'), 'outside the web root')
  running = await startServer({ version: '9.9.9', webRoot }, 0)
})

afterAll(async () => {
  await running.close()
  await rm(root, { recursive: true, force: true })
})

describe('server', () => {
  test('GET /api/health identifies azdiffs and its version', async () => {
    const response = await fetch(`${running.origin}/api/health`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toEqual({ name: 'azdiffs', version: '9.9.9' })
  })

  test('an unknown /api path is a JSON 404', async () => {
    for (const path of ['/api/nope', '/api', '/api/health/extra']) {
      const response = await fetch(`${running.origin}${path}`)
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'not-found' })
    }
  })

  test('a known /api path with the wrong method is a 405', async () => {
    const response = await fetch(`${running.origin}/api/health`, { method: 'DELETE' })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET')
  })

  test('every response carries the security headers', async () => {
    const responses = await Promise.all([
      fetch(`${running.origin}/api/health`),
      fetch(`${running.origin}/api/nope`),
      fetch(`${running.origin}/`),
      fetch(`${running.origin}/assets/index-Bx3kQ9_a.js`),
      fetch(`${running.origin}/`, { method: 'POST' }),
      rawRequest('GET', '/../secret.txt'),
    ])
    for (const response of responses) {
      const get = (name: string): string | null => {
        if (response instanceof Response) return response.headers.get(name)
        const value = response.headers[name]
        return typeof value === 'string' ? value : null
      }
      expect(get('x-content-type-options')).toBe('nosniff')
      expect(get('referrer-policy')).toBe('no-referrer')
      expect(get('cross-origin-resource-policy')).toBe('same-origin')
    }
  })

  test('serves files with caching and falls back to index.html for deep paths', async () => {
    const asset = await fetch(`${running.origin}/assets/index-Bx3kQ9_a.js`)
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await asset.text()).toBe('export {}')

    const deep = await fetch(`${running.origin}/a/b/_git/c/pullrequest/1?x=1`)
    expect(deep.status).toBe(200)
    expect(deep.headers.get('cache-control')).toBe('no-cache')
    expect(await deep.text()).toContain('<title>azdiffs</title>')
  })

  test('HTML responses carry the Content Security Policy; other files do not need it', async () => {
    for (const path of ['/', '/index.html', '/a/b/_git/c/pullrequest/1']) {
      const response = await fetch(`${running.origin}${path}`)
      expect(response.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    }
    expect(CONTENT_SECURITY_POLICY).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com; " +
        "img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; " +
        "base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    )
    const asset = await fetch(`${running.origin}/assets/index-Bx3kQ9_a.js`)
    expect(asset.headers.get('content-security-policy')).toBeNull()
  })

  test('HEAD returns headers without a body', async () => {
    const response = await rawRequest('HEAD', '/')
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(response.body).toBe('')
  })

  test('POST / is a 405', async () => {
    const response = await fetch(`${running.origin}/`, { method: 'POST' })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })

  test('paths escaping the web root are 404 and never leak the file', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/x%00']) {
      const response = await rawRequest('GET', path)
      expect(response.status).toBe(404)
      expect(response.body).not.toContain('outside the web root')
    }
  })

  test('binds to the loopback interface only', async () => {
    const address = running.server.address()
    expect(typeof address === 'object' && address !== null ? address.address : null).toBe(
      '127.0.0.1',
    )

    const external = Object.values(networkInterfaces())
      .flat()
      .find((info) => info !== undefined && info.family === 'IPv4' && !info.internal)
    if (external === undefined) return

    const reachable = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: external.address, port: running.port })
      socket.once('connect', () => {
        socket.destroy()
        resolve(true)
      })
      socket.once('error', () => resolve(false))
    })
    expect(reachable).toBe(false)
  })
})

describe('server without a web root (development)', () => {
  test('serves /api and nothing else', async () => {
    const dev = await startServer({ version: '0.0.0', webRoot: null }, 0)
    try {
      expect((await fetch(`${dev.origin}/api/health`)).status).toBe(200)
      expect((await fetch(`${dev.origin}/`)).status).toBe(404)
    } finally {
      await dev.close()
    }
  })
})
