import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lookupStatic, resolveInsideRoot } from './static.ts'

let root: string
let webRoot: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'azdiffs-static-'))
  webRoot = join(root, 'web')
  await mkdir(join(webRoot, 'assets'), { recursive: true })
  await writeFile(join(webRoot, 'index.html'), '<!doctype html>')
  await writeFile(join(webRoot, 'favicon.svg'), '<svg/>')
  await writeFile(join(webRoot, 'assets', 'index-Bx3kQ9_a.js'), 'export {}')
  await writeFile(join(root, 'secret.txt'), 'outside the web root')
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('lookupStatic', () => {
  test('serves an existing file with its content type and no-cache', async () => {
    expect(await lookupStatic(webRoot, '/favicon.svg')).toEqual({
      kind: 'file',
      filePath: join(webRoot, 'favicon.svg'),
      contentType: 'image/svg+xml',
      cacheControl: 'no-cache',
    })
  })

  test('caches hashed assets forever', async () => {
    expect(await lookupStatic(webRoot, '/assets/index-Bx3kQ9_a.js')).toEqual({
      kind: 'file',
      filePath: join(webRoot, 'assets', 'index-Bx3kQ9_a.js'),
      contentType: 'text/javascript; charset=utf-8',
      cacheControl: 'public, max-age=31536000, immutable',
    })
  })

  test('serves index.html for the root with no-cache', async () => {
    expect(await lookupStatic(webRoot, '/')).toMatchObject({
      kind: 'file',
      filePath: join(webRoot, 'index.html'),
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'no-cache',
    })
  })

  test('falls back to the single-page app for unknown paths', async () => {
    expect(await lookupStatic(webRoot, '/contoso/Payments/_git/api/pullrequest/1')).toEqual({
      kind: 'fallback',
    })
    expect(await lookupStatic(webRoot, '/assets')).toEqual({ kind: 'fallback' })
  })

  test('does not fall back for a missing build asset', async () => {
    expect(await lookupStatic(webRoot, '/assets/gone-Bx3kQ9_a.js')).toEqual({ kind: 'not-found' })
  })

  const traversals = [
    '/../secret.txt',
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/assets/..%2f..%2fsecret.txt',
    '/%2e%2e%2fsecret.txt',
    '/..%5csecret.txt',
    '/favicon.svg%00.html',
    '/%00',
    '/%E0%A4%A',
  ]
  for (const path of traversals) {
    test(`does not serve ${path}`, async () => {
      expect(await lookupStatic(webRoot, path)).toEqual({ kind: 'not-found' })
    })
  }
})

describe('resolveInsideRoot', () => {
  test('keeps decoded paths inside the root', () => {
    expect(resolveInsideRoot('/srv/web', '/a%20b/c.js')).toBe('/srv/web/a b/c.js')
    expect(resolveInsideRoot('/srv/web', '/a/../b.js')).toBe('/srv/web/b.js')
  })

  test('rejects a sibling directory that shares the root prefix', () => {
    expect(resolveInsideRoot('/srv/web', '/../web-other/x')).toBeNull()
  })
})
