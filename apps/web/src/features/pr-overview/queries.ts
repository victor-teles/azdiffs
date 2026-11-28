// The Overview's reads: every thread of the pull request, its checks (policy evaluations
// and statuses), and its linked work items. Each is its own query so one failing request
// leaves the others on screen.
import {
  type CommentThread,
  getWorkItems,
  isAzureDevOpsError,
  listPolicyEvaluations,
  listPullRequestStatuses,
  listPullRequestWorkItems,
  listThreads,
  type PolicyEvaluation,
  type PullRequestStatusEntry,
  type WorkItemSummary,
} from '@azdiffs/azure-devops'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { type Locale, useLocale } from '../../i18n/index.ts'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'
import { type FilesScope, filesKeys, THREAD_REFRESH_MS } from '../pr-files/queries.ts'
import {
  type Check,
  checksFromEvaluations,
  checksFromStatuses,
  hasActiveChecks,
  sortChecks,
} from './checks.ts'

export interface OverviewScope extends FilesScope {
  /** The project's GUID: policy evaluations name the pull request by it. */
  projectId: string
}

const scopeKey = (scope: FilesScope) =>
  [scope.organization.toLowerCase(), scope.repositoryId, scope.pullRequestId] as const

export const overviewKeys = {
  /**
   * Every thread, positions untracked. Under `filesKeys.allThreads`, so the review
   * controller's invalidation after a write refreshes it too.
   */
  threads: (scope: FilesScope) => [...filesKeys.allThreads(scope), 'overview'] as const,
  evaluations: (scope: FilesScope) => ['pr-overview', 'evaluations', ...scopeKey(scope)] as const,
  statuses: (scope: FilesScope) => ['pr-overview', 'statuses', ...scopeKey(scope)] as const,
  workItems: (scope: FilesScope) => ['pr-overview', 'work-items', ...scopeKey(scope)] as const,
}

/** Checks refresh while visible; faster while any is running or waiting. */
export const CHECKS_REFRESH_MS = 60_000
export const ACTIVE_CHECKS_REFRESH_MS = 15_000

const call = (scope: FilesScope, signal: AbortSignal) => ({
  project: scope.project,
  repositoryId: scope.repositoryId,
  pullRequestId: scope.pullRequestId,
  signal,
})

export function useOverviewThreads(scope: FilesScope) {
  return useQuery<CommentThread[]>({
    queryKey: overviewKeys.threads(scope),
    queryFn: ({ signal }) => listThreads(clientFor(scope.organization), call(scope, signal)),
    refetchOnWindowFocus: 'always',
    refetchInterval: THREAD_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: retryAzureDevOps,
  })
}

export interface ChecksResult {
  /** Sorted; whatever loaded (policies, statuses, or both). */
  checks: Check[]
  /** Both requests still loading for the first time. */
  pending: boolean
  evaluationsError: unknown
  statusesError: unknown
  retry(): void
  /** The raw policy evaluations (merge strategy settings live there); undefined until loaded. */
  evaluations: PolicyEvaluation[] | undefined
}

function toChecks(
  evaluations: readonly PolicyEvaluation[] | undefined,
  statuses: readonly PullRequestStatusEntry[] | undefined,
  links: { organization: string; project: string },
  locale?: Locale,
): Check[] {
  return sortChecks([
    ...checksFromEvaluations(evaluations ?? [], links, locale),
    ...checksFromStatuses(statuses ?? [], locale),
  ])
}

export function useChecks(scope: OverviewScope): ChecksResult {
  const queryClient = useQueryClient()
  // The interval follows the latest answers in the cache: faster while a check is
  // running or waiting. Each new answer re-renders, so the interval is decided again.
  const active = hasActiveChecks(
    toChecks(
      queryClient.getQueryData<PolicyEvaluation[]>(overviewKeys.evaluations(scope)),
      queryClient.getQueryData<PullRequestStatusEntry[]>(overviewKeys.statuses(scope)),
      scope,
    ),
  )
  const refresh = {
    refetchOnWindowFocus: 'always' as const,
    refetchInterval: active ? ACTIVE_CHECKS_REFRESH_MS : CHECKS_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: retryAzureDevOps,
  }
  const evaluations = useQuery<PolicyEvaluation[]>({
    queryKey: overviewKeys.evaluations(scope),
    queryFn: ({ signal }) =>
      listPolicyEvaluations(clientFor(scope.organization), {
        project: scope.project,
        projectId: scope.projectId,
        pullRequestId: scope.pullRequestId,
        signal,
      }),
    ...refresh,
  })
  const statuses = useQuery<PullRequestStatusEntry[]>({
    queryKey: overviewKeys.statuses(scope),
    queryFn: ({ signal }) =>
      listPullRequestStatuses(clientFor(scope.organization), call(scope, signal)),
    ...refresh,
  })
  const { organization, project } = scope
  // Check names and details carry words: a new language builds them again.
  const locale = useLocale()
  const checks = useMemo(
    () => toChecks(evaluations.data, statuses.data, { organization, project }, locale),
    [evaluations.data, statuses.data, organization, project, locale],
  )
  return {
    checks,
    pending: evaluations.isPending && statuses.isPending,
    evaluationsError: evaluations.error,
    statusesError: statuses.error,
    evaluations: evaluations.data,
    retry: () => {
      if (evaluations.isError) void evaluations.refetch()
      if (statuses.isError) void statuses.refetch()
    },
  }
}

export interface LinkedWorkItems {
  ids: number[]
  /** Title, type and state per id; null when they could not be read. */
  details: ReadonlyMap<number, WorkItemSummary> | null
  /** Why `details` is null: probably no Work Items: Read access, or another failure. */
  detailsProblem: 'access' | 'failed' | null
}

/**
 * Answers that mean "this sign-in may not read work items": 403, 401 (a PAT without the
 * Work Items scope), or a network failure (that 401 carries no CORS headers, so the
 * browser reports it as one).
 */
function isWorkItemAccessProblem(error: unknown): boolean {
  return (
    isAzureDevOpsError(error, 'forbidden') ||
    isAzureDevOpsError(error, 'unauthorized') ||
    isAzureDevOpsError(error, 'network')
  )
}

export function useWorkItems(scope: FilesScope) {
  return useQuery<LinkedWorkItems>({
    queryKey: overviewKeys.workItems(scope),
    queryFn: async ({ signal }) => {
      const client = clientFor(scope.organization)
      const ids = (await listPullRequestWorkItems(client, call(scope, signal))).map(
        (item) => item.id,
      )
      if (ids.length === 0) return { ids, details: new Map(), detailsProblem: null }
      try {
        const items = await getWorkItems(
          clientFor(scope.organization, { keepSessionOnUnauthorized: true }),
          { ids, signal },
        )
        return {
          ids,
          details: new Map(items.map((item) => [item.id, item])),
          detailsProblem: null,
        }
      } catch (error) {
        if (signal.aborted) throw error
        // Titles are a bonus: the linked ids still show, with a quiet note.
        return {
          ids,
          details: null,
          detailsProblem: isWorkItemAccessProblem(error) ? 'access' : 'failed',
        }
      }
    },
    staleTime: 5 * 60_000,
    retry: retryAzureDevOps,
  })
}
