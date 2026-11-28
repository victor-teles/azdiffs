import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { CallOptions } from './identity.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'
import type { IdentityRef } from './pull-requests.ts'

/** Where a pull request lives: the repository id comes from `getPullRequest(...).repository.id`. */
export interface PullRequestScope extends CallOptions {
  project: string
  repositoryId: string
  pullRequestId: number
}

export const ITERATION_REASONS = [
  'push',
  'forcePush',
  'create',
  'rebase',
  'retarget',
  'resolveConflicts',
  'unknown',
] as const
export type IterationReason = (typeof ITERATION_REASONS)[number]

/** One push to the source branch (an "update" in the Azure DevOps web UI). */
export interface Iteration {
  /** 1-based. */
  id: number
  /** ISO 8601, or null when Azure DevOps sends none. */
  createdDate: string | null
  author: IdentityRef | null
  description: string
  reason: IterationReason
  sourceCommit: string | null
  targetCommit: string | null
  /** The merge base of source and target at this iteration. */
  commonCommit: string | null
}

const CommitRefSchema = v.optional(v.nullable(v.object({ commitId: v.string() })))

const IterationSchema = v.object({
  id: v.number(),
  createdDate: v.optional(v.nullable(v.string())),
  author: v.optional(
    v.nullable(
      v.object({ id: v.string(), displayName: v.string(), uniqueName: v.optional(v.string()) }),
    ),
  ),
  description: v.optional(v.nullable(v.string())),
  reason: v.optional(v.fallback(v.picklist(ITERATION_REASONS), 'unknown'), 'unknown'),
  sourceRefCommit: CommitRefSchema,
  targetRefCommit: CommitRefSchema,
  commonRefCommit: CommitRefSchema,
})

function repositoryPath(scope: PullRequestScope): (string | number)[] {
  return [
    scope.project,
    '_apis',
    'git',
    'repositories',
    scope.repositoryId,
    'pullRequests',
    scope.pullRequestId,
  ]
}

/**
 * Every iteration of a pull request, oldest first.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-iterations/list
 */
