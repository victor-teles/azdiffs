// Where to look and what is waiting there: targets from settings and flags (or the current
// clone's repository), then for each organization (at most four at a time) the user's id,
// their reviews, and the queue. One organization failing never hides the others.
import {
  type AzureDevOpsClient,
  compareReviewQueueEntries,
  getAuthenticatedUser,
  isAzureDevOpsError,
  listAllActivePullRequests,
  listPullRequestsForReviewer,
  mapWithConcurrency,
  type PullRequest,
  type ReviewQueueEntry,
  reviewGroup,
  toReviewQueue,
} from '@azdiffs/azure-devops'
import { isAzCliError } from '@azdiffs/azure-devops/az-cli'
import { isCredentialError } from './credentials.ts'
import type { RepositoryContext } from './git-repository.ts'
import type { QueueItem, QueueSection } from './picker/format.ts'
import { sanitizeTerminalText } from './prompts/sanitize.ts'
import { findOrganization, type Settings } from './settings.ts'

export interface ReviewTarget {
  /** The saved (lower-cased) organization name. */
  organization: string
  /** A project name, or null for every project. */
  project: string | null
  /** One repository of `project` (the current clone's), or null for every repository. */
  repository: string | null
  /**
   * With a repository: the checked-out branch, whose active pull requests are listed first.
   * A repository target lists all its active pull requests, not only the review queue.
   */
  branch: string | null
}

export type TargetResolution =
  | { kind: 'targets'; targets: ReviewTarget[] }
  | { kind: 'error'; message: string }

export interface TargetFlags {
  /** `--org` values (lower-cased), in order; empty: the default organization. */
  organizations: readonly string[]
  /** `--project`, null for `--all-projects`, undefined for the saved default. */
  project: string | null | undefined
}

/** The organizations and projects to look in. Every `--org` must be saved. */
export function resolveTargets(settings: Settings, flags: TargetFlags): TargetResolution {
  const requested = [...new Set(flags.organizations.map((name) => name.toLowerCase()))]
  if (requested.length === 0) {
    const fallback =
      settings.defaultOrganization ?? [...settings.organizations.keys()].sort()[0] ?? null
    if (fallback === null) return { kind: 'error', message: 'Run: npx azdiffs setup' }
    requested.push(fallback)
  }

  const targets: ReviewTarget[] = []
  for (const organization of requested) {
    const entry = findOrganization(settings, organization)
    if (entry === null) {
      return {
        kind: 'error',
        message: `${organization} is not set up. Run: npx azdiffs setup --org ${organization}`,
      }
    }
    targets.push({
      organization,
      project: flags.project === undefined ? entry.project : flags.project,
      repository: null,
      branch: null,
    })
  }
  return { kind: 'targets', targets }
}

/** The clone's repository as a target, or null when its organization is not saved. */
export function repositoryTarget(
  settings: Settings,
  { remote, branch }: RepositoryContext,
): ReviewTarget | null {
  if (findOrganization(settings, remote.organization) === null) return null
  return {
    organization: remote.organization,
    project: remote.project,
    repository: remote.repository,
    branch,
  }
}

export interface QueueFailure {
  organization: string
  /** Short, terminal-safe. */
  reason: string
}

export interface LoadedReviewQueue {
  /**
   * The review queue of every organization, merged in queue order. For a repository target:
   * the current branch's pull requests first (newest first), then the queue, then the
   * repository's other active pull requests (newest first); each pull request once, and
   * each item marked with its `section`.
   */
  items: QueueItem[]
  failures: QueueFailure[]
  /** Partial results worth mentioning (projects not searched or not readable). */
  notes: string[]
}

export interface LoadReviewQueueOptions {
  targets: readonly ReviewTarget[]
  /** A client for the organization that signs in with its saved method. */
  getClient(organization: string): AzureDevOpsClient
  /** Organizations loaded at once. Default 4. */
  concurrency?: number
}

export const ORGANIZATION_CONCURRENCY = 4

