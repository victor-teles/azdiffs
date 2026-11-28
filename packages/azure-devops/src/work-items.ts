// Work items linked to a pull request, and their title, type and state.
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import type { CallOptions } from './identity.ts'
import type { PullRequestScope } from './iterations.ts'
import { listOf, parseResponse } from './parse.ts'

export interface WorkItemRef {
  id: number
}

const RefSchema = v.object({ id: v.union([v.string(), v.number()]) })

/**
 * The ids of the work items linked to a pull request.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-work-items/list
 */
export async function listPullRequestWorkItems(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<WorkItemRef[]> {
  const response = await client.json({
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
      'workitems',
    ],
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const items = parseResponse(listOf(v.unknown()), response.data, 'work item list')
  const refs: WorkItemRef[] = []
  const seen = new Set<number>()
  for (const item of items) {
    const parsed = v.safeParse(RefSchema, item)
    if (!parsed.success) continue
    const id = Number(parsed.output.id)
    if (Number.isSafeInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id)
      refs.push({ id })
    }
  }
  return refs
}

export interface WorkItemSummary {
  id: number
  title: string
  /** "Bug", "User Story", "Task"… */
  type: string
  /** "New", "Active", "Closed"… */
  state: string
}

/** The fields the summary needs. */
export const WORK_ITEM_FIELDS = ['System.Title', 'System.State', 'System.WorkItemType'] as const
/** The batch endpoint's limit. */
export const WORK_ITEMS_BATCH_SIZE = 200

const WorkItemSchema = v.object({
  id: v.number(),
  fields: v.optional(v.nullable(v.record(v.string(), v.unknown()))),
})

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export interface GetWorkItemsParams extends CallOptions {
  ids: readonly number[]
}

/**
 * Title, type and state of work items, 200 per request (`errorPolicy: omit`, so an id
 * that is gone or hidden is left out instead of failing the rest). A `forbidden` answer
 * means the account cannot read work items; callers treat it as an expected state.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-items/get-work-items-batch
 */
export async function getWorkItems(
  client: AzureDevOpsClient,
  { ids, ...options }: GetWorkItemsParams,
): Promise<WorkItemSummary[]> {
  const summaries: WorkItemSummary[] = []
  for (let start = 0; start < ids.length; start += WORK_ITEMS_BATCH_SIZE) {
    const response = await client.json({
      method: 'POST',
      path: ['_apis', 'wit', 'workitemsbatch'],
      body: {
        ids: ids.slice(start, start + WORK_ITEMS_BATCH_SIZE),
        fields: WORK_ITEM_FIELDS,
        errorPolicy: 'omit',
      },
      ...options,
    })
    const items = parseResponse(listOf(v.unknown()), response.data, 'work item batch')
    for (const item of items) {
      const parsed = v.safeParse(WorkItemSchema, item)
      if (!parsed.success) continue // `omit` answers null for missing ids.
      const fields = parsed.output.fields ?? {}
      summaries.push({
        id: parsed.output.id,
        title: text(fields['System.Title']),
        type: text(fields['System.WorkItemType']),
        state: text(fields['System.State']),
      })
    }
  }
  return summaries
}
