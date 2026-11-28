// Pull request statuses: results posted by external services (builds, scanners, bots).
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import type { PullRequestScope } from './iterations.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'

export const GIT_STATUS_STATES = [
  'notSet',
  'pending',
  'succeeded',
  'failed',
  'error',
  'notApplicable',
] as const
export type GitStatusState = (typeof GIT_STATUS_STATES)[number]

export interface PullRequestStatusEntry {
  id: number
  /** `notSet` for a value this version does not know. */
  state: GitStatusState
  description: string
  /** What posted it: `genre` (often the tool) and `name` (the check). */
  context: { name: string; genre: string }
  targetUrl: string | null
  /** The iteration (push) the status was posted for, when it says. */
  iterationId: number | null
  creationDate: string | null
  updatedDate: string | null
}

const StatusSchema = v.object({
  id: v.optional(v.number(), 0),
  state: v.optional(v.nullable(v.string())),
  description: v.optional(v.nullable(v.string())),
  context: v.optional(
    v.nullable(
      v.object({
        name: v.optional(v.nullable(v.string())),
        genre: v.optional(v.nullable(v.string())),
      }),
    ),
  ),
  targetUrl: v.optional(v.nullable(v.string())),
  iterationId: v.optional(v.nullable(v.number())),
  creationDate: v.optional(v.nullable(v.string())),
  updatedDate: v.optional(v.nullable(v.string())),
})

function statusState(value: string | null | undefined): GitStatusState {
  const known: readonly string[] = GIT_STATUS_STATES
  return value !== null && value !== undefined && known.includes(value)
    ? (value as GitStatusState)
    : 'notSet'
}

/**
 * Every status posted on a pull request, including older ones for the same context.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-statuses/list
 */
export async function listPullRequestStatuses(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<PullRequestStatusEntry[]> {
  const response = await client.json({
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
      'statuses',
    ],
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const items = parseResponse(listOf(v.unknown()), response.data, 'status list')
  const statuses: PullRequestStatusEntry[] = []
  for (const item of items) {
    const parsed = v.safeParse(StatusSchema, item)
    if (!parsed.success) continue
    const raw = parsed.output
    statuses.push({
      id: raw.id,
      state: statusState(raw.state),
      description: raw.description ?? '',
      context: { name: raw.context?.name ?? '', genre: raw.context?.genre ?? '' },
      targetUrl: raw.targetUrl ?? null,
      iterationId: raw.iterationId ?? null,
      creationDate: isoDate(raw.creationDate),
      updatedDate: isoDate(raw.updatedDate),
    })
  }
  return statuses
}