export async function loadReviewQueue(options: LoadReviewQueueOptions): Promise<LoadedReviewQueue> {
  const settled = await mapWithConcurrency(
    options.targets,
    options.concurrency ?? ORGANIZATION_CONCURRENCY,
    async (target) => {
      const client = options.getClient(target.organization)
      const user = await getAuthenticatedUser(client)
      // In a repository, every active pull request (one list); elsewhere, the user's reviews.
      const listed =
        target.repository === null
          ? await listPullRequestsForReviewer(client, user.id, { project: target.project })
          : await listAllActivePullRequests(client, {
              project: target.project,
              repository: target.repository,
            })
      return { listed, userId: user.id }
    },
  )

  const branchItems: QueueItem[] = []
  const queueItems: QueueItem[] = []
  const otherItems: QueueItem[] = []
  const failures: QueueFailure[] = []
  const notes: string[] = []
  settled.forEach((outcome, index) => {
    const target = options.targets[index] as ReviewTarget
    const { organization } = target
    if (outcome.status === 'rejected') {
      failures.push({ organization, reason: failureReason(outcome.reason, target) })
      return
    }
    const { listed, userId } = outcome.value
    const inRepository = target.repository !== null
    const sectioned = (item: QueueItem, section: QueueSection): QueueItem =>
      inRepository ? { ...item, section } : item
    const queue = toReviewQueue(listed.pullRequests, userId)
    queueItems.push(...queue.map((entry) => sectioned({ organization, entry }, 'review')))
    if (inRepository) {
      const sourceRef = target.branch === null ? null : `refs/heads/${target.branch}`
      const queued = new Set(queue.map((entry) => entry.pullRequest))
      for (const pullRequest of listed.pullRequests) {
        const fromBranch = pullRequest.sourceRefName === sourceRef
        if (!fromBranch && queued.has(pullRequest)) continue
        const item: QueueItem = {
          organization,
          entry: ownEntry(pullRequest, userId),
          authoredByMe: sameId(pullRequest.author.id, userId),
          ...(fromBranch ? { currentBranch: true } : {}),
        }
        if (fromBranch) branchItems.push(sectioned(item, 'branch'))
        else otherItems.push(sectioned(item, 'other'))
      }
    }
    if (listed.capped) {
      notes.push(
        `${organization}: searched the first ${listed.projectsSearched} of ${listed.projectsTotal} projects. Choose one with --project <name>.`,
      )
    }
    if (listed.failedProjects.length > 0) {
      const names = listed.failedProjects.map(sanitizeTerminalText).join(', ')
      notes.push(`${organization}: could not load these projects: ${names}`)
    }
  })
  branchItems.sort((a, b) => newestFirst(a.entry.pullRequest, b.entry.pullRequest))
  // Stable: equal entries keep the organizations' order.
  queueItems.sort((a, b) => compareReviewQueueEntries(a.entry, b.entry))
  otherItems.sort((a, b) => newestFirst(a.entry.pullRequest, b.entry.pullRequest))
  const seen = new Set<string>()
  const items = [...branchItems, ...queueItems, ...otherItems].filter((item) => {
    const key = itemKey(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { items, failures, notes }
}

/** A pull request outside the queue as an entry: the user's vote if they review it, else none. */
function ownEntry(pullRequest: PullRequest, userId: string): ReviewQueueEntry {
  const reviewer = pullRequest.reviewers.find((candidate) => sameId(candidate.id, userId))
  const vote = reviewer?.vote ?? 0
  return { pullRequest, vote, group: reviewGroup(vote), isRequired: reviewer?.isRequired ?? false }
}

function sameId(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

function newestFirst(a: PullRequest, b: PullRequest): number {
  return (
    (Date.parse(b.creationDate) || 0) - (Date.parse(a.creationDate) || 0) ||
    b.pullRequestId - a.pullRequestId
  )
}

function itemKey(item: QueueItem): string {
  const { pullRequest } = item.entry
  return `${item.organization}/${pullRequest.repository.id}/${pullRequest.pullRequestId}`
}

/** Why an organization could not be loaded, in a few words. Never carries token material. */
export function failureReason(error: unknown, target: ReviewTarget): string {
  const setup = `run npx azdiffs setup --org ${target.organization}`
  if (isAzCliError(error)) {
    switch (error.kind) {
      case 'not-installed':
        return 'Azure CLI not found; install it, then run az login'
      case 'not-logged-in':
        return 'not signed in; run az login'
      case 'timeout':
        return 'the Azure CLI did not answer'
      case 'failed':
        return 'the Azure CLI could not get a token'
    }
  }
  if (isCredentialError(error)) {
    return error.kind === 'pat-missing' ? `no token stored; ${setup}` : 'no sign-in available'
  }
  if (isAzureDevOpsError(error)) {
    switch (error.kind) {
      case 'unauthorized':
        return `sign-in not accepted; ${setup}`
      case 'forbidden':
        return 'access denied'
      case 'not-found':
        if (target.project === null) return 'not found'
        return target.repository === null
          ? `project ${sanitizeTerminalText(target.project)} not found`
          : `repository ${sanitizeTerminalText(`${target.project}/${target.repository}`)} not found`
      case 'rate-limited':
        return 'Azure DevOps is throttling requests; try again shortly'
      case 'network':
        return 'could not reach Azure DevOps'
      case 'unexpected':
        return sanitizeTerminalText(error.message).slice(0, 120)
    }
  }
  return 'unexpected error'
}
