// Commits: the commits of a pull request (paged by a continuation token), one commit, and
// the files a commit changed (the left side of its diff is its first parent).
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { CallOptions } from './identity.ts'
import { type IterationChange, type PullRequestScope, toChange } from './iterations.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'

/** Who and when, as Git records it (`GitUserDate`). */
export interface GitUserDate {
  name: string
  email: string | null
  /** ISO 8601, or null when Azure DevOps sends none. */
  date: string | null
}

export interface CommitRef {
  commitId: string
  /** The commit message (Azure DevOps may cut long ones in lists; see `commentTruncated`). */
  comment: string
  commentTruncated: boolean
  author: GitUserDate | null
  committer: GitUserDate | null
}

export interface Commit extends CommitRef {
  /** Parent commit ids; the first one is the diff's base. Empty for a root commit. */
  parents: string[]
}

const UserDateSchema = v.optional(
  v.nullable(
    v.object({
      name: v.optional(v.string(), ''),
      email: v.optional(v.nullable(v.string())),
      date: v.optional(v.nullable(v.string())),
    }),
  ),
)

const CommitRefSchema = v.object({
  commitId: v.string(),
  comment: v.optional(v.nullable(v.string())),
  commentTruncated: v.optional(v.boolean(), false),
  author: UserDateSchema,
  committer: UserDateSchema,
})

const CommitSchema = v.object({
  ...CommitRefSchema.entries,
  parents: v.optional(v.nullable(v.array(v.string()))),
})

function toUserDate(value: v.InferOutput<typeof UserDateSchema>): GitUserDate | null {
  if (value === undefined || value === null) return null
  return { name: value.name, email: value.email ?? null, date: isoDate(value.date) }
}

function toCommitRef(raw: v.InferOutput<typeof CommitRefSchema>): CommitRef {
  return {
    commitId: raw.commitId,
    comment: raw.comment ?? '',
    commentTruncated: raw.commentTruncated,
    author: toUserDate(raw.author),
    committer: toUserDate(raw.committer),
  }
}

function repositoryPath(scope: { project: string; repositoryId: string }): string[] {
  return [scope.project, '_apis', 'git', 'repositories', scope.repositoryId]
}

/** The response header that carries the next page's token (exposed to browsers by CORS). */
export const CONTINUATION_TOKEN_HEADER = 'x-ms-continuationtoken'

export const COMMITS_PAGE_SIZE = 100

export interface ListPullRequestCommitsParams extends PullRequestScope {
  /** `$top`: commits per page. */
  top?: number
  /** The token from the previous page. */
  continuationToken?: string | null
}

export interface CommitPage {
  commits: CommitRef[]
  /** Null on the last page. */
  continuationToken: string | null
}

/**
 * One page of a pull request's commits. The next page's token arrives in the
 * `X-MS-ContinuationToken` response header.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-commits/get-pull-request-commits
 */
export async function listPullRequestCommits(
  client: AzureDevOpsClient,
  { top = COMMITS_PAGE_SIZE, continuationToken, ...scope }: ListPullRequestCommitsParams,
): Promise<CommitPage> {
  const response = await client.json({
    path: [...repositoryPath(scope), 'pullRequests', scope.pullRequestId, 'commits'],
    query: { $top: top, continuationToken: continuationToken ?? undefined },
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const items = parseResponse(listOf(v.unknown()), response.data, 'commit list')
  const commits: CommitRef[] = []
  for (const item of items) {
    const parsed = v.safeParse(CommitRefSchema, item)
    if (parsed.success) commits.push(toCommitRef(parsed.output))
  }
  if (items.length > 0 && commits.length === 0) {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned an unexpected commit list')
  }
  const token = response.headers.get(CONTINUATION_TOKEN_HEADER)?.trim() ?? ''
  return { commits, continuationToken: token.length > 0 ? token : null }
}

export interface CommitScope extends CallOptions {
  project: string
  repositoryId: string
  commitId: string
}

/**
 * One commit with its parents.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/commits/get
 */
export async function getCommit(
  client: AzureDevOpsClient,
  { commitId, ...scope }: CommitScope,
): Promise<Commit> {
  const response = await client.json({
    path: [...repositoryPath(scope), 'commits', commitId],
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const raw = parseResponse(CommitSchema, response.data, 'commit')
  return { ...toCommitRef(raw), parents: raw.parents ?? [] }
}

const CommitChangesSchema = v.object({
  changes: v.optional(v.nullable(v.array(v.unknown()))),
})

export const COMMIT_CHANGES_PAGE_SIZE = 1000
/** A safety stop: 100 pages. */
const COMMIT_CHANGES_MAX_PAGES = 100

export interface ListCommitChangesParams extends CommitScope {
  /** Page size (`top`). */
  top?: number
}

/** Submodules (`gitObjectType: commit`) have no file contents to diff. */
function isSubmodule(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null || !('item' in entry)) return false
  const item = entry.item
  if (typeof item !== 'object' || item === null || !('gitObjectType' in item)) return false
  return item.gitObjectType === 'commit' || item.gitObjectType === 1
}

/**
 * The files a commit changed against its first parent, every page (`top`/`skip` until a
 * short page). Folders and submodules are left out. Entries use the iteration change shape
 * with `changeTrackingId` 0 (commits have no tracking ids).
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/commits/get-changes
 */
export async function listCommitChanges(
  client: AzureDevOpsClient,
  { top = COMMIT_CHANGES_PAGE_SIZE, ...scope }: ListCommitChangesParams,
): Promise<IterationChange[]> {
  const changes: IterationChange[] = []
  for (let page = 0; page < COMMIT_CHANGES_MAX_PAGES; page++) {
    const response = await client.json({
      path: [...repositoryPath(scope), 'commits', scope.commitId, 'changes'],
      query: { top, skip: page === 0 ? undefined : page * top },
      ...(scope.signal === undefined ? {} : { signal: scope.signal }),
    })
    const body = parseResponse(CommitChangesSchema, response.data, 'commit change list')
    const entries = body.changes ?? []
    for (const entry of entries) {
      if (isSubmodule(entry)) continue
      const change = toChange(entry)
      if (change !== null) changes.push(change)
    }
    if (entries.length < top) return changes
  }
  throw new AzureDevOpsError('unexpected', 'Azure DevOps kept paging the commit change list')
}
