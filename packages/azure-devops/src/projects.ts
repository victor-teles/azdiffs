import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { CallOptions } from './identity.ts'
import { listOf, parseResponse } from './parse.ts'

export const PROJECT_STATES = [
  'wellFormed',
  'createPending',
  'deleting',
  'new',
  'unchanged',
  'deleted',
  'all',
] as const
export type ProjectState = (typeof PROJECT_STATES)[number]

export interface Project {
  id: string
  name: string
  /** `wellFormed` for a usable project. Unknown values read as `unchanged`. */
  state: ProjectState
}

const ProjectsSchema = listOf(
  v.object({
    id: v.string(),
    name: v.string(),
    state: v.optional(v.fallback(v.picklist(PROJECT_STATES), 'unchanged'), 'unchanged'),
  }),
)

const PAGE_SIZE = 100
/** A safety stop for a continuation token that never ends. */
const MAX_PAGES = 100
const CONTINUATION_HEADER = 'x-ms-continuationtoken'

/**
 * The organization's projects, every page, sorted by name (case-insensitive).
 * Pages follow the `x-ms-continuationtoken` response header.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/core/projects/list
 */
export async function listProjects(
  client: AzureDevOpsClient,
  options: CallOptions = {},
): Promise<Project[]> {
  const projects: Project[] = []
  let continuationToken: string | null = null

  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await client.json({
      path: ['_apis', 'projects'],
      query: { $top: PAGE_SIZE, continuationToken },
      ...options,
    })
    projects.push(...parseResponse(ProjectsSchema, response.data, 'project list'))
    const next = response.headers.get(CONTINUATION_HEADER)
    if (next === null || next.length === 0 || next === continuationToken) {
      return projects.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      )
    }
    continuationToken = next
  }
  throw new AzureDevOpsError('unexpected', 'Azure DevOps returned too many pages of projects')
}
