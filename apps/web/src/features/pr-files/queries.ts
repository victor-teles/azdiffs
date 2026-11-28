import {
  type CommentThread,
  type Iteration,
  listIterationChanges,
  listIterations,
  listThreads,
} from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'
import { buildChangeSet, type ChangeSet } from './change-set.ts'

/** What every Files query is scoped to. */
export interface FilesScope {
  organization: string
  project: string
  repositoryId: string
  pullRequestId: number
}

/** The comparison on screen: iteration `iteration` against the base (`since` null) or update `since`. */
export interface Comparison {
  iteration: Iteration
  /** The earlier iteration on the left, or null for the merge base (all changes). */
  since: Iteration | null
}

const scopeKey = (scope: FilesScope) =>
  [scope.organization.toLowerCase(), scope.repositoryId, scope.pullRequestId] as const

export const filesKeys = {
  iterations: (scope: FilesScope) => ['pr-files', 'iterations', ...scopeKey(scope)] as const,
  changes: (scope: FilesScope, iteration: number, since: number) =>
    ['pr-files', 'changes', ...scopeKey(scope), iteration, since] as const,
  threads: (scope: FilesScope, iteration: number, since: number) =>
    ['pr-files', 'threads', ...scopeKey(scope), iteration, since] as const,
  /** Every comparison's threads of the pull request: what a write invalidates. */
  allThreads: (scope: FilesScope) => ['pr-files', 'threads', ...scopeKey(scope)] as const,
  content: (scope: FilesScope, version: string) =>
    ['pr-files', 'content', scope.organization.toLowerCase(), scope.repositoryId, version] as const,
}

function call(scope: FilesScope, signal: AbortSignal) {
  return {
    project: scope.project,
    repositoryId: scope.repositoryId,
    pullRequestId: scope.pullRequestId,
    signal,
  }
}

export function useIterations(scope: FilesScope | null) {
  return useQuery<Iteration[]>({
    queryKey: scope === null ? ['pr-files', 'iterations', 'none'] : filesKeys.iterations(scope),
    queryFn: ({ signal }) =>
      listIterations(clientFor(scope?.organization ?? null), call(scope as FilesScope, signal)),
    enabled: scope !== null,
    retry: retryAzureDevOps,
  })
}

/** The left-side commit: the merge base for all changes, else the earlier update's head. */
export function baseCommitOf(comparison: Comparison): string | null {
  return comparison.since === null
    ? comparison.iteration.commonCommit
    : comparison.since.sourceCommit
}

export function useChangeSet(scope: FilesScope | null, comparison: Comparison | null) {
  const since = comparison?.since?.id ?? 0
  const iteration = comparison?.iteration.id ?? 0
  return useQuery<ChangeSet>({
    queryKey:
      scope === null || comparison === null
        ? ['pr-files', 'changes', 'none']
        : filesKeys.changes(scope, iteration, since),
    queryFn: async ({ signal }) => {
      const resolved = comparison as Comparison
      const entries = await listIterationChanges(clientFor((scope as FilesScope).organization), {
        ...call(scope as FilesScope, signal),
        iterationId: iteration,
        compareTo: since,
      })
      return buildChangeSet({
        baseCommit: baseCommitOf(resolved),
        targetCommit: resolved.iteration.sourceCommit,
        entries,
      })
    },
    enabled: scope !== null && comparison !== null,
    // Iteration changes never change once pushed.
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryAzureDevOps,
  })
}

/** Thread refresh while the tab is visible. */
export const THREAD_REFRESH_MS = 60_000

export function useThreads(scope: FilesScope | null, comparison: Comparison | null) {
  const since = comparison?.since?.id ?? 0
  const iteration = comparison?.iteration.id ?? 0
  return useQuery<CommentThread[]>({
    queryKey:
      scope === null || comparison === null
        ? ['pr-files', 'threads', 'none']
        : filesKeys.threads(scope, iteration, since),
    queryFn: ({ signal }) =>
      listThreads(clientFor((scope as FilesScope).organization), {
        ...call(scope as FilesScope, signal),
        // Positions tracked to the comparison on screen.
        iteration,
        ...(since > 0 ? { baseIteration: since } : {}),
      }),
    enabled: scope !== null && comparison !== null,
    // Comments arrive while reviewing: coming back to the tab always asks again.
    refetchOnWindowFocus: 'always',
    refetchInterval: THREAD_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: retryAzureDevOps,
  })
}
