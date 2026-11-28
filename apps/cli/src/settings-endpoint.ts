import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ApiRoute } from './server.ts'
import type { Settings } from './settings.ts'
import { isTokenRequestAllowed } from './token-guard.ts'

export const SETTINGS_PATH = '/api/settings'
const MAX_BODY_BYTES = 1024

/** One saved organization, as the page may see it: never a credential. */
export interface SettingsOrganization {
  name: string
  /** The default project, or null for all projects. */
  project: string | null
  method: 'azure-cli' | 'pat'
}

/** What `POST /api/settings` answers with. */
export interface SettingsResponse {
  defaultOrganization: string | null
  /** Sorted by name, the default first. */
  organizations: SettingsOrganization[]
}

export interface SettingsRouteOptions {
  launchKey: string
  /** The current settings (the server reloads them per request). */
  loadSettings: () => Settings | Promise<Settings>
}

/**
 * `POST /api/settings` → the saved organizations, their default projects and sign-in
 * methods. Read-only. Guarded exactly like `POST /api/token` (the same function), so
 * anything failing the guard gets the same empty `403`, and no CORS headers are set.
 * The answer is built field by field from `Settings.organizations`; the stored tokens are
 * never read here.
 */
export function createSettingsRoute(options: SettingsRouteOptions): ApiRoute {
  return {
    method: '*',
    path: SETTINGS_PATH,
    handle: (request, response) => handleSettingsRequest(options, request, response),
  }
}

async function handleSettingsRequest(
  options: SettingsRouteOptions,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (!isTokenRequestAllowed(request.method, request.headers, options.launchKey)) {
    response.writeHead(403, { 'Cache-Control': 'no-store', 'Content-Length': 0 })
    response.end()
    request.resume()
    return
  }
  // The body carries nothing; it is drained (and bounded) so the connection stays clean.
  if (!(await drainBody(request))) {
    return send(response, 400, { error: 'invalid-request' })
  }
  let settings: Settings
  try {
    settings = await options.loadSettings()
  } catch {
    return send(response, 503, { error: 'settings-unreadable' })
  }
  return send(response, 200, toSettingsResponse(settings))
}

export function toSettingsResponse(settings: Settings): SettingsResponse {
  const organizations: SettingsOrganization[] = [...settings.organizations.entries()]
    .map(([name, entry]) => ({ name, project: entry.project, method: entry.auth.method }))
    .sort((a, b) => {
      if (a.name === settings.defaultOrganization) return -1
      if (b.name === settings.defaultOrganization) return 1
      return a.name.localeCompare(b.name)
    })
  return { defaultOrganization: settings.defaultOrganization, organizations }
}

function drainBody(request: IncomingMessage): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
    })
    request.once('end', () => resolve(size <= MAX_BODY_BYTES))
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
