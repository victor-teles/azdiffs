import { stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

export type StaticLookup =
  | { kind: 'file'; filePath: string; contentType: string; cacheControl: string }
  | { kind: 'fallback' }
  | { kind: 'not-found' }

export const INDEX_FILE = 'index.html'
export const NO_CACHE = 'no-cache'
const IMMUTABLE = 'public, max-age=31536000, immutable'

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

/** Vite writes content-hashed files as `assets/<name>-<hash>.<ext>`. */
const HASHED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/

export function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

export function cacheControlFor(urlPath: string): string {
  return HASHED_ASSET.test(urlPath) ? IMMUTABLE : NO_CACHE
}

/**
 * Maps a URL path (without query) to an absolute file path inside `webRoot`.
 * Returns null when the path cannot be decoded, contains a NUL byte or a
 * backslash, or resolves outside the web root.
 */
export function resolveInsideRoot(webRoot: string, urlPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return null
  }
  if (!decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\')) return null

  const root = resolve(webRoot)
  const candidate = resolve(root, `.${decoded}`)
  return candidate === root || candidate.startsWith(root + sep) ? candidate : null
}

/**
 * Decides what to serve for a GET of `urlPath`: an existing file, the
 * single-page fallback, or nothing (escapes, and missing build assets, whose
 * HTML fallback would only fail later as a script with the wrong type).
 */
export async function lookupStatic(webRoot: string, urlPath: string): Promise<StaticLookup> {
  const filePath = resolveInsideRoot(webRoot, urlPath)
  if (filePath === null) return { kind: 'not-found' }

  const isRoot = filePath === resolve(webRoot)
  const target = isRoot ? resolve(webRoot, INDEX_FILE) : filePath
  if (await isFile(target)) {
    return {
      kind: 'file',
      filePath: target,
      contentType: contentTypeFor(target),
      cacheControl: isRoot ? NO_CACHE : cacheControlFor(urlPath),
    }
  }

  if (urlPath.startsWith('/assets/') && extname(urlPath) !== '') return { kind: 'not-found' }
  return { kind: 'fallback' }
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile()
  } catch {
    return false
  }
}
