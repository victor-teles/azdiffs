// The one owner of azdiffs' saved settings: file paths, schema validation, atomic
// writes and file modes. Everything else receives a `Settings` value.
//
// config.json (safe to print):
//   { "version": 1, "defaultOrganization": "contoso",
//     "organizations": { "contoso": { "project": "Payments", "auth": { "method": "azure-cli", "tenant": null } } } }
// credentials.json (never printed, never logged):
//   { "version": 1, "pats": { "fabrikam": "<token>" } }
import { chmod, lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { isValidTenant } from '@azdiffs/azure-devops/az-cli'
import {
  ensurePrivateDirectory,
  PRIVATE_DIRECTORY_MODE,
  PRIVATE_FILE_MODE,
  writePrivateFileAtomic,
} from './config-dir.ts'

export const CONFIG_FILE = 'config.json'
export const CREDENTIALS_FILE = 'credentials.json'
export const SETTINGS_VERSION = 1

/** Letters, digits and hyphens; starts with a letter or digit; at most 50 characters. */
const ORGANIZATION_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,49}$/
const MAX_PROJECT_NAME = 256
const MAX_TOKEN_LENGTH = 1024

export function isValidOrganizationName(value: string): boolean {
  return ORGANIZATION_NAME.test(value)
}

/**
 * An organization as the user may type it: a name, `https://dev.azure.com/{name}[/…]`,
 * or `[https://]{name}.visualstudio.com[/…]`. Returns the lower-cased name, or null.
 */
export function parseOrganizationInput(input: string): string | null {
  const trimmed = input.trim()
  if (isValidOrganizationName(trimmed)) return trimmed.toLowerCase()

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username !== '' || url.password !== '' || url.port !== '') return null

  const host = url.hostname.toLowerCase()
  let name: string | undefined
  if (host === 'dev.azure.com') {
    name = url.pathname.split('/')[1]
  } else if (host.endsWith('.visualstudio.com')) {
    name = host.slice(0, -'.visualstudio.com'.length)
  }
  if (name === undefined) return null
  try {
    name = decodeURIComponent(name)
  } catch {
    return null
  }
  return isValidOrganizationName(name) ? name.toLowerCase() : null
}

export type AuthSettings = { method: 'azure-cli'; tenant: string | null } | { method: 'pat' }

export interface OrganizationSettings {
  /** The default project, or null for all projects. */
  project: string | null
  auth: AuthSettings
}

/**
 * Stored Personal Access Tokens, keyed by lower-cased organization. The tokens are
 * private fields, so printing, inspecting or serializing this object shows nothing.
 */
export class StoredTokens {
  readonly #tokens: ReadonlyMap<string, string>

  constructor(entries: Iterable<readonly [string, string]> = []) {
    this.#tokens = new Map(Array.from(entries, ([name, token]) => [name.toLowerCase(), token]))
  }

  /** The token for exactly this organization, never another one. */
  get(organization: string): string | null {
    return this.#tokens.get(organization.toLowerCase()) ?? null
  }

  has(organization: string): boolean {
    return this.#tokens.has(organization.toLowerCase())
  }

