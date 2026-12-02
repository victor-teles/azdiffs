// Work items linked to a pull request, their title, type and state, and linking them.
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { isAzureDevOpsError } from './errors.ts'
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

// --- Linking -----------------------------------------------------------------------
// A pull request link lives on the work item, as an artifact relation. Every write here is
// one JSON Patch on the organization-level work item path, sent once.
// https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-items/update

/** What a work item relation points at: one pull request. */
export interface PullRequestArtifact {
  projectId: string
  repositoryId: string
  pullRequestId: number
}

/** The artifact link to a pull request, in the `%2F` spelling the Azure CLI sends. */
export function pullRequestArtifactUrl(ref: PullRequestArtifact): string {
  return `vstfs:///Git/PullRequestId/${ref.projectId}%2F${ref.repositoryId}%2F${ref.pullRequestId}`
}

/** True for a link to this pull request in either spelling (`/` or `%2F`), without case. */
export function isPullRequestArtifactUrl(url: string, ref: PullRequestArtifact): boolean {
  const plain = (value: string) => value.replace(/%2f/gi, '/').toLowerCase()
  return plain(url) === plain(pullRequestArtifactUrl(ref))
}

const WIQL_TEXT_LIMIT = 100
/** C0 and C1 control characters (line breaks, tabs, NUL…). */
const isControl = (character: string) => {
  const code = character.codePointAt(0) ?? 0
  return code < 0x20 || (code >= 0x7f && code <= 0x9f)
}

/**
 * The WIQL for the work item search. The only place user text meets WIQL: it is trimmed,
 * cut to 100 characters, control characters become spaces, and every `'` is doubled, so
 * the text can only ever be the inside of one string literal.
 * Empty text: the work items assigned to the user.
 */
export function workItemSearchQuery(text: string): string {
  const scope = '[System.TeamProject] = @project'
  const order = 'ORDER BY [System.ChangedDate] DESC'
  const cleaned = Array.from(
    Array.from(text, (character) => (isControl(character) ? ' ' : character))
      .join('')
      .trim(),
  )
    .slice(0, WIQL_TEXT_LIMIT)
    .join('')
    .trim()
  if (cleaned.length === 0) {
    return `SELECT [System.Id] FROM WorkItems WHERE ${scope} AND [System.AssignedTo] = @Me ${order}`
  }
  const literal = cleaned.replaceAll("'", "''")
  return `SELECT [System.Id] FROM WorkItems WHERE ${scope} AND [System.Title] CONTAINS '${literal}' ${order}`
}

export interface SearchWorkItemsParams extends CallOptions {
  /** The project `@project` means: the pull request's. */
  project: string
  /** Empty: the work items assigned to the user. */
  text: string
  top?: number
}

const WiqlSchema = v.object({
  workItems: v.optional(v.nullable(v.array(v.object({ id: v.number() })))),
})

/**
 * Ids of the work items whose title contains the text (or assigned to the user), most
 * recently changed first. https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/wiql/query-by-wiql
 */
export async function searchWorkItems(
  client: AzureDevOpsClient,
  { project, text, top = 20, ...options }: SearchWorkItemsParams,
): Promise<number[]> {
  const response = await client.json({
    method: 'POST',
    path: [project, '_apis', 'wit', 'wiql'],
    query: { $top: top },
    body: { query: workItemSearchQuery(text) },
    ...options,
  })
  const parsed = parseResponse(WiqlSchema, response.data, 'work item query')
  return (parsed.workItems ?? []).map((item) => item.id).slice(0, top)
}

export interface LinkWorkItemParams extends PullRequestArtifact, CallOptions {
  workItemId: number
}

const JSON_PATCH = 'application/json-patch+json'

function patchWorkItem(
  client: AzureDevOpsClient,
  workItemId: number,
  operations: readonly unknown[],
  options: CallOptions,
) {
  return client.json({
    method: 'PATCH',
    path: ['_apis', 'wit', 'workitems', workItemId],
    body: JSON.stringify(operations),
    contentType: JSON_PATCH,
    ...options,
  })
}

/** Links the work item to the pull request. */
export async function linkWorkItem(
  client: AzureDevOpsClient,
  { workItemId, projectId, repositoryId, pullRequestId, ...options }: LinkWorkItemParams,
): Promise<void> {
  const url = pullRequestArtifactUrl({ projectId, repositoryId, pullRequestId })
  await patchWorkItem(
    client,
    workItemId,
    [
      {
        op: 'add',
        path: '/relations/-',
        value: { rel: 'ArtifactLink', url, attributes: { name: 'Pull Request' } },
      },
    ],
    options,
  )
}

const RelationsSchema = v.object({
  rev: v.number(),
  relations: v.optional(
    v.nullable(v.array(v.object({ rel: v.optional(v.string()), url: v.optional(v.string()) }))),
  ),
})

interface LinkState {
  rev: number
  /** The index of the first link to the pull request, or -1. */
  index: number
}

async function readLink(
  client: AzureDevOpsClient,
  workItemId: number,
  ref: PullRequestArtifact,
  options: CallOptions,
): Promise<LinkState> {
  const response = await client.json({
    path: ['_apis', 'wit', 'workitems', workItemId],
    query: { $expand: 'relations' },
    ...options,
  })
  const item = parseResponse(RelationsSchema, response.data, 'work item')
  const index = (item.relations ?? []).findIndex(
    (relation) =>
      relation.rel === 'ArtifactLink' &&
      relation.url !== undefined &&
      isPullRequestArtifactUrl(relation.url, ref),
  )
  return { rev: item.rev, index }
}

/** A refusal that a newer revision of the work item can explain. */
const isRevisionConflict = (error: unknown) =>
  isAzureDevOpsError(error) &&
  (error.status === 400 || error.status === 409 || error.status === 412)

/**
 * Removes the work item's link to the pull request. Relations are removed by index, so the
 * write is guarded by the revision it was read at; when someone else changed the work item
 * in between, it is read again and tried once more. 'not-linked': no link, nothing sent.
 */
export async function unlinkWorkItem(
  client: AzureDevOpsClient,
  { workItemId, projectId, repositoryId, pullRequestId, ...options }: LinkWorkItemParams,
): Promise<'unlinked' | 'not-linked'> {
  const ref = { projectId, repositoryId, pullRequestId }
  const remove = (state: LinkState) =>
    patchWorkItem(
      client,
      workItemId,
      [
        { op: 'test', path: '/rev', value: state.rev },
        { op: 'remove', path: `/relations/${state.index}` },
      ],
      options,
    )
  const first = await readLink(client, workItemId, ref, options)
  if (first.index < 0) return 'not-linked'
  try {
    await remove(first)
    return 'unlinked'
  } catch (error) {
    if (!isRevisionConflict(error)) throw error
    const again = await readLink(client, workItemId, ref, options)
    if (again.index < 0) return 'not-linked'
    if (again.rev === first.rev) throw error
    await remove(again)
    return 'unlinked'
  }
}
