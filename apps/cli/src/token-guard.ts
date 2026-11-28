import { createHash, timingSafeEqual } from 'node:crypto'

/** The request header that carries the launch key. */
export const LAUNCH_KEY_HEADER = 'x-azdiffs-key'

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]'])
const HOST_CHARACTERS = /^[A-Za-z0-9.:[\]-]+$/

/** Node's incoming headers: lower-cased names; repeated headers may arrive as arrays. */
export type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>

/**
 * Decides whether a request may receive a credential from `POST /api/token`. Every
 * condition must hold:
 *
 * 1. The method is POST.
 * 2. `Host` names a loopback hostname (defeats DNS rebinding).
 * 3. `Origin`, when present, has the same scheme-less host and port as `Host`.
 * 4. `Sec-Fetch-Site`, when present, is `same-origin`.
 * 5. `X-Azdiffs-Key` equals the launch key (constant-time comparison).
 */
export function isTokenRequestAllowed(
  method: string | undefined,
  headers: RequestHeaders,
  launchKey: string,
): boolean {
  if (method !== 'POST') return false

  const host = loopbackHost(single(headers.host))
  if (host === null) return false

  const origin = headers.origin
  if (origin !== undefined) {
    const value = single(origin)
    if (value === undefined || !sameHost(value, host)) return false
  }

  const site = headers['sec-fetch-site']
  if (site !== undefined && single(site) !== 'same-origin') return false

  const key = single(headers[LAUNCH_KEY_HEADER])
  return key !== undefined && launchKey.length > 0 && constantTimeEqual(key, launchKey)
}

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/** The normalized `host[:port]` when the Host header names a loopback hostname. */
function loopbackHost(value: string | undefined): string | null {
  if (value === undefined || !HOST_CHARACTERS.test(value)) return null
  let url: URL
  try {
    url = new URL(`http://${value}`)
  } catch {
    return null
  }
  return LOOPBACK_HOSTNAMES.has(url.hostname) ? url.host : null
}

function sameHost(origin: string, host: string): boolean {
  try {
    const url = new URL(origin)
    return url.protocol === 'http:' && url.origin === origin.replace(/\/$/, '') && url.host === host
  } catch {
    return false
  }
}

/** Hashing first makes the comparison constant-time regardless of the input lengths. */
function constantTimeEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}
