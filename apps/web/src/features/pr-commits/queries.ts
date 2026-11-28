import {
  type Commit,
  type CommitPage,
  getCommit,
  listCommitChanges,
  listPullRequestCommits,
} from '@azdiffs/azure-devops'
import { type InfiniteData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'
import { buildChangeSet, type ChangeSet } from '../pr-files/change-set.ts'
import type { FilesScope } from '../pr-files/queries.ts'

const scopeKey = (scope: FilesScope) =>
  [scope.organization.toLowerCase(), scope.repositoryId, scope.pullRequestId] as const

export const commitsKeys = {
  list: (scope: FilesScope) => ['pr-commits', 'list', ...scopeKey(scope)] as const,
  diff: (scope: FilesScope, commitId: string) =>
    ['pr-commits', 'diff', scope.organization.toLowerCase(), scope.repositoryId, commitId] as const,
}

/** Commits per page of the Commits tab. */
export const COMMITS_PER_PAGE = 50

/** The pull request's commits, a page at a time (the next page while a token exists). */
export function useCommits(scope: FilesScope | null) {
  return useInfiniteQuery<
    CommitPage,
    Error,
    InfiniteData<CommitPage, string | null>,
    readonly unknown[],
    string | null
  >({
    queryKey: scope === null ? ['pr-commits', 'list', 'none'] : commitsKeys.list(scope),
    queryFn: ({ signal, pageParam }) => {
      const resolved = scope as FilesScope
      return listPullRequestCommits(clientFor(resolved.organization), {
        project: resolved.project,
        repositoryId: resolved.repositoryId,
        pullRequestId: resolved.pullRequestId,
        top: COMMITS_PER_PAGE,
        continuationToken: pageParam,
        signal,
      })
    },
    initialPageParam: null,
    getNextPageParam: (last) => last.continuationToken ?? undefined,
    enabled: scope !== null,
    retry: retryAzureDevOps,
  })
}

export interface CommitDiff {
  commit: Commit
  changeSet: ChangeSet
}

/**
 * One commit against its first parent, as a ChangeSet for the diff pipeline. A root
 * commit has no parent: every file is added.
 */
export function useCommitDiff(scope: FilesScope, commitId: string) {
  return useQuery<CommitDiff>({
    queryKey: commitsKeys.diff(scope, commitId),
    queryFn: async ({ signal }) => {
      const client = clientFor(scope.organization)
      const repository = { project: scope.project, repositoryId: scope.repositoryId, signal }
      const [commit, entries] = await Promise.all([
        getCommit(client, { ...repository, commitId }),
        listCommitChanges(client, { ...repository, commitId }),
      ])
      const parent = commit.parents[0] ?? null
      return {
        commit,
        changeSet: buildChangeSet({
          baseCommit: parent,
          targetCommit: commit.commitId,
          entries:
            parent === null
              ? entries.map((entry) =>
                  /delete/i.test(entry.changeType) ? entry : { ...entry, changeType: 'add' },
                )
              : entries,
        }),
      }
    },
    // A commit never changes.
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryAzureDevOps,
  })
}

/** The first line of a commit message. */
export function commitSubject(comment: string): string {
  return (
    comment
      .split('\n')
      .find((line) => line.trim().length > 0)
      ?.trim() ?? ''
  )
}

export function shortHash(commitId: string): string {
  return commitId.slice(0, 7)
}