  organizations(): string[] {
    return [...this.#tokens.keys()].sort()
  }

  with(organization: string, token: string | null): StoredTokens {
    const next = new Map(this.#tokens)
    if (token === null) next.delete(organization.toLowerCase())
    else next.set(organization.toLowerCase(), token)
    return new StoredTokens(next)
  }

  /** Only `settings.ts` writes the tokens to disk. */
  serialize(): Record<string, string> {
    return Object.fromEntries([...this.#tokens.entries()].sort(([a], [b]) => a.localeCompare(b)))
  }

  toJSON(): string {
    return '[redacted]'
  }

  toString(): string {
    return '[redacted]'
  }

  [inspect.custom](): string {
    return 'StoredTokens [redacted]'
  }
}

export interface Settings {
  /** A key of `organizations`, or null. */
  readonly defaultOrganization: string | null
  /** Keyed by lower-cased organization name. */
  readonly organizations: ReadonlyMap<string, OrganizationSettings>
  readonly tokens: StoredTokens
}

export function emptySettings(): Settings {
  return { defaultOrganization: null, organizations: new Map(), tokens: new StoredTokens() }
}

/** The saved entry for an organization (any case), or null. */
export function findOrganization(
  settings: Settings,
  organization: string | null,
): OrganizationSettings | null {
  if (organization === null) return null
  return settings.organizations.get(organization.toLowerCase()) ?? null
}

/**
 * Adds or replaces an organization. `token` is the PAT to store for it, or null to
 * delete any stored one.
 */
export function withOrganization(
  settings: Settings,
  organization: string,
  entry: OrganizationSettings,
  options: { token: string | null; makeDefault: boolean },
): Settings {
  const name = organization.toLowerCase()
  const organizations = new Map(settings.organizations)
  organizations.set(name, entry)
  return {
    defaultOrganization:
      options.makeDefault || settings.defaultOrganization === null
        ? name
        : settings.defaultOrganization,
    organizations,
    tokens: settings.tokens.with(name, options.token),
  }
}

/** Forgets an organization and its token. A removed default moves to the first remaining one. */
export function withoutOrganization(settings: Settings, organization: string): Settings {
  const name = organization.toLowerCase()
  const organizations = new Map(settings.organizations)
  organizations.delete(name)
  const defaultOrganization =
    settings.defaultOrganization === name || settings.defaultOrganization === null
      ? ([...organizations.keys()].sort()[0] ?? null)
      : settings.defaultOrganization
  return { defaultOrganization, organizations, tokens: settings.tokens.with(name, null) }
}

/** A settings file that is unreadable or fails validation. Never contains file contents. */
export class SettingsFileError extends Error {
  override readonly name = 'SettingsFileError'
  readonly path: string
  readonly reason: string

  constructor(path: string, reason: string) {
    super(`${path} is not valid azdiffs settings (${reason})`)
    this.path = path
    this.reason = reason
  }
}

export function isSettingsFileError(error: unknown): error is SettingsFileError {
  return error instanceof SettingsFileError
}

export interface LoadOptions {
  /** Treat an invalid file as empty (setup, after the user agreed to replace it). */
  replaceInvalid?: boolean
}

export interface SettingsStore {
  readonly directory: string
  readonly configPath: string
  readonly credentialsPath: string
  /** Missing files read as empty settings. Throws `SettingsFileError` for an invalid file. */
  load(options?: LoadOptions): Promise<Settings>
  /** Writes both files atomically (mode 0600) and returns permission warnings it fixed. */
  save(settings: Settings): Promise<string[]>
  /** Group/other access to the directory or credentials file (POSIX), without changing anything. */
  permissionWarnings(): Promise<string[]>
}

export function createSettingsStore(
  directory: string,
  platform: NodeJS.Platform = process.platform,
): SettingsStore {
  const configPath = join(directory, CONFIG_FILE)
  const credentialsPath = join(directory, CREDENTIALS_FILE)

  async function load(options: LoadOptions = {}): Promise<Settings> {
    const replace = options.replaceInvalid === true
    const config = await readJsonFile(configPath)
    const credentials = await readJsonFile(credentialsPath)

    let parsed: Omit<Settings, 'tokens'> = emptySettings()
    try {
      if (config !== null) parsed = parseConfig(config)
    } catch (error) {
      if (!replace) throw asFileError(configPath, error)
    }
    let tokens = new StoredTokens()
    try {
      if (credentials !== null) tokens = parseCredentials(credentials)
    } catch (error) {
      if (!replace) throw asFileError(credentialsPath, error)
    }
    return { ...parsed, tokens }

    async function readJsonFile(path: string): Promise<unknown> {
      let text: string
      try {
        const info = await lstat(path)
        if (!info.isFile()) throw new Invalid('not a regular file')
        if (platform !== 'win32') {
          const uid = process.getuid?.()
          if (uid !== undefined && info.uid !== uid) throw new Invalid('owned by another user')
        }
        text = await readFile(path, 'utf8')
      } catch (error) {
        if (isNotFound(error)) return null
        if (replace) return null
        throw asFileError(path, error)
      }
      try {
        return JSON.parse(text)
      } catch {
        if (replace) return null
        // Never echo the parser's message: it can quote file contents (a token).
        throw new SettingsFileError(path, 'not JSON')
      }
    }
  }

  async function permissionWarnings(fix: boolean): Promise<string[]> {
    if (platform === 'win32') return []
    const warnings: string[] = []
    for (const [path, mode] of [
      [directory, PRIVATE_DIRECTORY_MODE],
      [credentialsPath, PRIVATE_FILE_MODE],
    ] as const) {
      let current: number
      try {
        current = (await lstat(path)).mode & 0o777
      } catch {
        continue
      }
      if ((current & 0o077) === 0) continue
      warnings.push(
        `${path} was readable by other users (mode ${current.toString(8).padStart(3, '0')})${fix ? `; changed to ${mode.toString(8)}` : ''}.`,
      )
      if (fix) await chmod(path, mode)
    }
    return warnings
  }

  async function save(settings: Settings): Promise<string[]> {
    const warnings = await permissionWarnings(true)
    await ensurePrivateDirectory(directory, platform)

    let previous: StoredTokens | null = null
    try {
      previous = (await load({ replaceInvalid: true })).tokens
    } catch {
      previous = null
    }
    const tokens = settings.tokens.serialize()
    const credentialsText = `${JSON.stringify({ version: SETTINGS_VERSION, pats: tokens }, null, 2)}\n`
    const configText = `${JSON.stringify(serializeConfig(settings), null, 2)}\n`
    const hadTokens = previous !== null && previous.organizations().length > 0
    const hasTokens = Object.keys(tokens).length > 0
    const writeCredentials = hasTokens || hadTokens

    // Adding a token: store it before config.json refers to it. Removing one: drop the
    // reference first, then the token. Each write is atomic on its own.
    const grows =
      previous === null || Object.keys(tokens).some((name) => previous?.get(name) !== tokens[name])
    if (writeCredentials && grows) {
      await writePrivateFileAtomic(directory, CREDENTIALS_FILE, credentialsText)
      await writePrivateFileAtomic(directory, CONFIG_FILE, configText)
    } else {
      await writePrivateFileAtomic(directory, CONFIG_FILE, configText)
      if (writeCredentials) {
        await writePrivateFileAtomic(directory, CREDENTIALS_FILE, credentialsText)
      }
    }
    return warnings
  }

  return {
    directory,
    configPath,
    credentialsPath,
    load,
    save,
    permissionWarnings: () => permissionWarnings(false),
  }
}

class Invalid extends Error {}

function asFileError(path: string, error: unknown): SettingsFileError {
  if (error instanceof SettingsFileError) return error
  if (error instanceof Invalid) return new SettingsFileError(path, error.message)
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : null
  return new SettingsFileError(path, code === null ? 'unreadable' : `unreadable: ${code}`)
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ownEntries(value: Record<string, unknown>): Array<[string, unknown]> {
  return Object.keys(value).map((key) => [key, value[key]])
}

function parseConfig(value: unknown): Omit<Settings, 'tokens'> {
  if (!isRecord(value)) throw new Invalid('expected an object')
  if (value.version !== SETTINGS_VERSION) throw new Invalid('unsupported version')
  if (!isRecord(value.organizations)) throw new Invalid('"organizations" must be an object')

  const organizations = new Map<string, OrganizationSettings>()
  for (const [name, raw] of ownEntries(value.organizations)) {
    if (!isValidOrganizationName(name) || name !== name.toLowerCase()) {
      throw new Invalid('an organization key is not a lower-case organization name')
    }
    organizations.set(name, parseOrganization(name, raw))
  }

  const defaultOrganization = value.defaultOrganization
  if (defaultOrganization !== null && typeof defaultOrganization !== 'string') {
    throw new Invalid('"defaultOrganization" must be a string or null')
  }
  if (defaultOrganization !== null && !organizations.has(defaultOrganization)) {
    throw new Invalid('"defaultOrganization" is not one of the organizations')
  }
  return { defaultOrganization, organizations }
}

function parseOrganization(name: string, raw: unknown): OrganizationSettings {
  if (!isRecord(raw)) throw new Invalid(`"${name}" must be an object`)
  const project = raw.project
  if (
    project !== null &&
    (typeof project !== 'string' || project.length === 0 || project.length > MAX_PROJECT_NAME)
  ) {
    throw new Invalid(`"${name}.project" must be a project name or null`)
  }
  const auth = raw.auth
  if (!isRecord(auth)) throw new Invalid(`"${name}.auth" must be an object`)
  switch (auth.method) {
    case 'azure-cli': {
      const tenant = auth.tenant ?? null
      if (tenant !== null && (typeof tenant !== 'string' || !isValidTenant(tenant))) {
        throw new Invalid(`"${name}.auth.tenant" must be a tenant GUID, a domain, or null`)
      }
      return { project, auth: { method: 'azure-cli', tenant } }
    }
    case 'pat':
      return { project, auth: { method: 'pat' } }
    default:
      throw new Invalid(`"${name}.auth.method" must be "azure-cli" or "pat"`)
  }
}

function parseCredentials(value: unknown): StoredTokens {
  if (!isRecord(value)) throw new Invalid('expected an object')
  if (value.version !== SETTINGS_VERSION) throw new Invalid('unsupported version')
  if (!isRecord(value.pats)) throw new Invalid('"pats" must be an object')
  const entries: Array<[string, string]> = []
  for (const [name, token] of ownEntries(value.pats)) {
    if (!isValidOrganizationName(name) || name !== name.toLowerCase()) {
      throw new Invalid('a key is not a lower-case organization name')
    }
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      // Never say more about the value: it is a secret.
      throw new Invalid(`the entry for "${name}" is not a token`)
    }
    entries.push([name, token])
  }
  return new StoredTokens(entries)
}

function serializeConfig(settings: Settings): unknown {
  const entries = [...settings.organizations.entries()].sort(([a], [b]) => a.localeCompare(b))
  return {
    version: SETTINGS_VERSION,
    defaultOrganization: settings.defaultOrganization,
    organizations: Object.fromEntries(
      entries.map(([name, entry]) => [name, { project: entry.project, auth: entry.auth }]),
    ),
  }
}
