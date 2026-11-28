export interface PullRequestRef {
  organization: string
  project: string
  repository: string
  pullRequestId: number
}

const MODERN_HOST = 'dev.azure.com'
const LEGACY_HOST_SUFFIX = '.visualstudio.com'
const DEFAULT_COLLECTION = 'defaultcollection'

/** Returns null when the input is not an Azure DevOps pull request URL or app path. */
export function parsePullRequestUrl(input: string): PullRequestRef | null {
  const trimmed = input.trim()
  if (trimmed.length === 0) return null

  if (trimmed.startsWith('/')) {
    const segments = splitPath(trimmed)
    if (segments === null) return null
    const [organization, ...rest] = segments
    if (organization === undefined) return null
    return parseRepositoryPath(organization, rest)
  }

  const url = parseAbsoluteUrl(trimmed)
  if (url === null) return null
  const segments = splitPath(url.pathname)
  if (segments === null) return null

  const host = url.hostname.toLowerCase()
  if (host === MODERN_HOST) {
    const [organization, ...rest] = segments
    if (organization === undefined) return null
    return parseRepositoryPath(organization, rest)
  }

  if (host.endsWith(LEGACY_HOST_SUFFIX)) {
    const organization = host.slice(0, -LEGACY_HOST_SUFFIX.length)
    if (organization.length === 0 || organization.includes('.')) return null
    const rest = segments[0]?.toLowerCase() === DEFAULT_COLLECTION ? segments.slice(1) : segments
    return parseRepositoryPath(organization, rest)
  }

  return null
}

/** The app path that mirrors Azure DevOps, with every part re-encoded. */
export function toAppPath(ref: PullRequestRef): string {
  const parts = [ref.organization, ref.project, '_git', ref.repository, 'pullrequest']
  return `/${parts.map(encodeURIComponent).join('/')}/${ref.pullRequestId}`
}

/**
 * The query parameter azdiffs adds to the Azure DevOps links it shows ("Open in Azure
 * DevOps"). The browser extension leaves a link that carries it in Azure DevOps instead of
 * sending it back to azdiffs.
 */
export const STAY_IN_AZURE_DEVOPS_PARAM = 'azdiffs'
export const STAY_IN_AZURE_DEVOPS_VALUE = 'stay'

/** The URL with the stay marker added; other query parameters and the fragment are kept. */
export function stayInAzureDevOps(url: string): string {
  const parsed = new URL(url)
  parsed.searchParams.set(STAY_IN_AZURE_DEVOPS_PARAM, STAY_IN_AZURE_DEVOPS_VALUE)
  return parsed.toString()
}

/** Whether the URL carries the stay marker. */
export function staysInAzureDevOps(url: URL): boolean {
  return url.searchParams.get(STAY_IN_AZURE_DEVOPS_PARAM) === STAY_IN_AZURE_DEVOPS_VALUE
}

