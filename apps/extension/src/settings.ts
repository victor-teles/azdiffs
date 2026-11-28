import type { StorageArea } from './browser-api.ts'

export const DEFAULT_SERVER_URL = 'http://127.0.0.1:4747'

/**
 * The hosts the server may run on. azdiffs only listens on loopback, and its token endpoint
 * refuses any other Host header, so a remote address could never sign in.
 */
export const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', 'localhost']

/** Host permissions for every loopback host, on any port. */
export const LOOPBACK_ORIGINS: readonly string[] = LOOPBACK_HOSTS.map((host) => `http://${host}/*`)

export interface Settings {
  /** Whether pull request links go to azdiffs. */
  enabled: boolean
  /** The azdiffs server's origin, such as `http://127.0.0.1:4747`. */
  serverUrl: string
  /** Whether to show a notification when a link stays in Azure DevOps because azdiffs is stopped. */
  notify: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  serverUrl: DEFAULT_SERVER_URL,
  notify: true,
}

const STORAGE_KEY = 'settings'

export type ServerUrlResult = { ok: true; origin: string } | { ok: false; reason: string }

/**
 * Reads a server address typed by the user. Accepts `127.0.0.1:5000`, `localhost:4747`,
 * or a full `http://…` URL; a path, query, or fragment is not allowed.
 */
export function normalizeServerUrl(input: string): ServerUrlResult {
  const trimmed = input.trim()
  if (trimmed.length === 0) return { ok: false, reason: 'Enter the address azdiffs runs on.' }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, reason: 'This is not a valid address.' }
  }

  if (url.protocol !== 'http:') {
    return { ok: false, reason: 'azdiffs serves plain http://; use an http:// address.' }
  }
  if (!LOOPBACK_HOSTS.includes(url.hostname)) {
    return {
      ok: false,
      reason: 'azdiffs only runs on this computer: use 127.0.0.1 or localhost.',
    }
  }
  if (url.username !== '' || url.password !== '') {
    return { ok: false, reason: 'Leave out the user name and password.' }
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return { ok: false, reason: 'Use the address alone, without a path.' }
  }
  return { ok: true, origin: url.origin }
}

/** The saved settings, with defaults for anything missing or invalid. */
export async function loadSettings(storage: StorageArea): Promise<Settings> {
  const stored = (await storage.get(STORAGE_KEY))[STORAGE_KEY]
  return parseSettings(stored)
}

export async function saveSettings(storage: StorageArea, settings: Settings): Promise<void> {
  await storage.set({ [STORAGE_KEY]: settings })
}

export function parseSettings(value: unknown): Settings {
  if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS
  const record = value as Record<string, unknown>
  const flag = (name: 'enabled' | 'notify') => {
    const stored = record[name]
    return typeof stored === 'boolean' ? stored : DEFAULT_SETTINGS[name]
  }
  const server =
    typeof record.serverUrl === 'string' ? normalizeServerUrl(record.serverUrl) : undefined
  return {
    enabled: flag('enabled'),
    serverUrl: server?.ok === true ? server.origin : DEFAULT_SETTINGS.serverUrl,
    notify: flag('notify'),
  }
}
