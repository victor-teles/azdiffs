import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  type Credential,
  type CredentialMethod,
  type CredentialSource,
  credentialFailureKind,
} from './credentials.ts'
import type { ApiRoute } from './server.ts'
import { isValidOrganizationName } from './settings.ts'
import { isTokenRequestAllowed } from './token-guard.ts'

export const TOKEN_PATH = '/api/token'
const MAX_BODY_BYTES = 1024

/**
 * Picks the credential source for a request. `organization` is a validated
 * organization name, or null for account-level calls (profile, organization list).
 * It selects a saved entry or the Azure CLI fallback; it never reaches a command line
 * or a file path.
 */
export type CredentialSourceFor = (
  organization: string | null,
) => CredentialSource | Promise<CredentialSource>

/** What `POST /api/token` answers with on success. */
export interface TokenResponse extends Credential {
  method: CredentialMethod
}

export interface TokenRouteOptions {
  launchKey: string
  credentialSourceFor: CredentialSourceFor
}

/**
 * `POST /api/token` with JSON `{ organization }` → `{ authorization, expiresAt, method }`.
 * Registered for every method so that anything failing the guard gets the same empty
 * `403`. It never sets CORS headers, so cross-origin preflights fail.
 */
export function createTokenRoute(options: TokenRouteOptions): ApiRoute {
  return {
    method: '*',
    path: TOKEN_PATH,
    handle: (request, response) => handleTokenRequest(options, request, response),
  }
}

async function handleTokenRequest(
  options: TokenRouteOptions,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (!isTokenRequestAllowed(request.method, request.headers, options.launchKey)) {
    response.writeHead(403, { 'Cache-Control': 'no-store', 'Content-Length': 0 })
    response.end()
    request.resume()
    return
  }

  const organization = await readOrganization(request)
  if (organization === undefined) {
    return send(response, 400, { error: 'invalid-organization' })
  }

  try {
    const source = await options.credentialSourceFor(organization)
    const credential = await source.getAuthorization()
    const body: TokenResponse = {
      authorization: credential.authorization,
      expiresAt: credential.expiresAt,
      method: source.method,
    }
    return send(response, 200, body)
  } catch (error) {
    return send(response, 503, { error: credentialFailureKind(error) })
  }
}

/** The validated organization name, null when absent, or undefined when invalid. */
async function readOrganization(request: IncomingMessage): Promise<string | null | undefined> {
  const type = request.headers['content-type'] ?? ''
  if (!/^application\/json\b/i.test(type)) return undefined

  const text = await readBody(request)
  if (text === null) return undefined
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
  const organization = 'organization' in body ? body.organization : null
  if (organization === null || organization === undefined) return null
  return typeof organization === 'string' && isValidOrganizationName(organization)
    ? organization
    : undefined
}

function readBody(request: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    })
    request.once('end', () =>
      resolve(size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8')),
    )
    request.once('error', reject)
  })
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  response.end(payload)
}