export async function listIterations(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<Iteration[]> {
  const response = await client.json({
    path: [...repositoryPath(scope), 'iterations'],
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const raw = parseResponse(listOf(IterationSchema), response.data, 'iteration list')
  return raw
    .map((iteration) => ({
      id: iteration.id,
      createdDate: isoDate(iteration.createdDate),
      author:
        iteration.author === undefined || iteration.author === null
          ? null
          : {
              id: iteration.author.id,
              displayName: iteration.author.displayName,
              ...(iteration.author.uniqueName === undefined
                ? {}
                : { uniqueName: iteration.author.uniqueName }),
            },
      description: iteration.description ?? '',
      reason: iteration.reason,
      sourceCommit: iteration.sourceRefCommit?.commitId ?? null,
      targetCommit: iteration.targetRefCommit?.commitId ?? null,
      commonCommit: iteration.commonRefCommit?.commitId ?? null,
    }))
    .sort((a, b) => a.id - b.id)
}

/** A changed file of an iteration, as Azure DevOps reports it (folders are left out). */
export interface IterationChange {
  changeTrackingId: number
  changeId: number
  /** The raw comma-separated flag set, for example `"edit, rename"`. */
  changeType: string
  /** The path in the new version (leading `/`). */
  path: string
  /** The path before a rename. */
  originalPath: string | null
  /** Blob id of the new version (for a delete, Azure DevOps may send the old blob here). */
  objectId: string | null
  /** Blob id of the old version; often absent (see the live check). */
  originalObjectId: string | null
}

const ChangeEntrySchema = v.object({
  changeTrackingId: v.optional(v.number(), 0),
  changeId: v.optional(v.number(), 0),
  changeType: v.optional(v.union([v.string(), v.number()]), 'none'),
  originalPath: v.optional(v.nullable(v.string())),
  sourceServerItem: v.optional(v.nullable(v.string())),
  item: v.optional(
    v.nullable(
      v.object({
        path: v.optional(v.string()),
        objectId: v.optional(v.nullable(v.string())),
        originalObjectId: v.optional(v.nullable(v.string())),
        isFolder: v.optional(v.boolean()),
        gitObjectType: v.optional(v.union([v.string(), v.number()])),
      }),
    ),
  ),
})

const ChangesPageSchema = v.object({
  changeEntries: v.optional(v.array(v.unknown()), []),
  nextSkip: v.optional(v.nullable(v.number())),
  nextTop: v.optional(v.nullable(v.number())),
})

/** The service's maximum page size. */
export const CHANGES_PAGE_SIZE = 2000
/** A safety stop: 100 pages of 2,000 files. */
const CHANGES_MAX_PAGES = 100

export interface ListIterationChangesParams extends PullRequestScope {
  iterationId: number
  /** `$compareTo`: 0 (default) compares with the merge base; k compares with iteration k. */
  compareTo?: number
  /** Page size; defaults to the maximum. */
  top?: number
}

/**
 * The changed files of an iteration, every page (`nextSkip` until 0 or absent).
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-iteration-changes/get
 */
export async function listIterationChanges(
  client: AzureDevOpsClient,
  { iterationId, compareTo = 0, top = CHANGES_PAGE_SIZE, ...scope }: ListIterationChangesParams,
): Promise<IterationChange[]> {
  const changes: IterationChange[] = []
  let skip = 0
  for (let page = 0; page < CHANGES_MAX_PAGES; page++) {
    const response = await client.json({
      path: [...repositoryPath(scope), 'iterations', iterationId, 'changes'],
      query: { $top: top, $skip: skip === 0 ? undefined : skip, $compareTo: compareTo },
      ...(scope.signal === undefined ? {} : { signal: scope.signal }),
    })
    const body = parseResponse(ChangesPageSchema, response.data, 'iteration change list')
    for (const entry of body.changeEntries) {
      const change = toChange(entry)
      if (change !== null) changes.push(change)
    }
    const nextSkip = body.nextSkip ?? 0
    if (nextSkip <= 0 || nextSkip <= skip) return changes
    skip = nextSkip
  }
  throw new AzureDevOpsError('unexpected', 'Azure DevOps kept paging the iteration change list')
}

/**
 * One change entry (iteration changes and commit changes share the `GitChange` shape);
 * null for folders and entries without a path. Not exported from the package index.
 */
export function toChange(entry: unknown): IterationChange | null {
  const parsed = v.safeParse(ChangeEntrySchema, entry)
  if (!parsed.success) return null
  const raw = parsed.output
  const item = raw.item
  if (item === undefined || item === null || item.path === undefined) return null
  if (item.isFolder === true || item.gitObjectType === 'tree' || item.gitObjectType === 2) {
    return null
  }
  const originalPath = raw.originalPath ?? raw.sourceServerItem ?? null
  return {
    changeTrackingId: raw.changeTrackingId,
    changeId: raw.changeId,
    changeType: changeTypeText(raw.changeType),
    path: item.path,
    originalPath: originalPath === item.path ? null : originalPath,
    objectId: item.objectId ?? null,
    originalObjectId: item.originalObjectId ?? null,
  }
}

/** `VersionControlChangeType` flags, for answers that send the enum as a number. */
const CHANGE_TYPE_FLAGS: readonly (readonly [number, string])[] = [
  [1, 'add'],
  [2, 'edit'],
  [4, 'encoding'],
  [8, 'rename'],
  [16, 'delete'],
  [32, 'undelete'],
  [64, 'branch'],
  [128, 'merge'],
  [256, 'lock'],
  [512, 'rollback'],
  [1024, 'sourceRename'],
  [2048, 'targetRename'],
  [4096, 'property'],
]

function changeTypeText(value: string | number): string {
  if (typeof value === 'string') return value
  const names = CHANGE_TYPE_FLAGS.filter(([flag]) => (value & flag) !== 0).map(([, name]) => name)
  return names.length === 0 ? 'none' : names.join(', ')
}