function parseAbsoluteUrl(input: string): URL | null {
  try {
    const url = new URL(input)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/**
 * Splits a URL path into decoded segments, ignoring a query, a fragment, and a
 * trailing slash. Returns null for empty or undecodable segments.
 */
function splitPath(path: string): string[] | null {
  const withoutSuffix = path.replace(/[?#].*$/s, '').replace(/\/+$/, '')
  const raw = withoutSuffix.split('/').slice(1)
  const decoded: string[] = []
  for (const segment of raw) {
    const value = decodeSegment(segment)
    if (value === null || value.length === 0) return null
    decoded.push(value)
  }
  return decoded
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/**
 * Matches `{project}/_git/{repo}/pullrequest/{id}` or `_git/{repo}/pullrequest/{id}`
 * (Azure DevOps omits the project when it has the same name as the repository).
 */
function parseRepositoryPath(organization: string, rest: string[]): PullRequestRef | null {
  const gitIndex = rest[0] === '_git' ? 0 : rest[1] === '_git' ? 1 : -1
  if (gitIndex === -1 || rest.length !== gitIndex + 4) return null

  const repository = rest[gitIndex + 1]
  const keyword = rest[gitIndex + 2]
  const id = rest[gitIndex + 3]
  if (repository === undefined || keyword?.toLowerCase() !== 'pullrequest' || id === undefined) {
    return null
  }

  const pullRequestId = parsePositiveInteger(id)
  if (pullRequestId === null) return null

  const project = gitIndex === 1 ? rest[0] : repository
  if (project === undefined) return null

  return { organization, project, repository, pullRequestId }
}

/** An Azure Repos Git repository, as a clone's remote names it. */
export interface RepositoryRef {
  /** Lower-cased, as saved organizations are. */
  organization: string
  project: string
  repository: string
}

const SSH_HOSTS = new Set(['ssh.dev.azure.com', 'vs-ssh.visualstudio.com'])
/** `git@host:path` (scp-like syntax): optional user, a host with a dot, a colon, the path. */
const SCP_LIKE = /^(?:[^@/\s]+@)?([^@/:\s]+\.[^@/:\s]+):(?!\/)(.+)$/
/** Path segments Azure DevOps puts between `_git` and the repository for some clone modes. */
const CLONE_MODES = new Set(['_optimized', '_full'])

/**
 * Reads a git remote URL: `https://[user@]dev.azure.com/{org}/[{project}/]_git/{repo}`, the
 * `{org}.visualstudio.com/[DefaultCollection/]` form, and the SSH forms
 * `git@ssh.dev.azure.com:v3/{org}/{project}/{repo}` (also `ssh://` and `vs-ssh.visualstudio.com`).
 * A trailing `.git` or `/` is ignored. Returns null for anything else. User info (which can
 * hold a token) is never part of the result.
 */
export function parseRemoteUrl(input: string): RepositoryRef | null {
  const trimmed = input.trim()
  if (trimmed.length === 0) return null

  const scp = SCP_LIKE.exec(trimmed)
  if (scp !== null) {
    const [, host = '', path = ''] = scp
    return parseSshPath(host, `/${path}`)
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (url.protocol === 'ssh:') return parseSshPath(host, url.pathname)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  const segments = splitPath(withoutGitSuffix(url.pathname))
  if (segments === null) return null
  if (host === MODERN_HOST) {
    const [organization, ...rest] = segments
    if (organization === undefined) return null
    return parseGitPath(organization, rest)
  }
  if (host.endsWith(LEGACY_HOST_SUFFIX)) {
    const organization = host.slice(0, -LEGACY_HOST_SUFFIX.length)
    if (organization.length === 0 || organization.includes('.')) return null
    const rest = segments[0]?.toLowerCase() === DEFAULT_COLLECTION ? segments.slice(1) : segments
    return parseGitPath(organization, rest)
  }
  return null
}

/** `v3/{org}/{project}/{repo}` on one of the Azure DevOps SSH hosts. */
function parseSshPath(host: string, path: string): RepositoryRef | null {
  if (!SSH_HOSTS.has(host.toLowerCase())) return null
  const segments = splitPath(withoutGitSuffix(path))
  if (segments === null || segments.length !== 4 || segments[0]?.toLowerCase() !== 'v3') {
    return null
  }
  const [, organization = '', project = '', repository = ''] = segments
  return { organization: organization.toLowerCase(), project, repository }
}

/** `{project}/_git/{repo}` or `_git/{repo}` (project = repository), optionally `_git/_full/{repo}`. */
function parseGitPath(organization: string, rest: string[]): RepositoryRef | null {
  const gitIndex = rest[0] === '_git' ? 0 : rest[1] === '_git' ? 1 : -1
  if (gitIndex === -1) return null
  const after = rest.slice(gitIndex + 1)
  const names = after.length === 2 && CLONE_MODES.has(after[0] ?? '') ? after.slice(1) : after
  const [repository] = names
  if (names.length !== 1 || repository === undefined) return null
  const project = gitIndex === 1 ? rest[0] : repository
  if (project === undefined) return null
  return { organization: organization.toLowerCase(), project, repository }
}

function withoutGitSuffix(path: string): string {
  return path.replace(/\/+$/, '').replace(/\.git$/i, '')
}

function parsePositiveInteger(value: string): number | null {
  if (!/^[0-9]+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}
