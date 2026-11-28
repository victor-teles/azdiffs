// The Azure Repos repository the current directory is a clone of, and its checked-out
// branch. The directory may be an untrusted clone: git runs with fixed arguments, no shell,
// a short timeout and fsmonitor off, and only with commands that read neither the index
// nor hooks. Any failure means "no repository", silently. Nothing here prints a remote
// URL, which can hold a token as user info.
import { parseRemoteUrl, type RepositoryRef } from '@azdiffs/azure-devops'
import { type AzRunner, runProcess } from '@azdiffs/azure-devops/az-cli'
import { isValidOrganizationName } from './settings.ts'

export interface RepositoryContext {
  remote: RepositoryRef
  /** The branch the pull request would come from; null on a detached HEAD. */
  branch: string | null
}

export const GIT_TIMEOUT_MS = 2000

export interface ReadRepositoryOptions {
  /** The directory to look in. */
  cwd: string
  /** Replaces the process runner in tests. */
  run?: AzRunner
}

interface Remote {
  name: string
  ref: RepositoryRef | null
}

/**
 * The remote is the current branch's upstream remote, else `origin`, else the first remote
 * in `git config` order whose URL is an Azure Repos one. The four git commands run at once,
 * so the worst case is one timeout.
 */
export async function readRepository({
  cwd,
  run = runProcess,
}: ReadRepositoryOptions): Promise<RepositoryContext | null> {
  const git = async (...args: string[]): Promise<string | null> => {
    const result = await run('git', ['-C', cwd, '-c', 'core.fsmonitor=false', ...args], {
      timeoutMs: GIT_TIMEOUT_MS,
    })
    return result.kind === 'exited' && result.code === 0 ? result.stdout.trim() : null
  }

  const [inside, config, branch, upstream] = await Promise.all([
    git('rev-parse', '--is-inside-work-tree'),
    git('config', '--get-regexp', '^remote\\..*\\.url$'),
    git('symbolic-ref', '--quiet', '--short', 'HEAD'),
    git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'),
  ])
  if (inside !== 'true' || config === null) return null

  const remotes = parseRemotes(config)
  const upstreamRemote = upstream === null ? undefined : remoteOf(upstream, remotes)
  const origin = remotes.find((remote) => remote.name === 'origin')
  const chosen = [upstreamRemote, origin, ...remotes].find(isAzureRemote)
  if (chosen === undefined) return null

  // A local branch may track one with another name: the pull request's source is the upstream.
  const tracked =
    upstream !== null && upstreamRemote === chosen ? upstream.slice(chosen.name.length + 1) : null
  const name = tracked !== null && tracked.length > 0 ? tracked : branch
  return { remote: chosen.ref, branch: name !== null && name.length > 0 ? name : null }
}

/** `remote.<name>.url <url>` lines; a remote listed twice keeps its first URL. */
function parseRemotes(config: string): Remote[] {
  const remotes: Remote[] = []
  for (const line of config.split(/\r?\n/)) {
    const space = line.indexOf(' ')
    if (space === -1) continue
    const key = line.slice(0, space)
    const name = key.slice('remote.'.length, -'.url'.length)
    if (name.length === 0 || remotes.some((remote) => remote.name === name)) continue
    const ref = parseRemoteUrl(line.slice(space + 1))
    remotes.push({
      name,
      ref: ref !== null && isValidOrganizationName(ref.organization) ? ref : null,
    })
  }
  return remotes
}

function isAzureRemote(remote: Remote | undefined): remote is Remote & { ref: RepositoryRef } {
  return remote !== undefined && remote.ref !== null
}

/** `origin/feature/x` → the `origin` remote. Remote names may hold `/`: the longest match wins. */
function remoteOf(upstream: string, remotes: readonly Remote[]): Remote | undefined {
  return remotes
    .filter((remote) => upstream.startsWith(`${remote.name}/`))
    .sort((a, b) => b.name.length - a.name.length)[0]
}
