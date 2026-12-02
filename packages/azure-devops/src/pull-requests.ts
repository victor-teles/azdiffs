import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import {
  buildCompletionOptions,
  type CompletionChoices,
  isMergeStrategy,
  type MergeStrategy,
} from './completion.ts'
import { mapWithConcurrency } from './concurrency.ts'
import { AzureDevOpsError, isAzureDevOpsError } from './errors.ts'
import type { CallOptions } from './identity.ts'
import type { PullRequestScope } from './iterations.ts'
import { branchName, isoDate, listOf, parseResponse } from './parse.ts'
import { listProjects } from './projects.ts'

export const PULL_REQUEST_STATUSES = ['active', 'abandoned', 'completed'] as const
export type PullRequestStatus = (typeof PULL_REQUEST_STATUSES)[number]

export const MERGE_STATUSES = [
  'notSet',
  'queued',
  'conflicts',
  'succeeded',
  'rejectedByPolicy',
  'failure',
] as const
export type MergeStatus = (typeof MERGE_STATUSES)[number]

export interface IdentityRef {
  id: string
  displayName: string
  uniqueName?: string
}

export interface Reviewer extends IdentityRef {
  /** 10 approved, 5 approved with suggestions, 0 no vote, -5 waiting for author, -10 rejected. */
  vote: number
  isRequired: boolean
  /** The reviewer declined to review. */
  hasDeclined: boolean
  /** A group (team) rather than a person. Absent where Azure DevOps did not say. */
  isContainer?: boolean
}

export interface PullRequest {
  pullRequestId: number
  title: string
  description: string
  status: PullRequestStatus
  isDraft: boolean
  author: IdentityRef
  /** ISO 8601. */
  creationDate: string
  /** ISO 8601, or null while the pull request is active. */
  closedDate: string | null
  /** Branch names without `refs/heads/`. */
  sourceBranch: string
  targetBranch: string
  /** Full ref names as Azure DevOps reports them. */
  sourceRefName: string
  targetRefName: string
  mergeStatus: MergeStatus
  lastMergeSourceCommit: string | null
  lastMergeTargetCommit: string | null
  lastMergeCommit: string | null
  reviewers: Reviewer[]
  /** Names of the active labels. */
  labels: string[]
  repository: { id: string; name: string; projectId: string; projectName: string }
  supportsIterations: boolean
  /** Who set auto-complete; null when it is not set. */
  autoCompleteSetBy: IdentityRef | null
  /** The completion options saved with auto-complete (or the last completion), if any. */
  completionOptions: PullRequestCompletionOptions | null
  /** Why the last merge attempt failed, as Azure DevOps words it. */
  mergeFailureMessage: string | null
}

export interface PullRequestCompletionOptions {
  /** Null when Azure DevOps did not say or used a value this version does not know. */
  mergeStrategy: MergeStrategy | null
  deleteSourceBranch: boolean
  transitionWorkItems: boolean
  mergeCommitMessage: string | null
}

/** The identity id Azure DevOps uses for "nobody": cancels auto-complete. */
export const EMPTY_IDENTITY_ID = '00000000-0000-0000-0000-000000000000'

const IdentitySchema = v.object({
  id: v.string(),
  displayName: v.string(),
  uniqueName: v.optional(v.string()),
})

const CommitRefSchema = v.optional(v.nullable(v.object({ commitId: v.string() })))

const PullRequestSchema = v.object({
  pullRequestId: v.number(),
  title: v.string(),
  description: v.optional(v.string()),
  status: v.picklist(PULL_REQUEST_STATUSES),
  isDraft: v.optional(v.boolean()),
  createdBy: IdentitySchema,
  creationDate: v.string(),
  closedDate: v.optional(v.nullable(v.string())),
  sourceRefName: v.string(),
  targetRefName: v.string(),
  // New values Azure DevOps might add later should not make the whole pull request unreadable.
  mergeStatus: v.optional(v.fallback(v.picklist(MERGE_STATUSES), 'notSet'), 'notSet'),
  lastMergeSourceCommit: CommitRefSchema,
  lastMergeTargetCommit: CommitRefSchema,
  lastMergeCommit: CommitRefSchema,
  reviewers: v.optional(
    v.array(
      v.object({
        ...IdentitySchema.entries,
        vote: v.optional(v.number(), 0),
        isRequired: v.optional(v.boolean(), false),
        hasDeclined: v.optional(v.boolean(), false),
        isContainer: v.optional(v.boolean(), false),
      }),
    ),
    [],
  ),
  labels: v.optional(
    v.array(v.object({ name: v.string(), active: v.optional(v.boolean(), true) })),
    [],
  ),
  repository: v.object({
    id: v.string(),
    name: v.string(),
    project: v.object({ id: v.string(), name: v.string() }),
  }),
  supportsIterations: v.optional(v.boolean(), true),
  autoCompleteSetBy: v.optional(
    v.nullable(v.object({ id: v.string(), displayName: v.optional(v.string(), '') })),
  ),
  completionOptions: v.optional(
    v.nullable(
      v.object({
        mergeStrategy: v.optional(v.nullable(v.string())),
        deleteSourceBranch: v.optional(v.nullable(v.boolean())),
        transitionWorkItems: v.optional(v.nullable(v.boolean())),
        mergeCommitMessage: v.optional(v.nullable(v.string())),
      }),
    ),
  ),
  mergeFailureMessage: v.optional(v.nullable(v.string())),
})

export interface GetPullRequestParams extends CallOptions {
  project: string
  pullRequestId: number
}

export async function getPullRequest(
  client: AzureDevOpsClient,
  { project, pullRequestId, ...options }: GetPullRequestParams,
): Promise<PullRequest> {
  const response = await client.json({
    path: [project, '_apis', 'git', 'pullrequests', pullRequestId],
    ...options,
  })
  return toPullRequest(parseResponse(PullRequestSchema, response.data, 'pull request'))
}

export interface ListPullRequestsParams extends CallOptions {
  /**
   * A project name or id. Omitted or null: the organization-wide path, which the REST
   * reference does not document (see `listPullRequestsForReviewer`).
   */
  project?: string | null
  /**
   * One repository (name or id) of `project`, which is then required: the
   * `repositories/{repository}/pullrequests` path.
   */
  repository?: string
  /** `searchCriteria.status`; Azure DevOps defaults to `active`. */
  status?: PullRequestStatus | 'all'
  /** `searchCriteria.reviewerId`: an identity id (per organization). */
  reviewerId?: string
  /** `searchCriteria.creatorId`: an identity id (per organization). */
  creatorId?: string
  /** `searchCriteria.sourceRefName`: a full ref name such as `refs/heads/feature`. */
  sourceRefName?: string
  top?: number
  skip?: number
}

const PullRequestListSchema = listOf(v.unknown())

interface PullRequestPage {
  pullRequests: PullRequest[]
  /** Items in the answer, including any that could not be read. */
  received: number
}

async function listPullRequestPage(
  client: AzureDevOpsClient,
  {
    project,
    repository,
    status,
    reviewerId,
    creatorId,
    sourceRefName,
    top,
    skip,
    ...options
  }: ListPullRequestsParams,
): Promise<PullRequestPage> {
  const response = await client.json({
    path: pullRequestListPath(project ?? null, repository),
    query: {
      'searchCriteria.status': status,
      'searchCriteria.reviewerId': reviewerId,
      'searchCriteria.creatorId': creatorId,
      'searchCriteria.sourceRefName': sourceRefName,
      $top: top,
      $skip: skip,
    },
    ...options,
  })
  const items = parseResponse(PullRequestListSchema, response.data, 'pull request list')
  const pullRequests: PullRequest[] = []
  for (const item of items) {
    // One item Azure DevOps shapes differently must not hide the rest of the list.
    const parsed = v.safeParse(PullRequestSchema, item)
    if (parsed.success) pullRequests.push(toPullRequest(parsed.output))
  }
  if (items.length > 0 && pullRequests.length === 0) {
    throw new AzureDevOpsError(
      'unexpected',
      'Azure DevOps returned an unexpected pull request list',
    )
  }
  return { pullRequests, received: items.length }
}

function pullRequestListPath(project: string | null, repository: string | undefined) {
  if (repository !== undefined) {
    if (project === null) {
      throw new AzureDevOpsError('unexpected', 'A repository pull request list needs its project')
    }
    return [project, '_apis', 'git', 'repositories', repository, 'pullrequests']
  }
  return project === null
    ? ['_apis', 'git', 'pullrequests']
    : [project, '_apis', 'git', 'pullrequests']
}

/**
 * One page of pull requests (list results carry a description cut to 400 characters).
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/get-pull-requests
 */
export async function listPullRequests(
  client: AzureDevOpsClient,
  params: ListPullRequestsParams = {},
): Promise<PullRequest[]> {
  return (await listPullRequestPage(client, params)).pullRequests
}

/** At most this many projects are searched one by one when there is no organization-wide list. */
export const REVIEWER_PROJECT_CAP = 25
/** Requests in flight at once for the per-project search. */
export const REVIEWER_CONCURRENCY = 4
const REVIEWER_PAGE_SIZE = 100
/** A safety stop: 1,000 active pull requests per scope. */
const REVIEWER_MAX_PAGES = 10

export interface ReviewerListOptions extends CallOptions {
  /** One project (name or id). Omitted or null: every project of the organization. */
  project?: string | null
  /** One repository (name or id) of `project`, which is then required. */
  repository?: string
}

export interface ReviewerListResult {
  /** Active pull requests where the identity is a reviewer (directly, not through a team). */
  pullRequests: PullRequest[]
  /**
   * How they were found: one project's documented endpoint, the organization-wide path,
   * or project by project after the organization-wide path was refused.
   */
  scope: 'project' | 'organization' | 'projects'
  /** `projects` scope: how many projects were searched and how many exist. */
  projectsSearched: number | null
  projectsTotal: number | null
  /** `projects` scope: more projects exist than `REVIEWER_PROJECT_CAP`; the rest were not searched. */
  capped: boolean
  /** `projects` scope: names of projects whose list could not be read. */
  failedProjects: string[]
}

/**
 * Active pull requests that have `reviewerId` among their reviewers. With a project:
 * the documented per-project query (or per-repository, with a repository). Without one: the organization-wide path; when
 * Azure DevOps refuses it (404, 400 or 405), the first `REVIEWER_PROJECT_CAP` projects
 * by name, at most `REVIEWER_CONCURRENCY` at a time.
 */
export async function listPullRequestsForReviewer(
  client: AzureDevOpsClient,
  reviewerId: string,
  options: ReviewerListOptions = {},
): Promise<ReviewerListResult> {
  return listActivePullRequests(client, { reviewerId }, options)
}

/**
 * Active pull requests created by `creatorId` ("created by me"), found the same way as
 * `listPullRequestsForReviewer`: one project, the organization-wide path, or the capped
 * project-by-project fallback.
 */
export async function listPullRequestsByCreator(
  client: AzureDevOpsClient,
  creatorId: string,
  options: ReviewerListOptions = {},
): Promise<ReviewerListResult> {
  return listActivePullRequests(client, { creatorId }, options)
}

/**
 * Every active pull request in the scope (usually one repository), found the same way as
 * `listPullRequestsForReviewer`.
 */
export async function listAllActivePullRequests(
  client: AzureDevOpsClient,
  options: ReviewerListOptions = {},
): Promise<ReviewerListResult> {
  return listActivePullRequests(client, {}, options)
}

interface ActiveCriteria {
  reviewerId?: string
  creatorId?: string
}

async function listActivePullRequests(
  client: AzureDevOpsClient,
  criteria: ActiveCriteria,
  { project = null, repository, ...options }: ReviewerListOptions,
): Promise<ReviewerListResult> {
  const result = (
    scope: ReviewerListResult['scope'],
    pullRequests: PullRequest[],
  ): ReviewerListResult => ({
    pullRequests,
    scope,
    projectsSearched: null,
    projectsTotal: null,
    capped: false,
    failedProjects: [],
  })

  if (project !== null) {
    return result(
      'project',
      await listAllActive(client, { project, repository }, criteria, options),
    )
  }
  try {
    return result(
      'organization',
      await listAllActive(client, { project: null, repository }, criteria, options),
    )
  } catch (error) {
    if (!isOrganizationWideRefusal(error)) throw error
  }

  const projects = await listProjects(client, options)
  const searched = projects.slice(0, REVIEWER_PROJECT_CAP)
  const settled = await mapWithConcurrency(searched, REVIEWER_CONCURRENCY, (entry) =>
    listAllActive(client, { project: entry.id, repository }, criteria, options),
  )
  const pullRequests: PullRequest[] = []
  const failedProjects: string[] = []
  let firstError: unknown = null
  settled.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') {
      pullRequests.push(...outcome.value)
    } else {
      firstError ??= outcome.reason
      failedProjects.push(searched[index]?.name ?? '')
    }
  })
  if (searched.length > 0 && failedProjects.length === searched.length) throw firstError
  return {
    pullRequests,
    scope: 'projects',
    projectsSearched: searched.length,
    projectsTotal: projects.length,
    capped: projects.length > searched.length,
    failedProjects,
  }
}

interface ListScope {
  project: string | null
  repository: string | undefined
}

async function listAllActive(
  client: AzureDevOpsClient,
  { project, repository }: ListScope,
  criteria: ActiveCriteria,
  options: CallOptions,
): Promise<PullRequest[]> {
  const all: PullRequest[] = []
  for (let page = 0; page < REVIEWER_MAX_PAGES; page++) {
    const { pullRequests, received } = await listPullRequestPage(client, {
      project,
      ...(repository === undefined ? {} : { repository }),
      status: 'active',
      ...criteria,
      top: REVIEWER_PAGE_SIZE,
      ...(page === 0 ? {} : { skip: page * REVIEWER_PAGE_SIZE }),
      ...options,
    })
    all.push(...pullRequests)
    if (received < REVIEWER_PAGE_SIZE) break
  }
  return all
}

/** The answers that mean "no organization-wide pull request list here", not "no access". */
function isOrganizationWideRefusal(error: unknown): boolean {
  if (isAzureDevOpsError(error, 'not-found')) return true
  return isAzureDevOpsError(error, 'unexpected') && (error.status === 400 || error.status === 405)
}

function toIdentity(identity: v.InferOutput<typeof IdentitySchema>): IdentityRef {
  return {
    id: identity.id,
    displayName: identity.displayName,
    ...(identity.uniqueName === undefined ? {} : { uniqueName: identity.uniqueName }),
  }
}

function toPullRequest(raw: v.InferOutput<typeof PullRequestSchema>): PullRequest {
  return {
    pullRequestId: raw.pullRequestId,
    title: raw.title,
    description: raw.description ?? '',
    status: raw.status,
    isDraft: raw.isDraft ?? false,
    author: toIdentity(raw.createdBy),
    creationDate: isoDate(raw.creationDate) ?? raw.creationDate,
    closedDate: isoDate(raw.closedDate),
    sourceBranch: branchName(raw.sourceRefName),
    targetBranch: branchName(raw.targetRefName),
    sourceRefName: raw.sourceRefName,
    targetRefName: raw.targetRefName,
    mergeStatus: raw.mergeStatus,
    lastMergeSourceCommit: raw.lastMergeSourceCommit?.commitId ?? null,
    lastMergeTargetCommit: raw.lastMergeTargetCommit?.commitId ?? null,
    lastMergeCommit: raw.lastMergeCommit?.commitId ?? null,
    reviewers: raw.reviewers.map((reviewer) => ({
      ...toIdentity(reviewer),
      vote: reviewer.vote,
      isRequired: reviewer.isRequired,
      hasDeclined: reviewer.hasDeclined,
      isContainer: reviewer.isContainer,
    })),
    labels: raw.labels.filter((label) => label.active).map((label) => label.name),
    repository: {
      id: raw.repository.id,
      name: raw.repository.name,
      projectId: raw.repository.project.id,
      projectName: raw.repository.project.name,
    },
    supportsIterations: raw.supportsIterations,
    autoCompleteSetBy:
      raw.autoCompleteSetBy === null ||
      raw.autoCompleteSetBy === undefined ||
      raw.autoCompleteSetBy.id === EMPTY_IDENTITY_ID
        ? null
        : { id: raw.autoCompleteSetBy.id, displayName: raw.autoCompleteSetBy.displayName },
    completionOptions:
      raw.completionOptions === null || raw.completionOptions === undefined
        ? null
        : {
            mergeStrategy: isMergeStrategy(raw.completionOptions.mergeStrategy)
              ? raw.completionOptions.mergeStrategy
              : null,
            deleteSourceBranch: raw.completionOptions.deleteSourceBranch ?? false,
            transitionWorkItems: raw.completionOptions.transitionWorkItems ?? false,
            mergeCommitMessage: raw.completionOptions.mergeCommitMessage ?? null,
          },
    mergeFailureMessage:
      raw.mergeFailureMessage === null ||
      raw.mergeFailureMessage === undefined ||
      raw.mergeFailureMessage.trim().length === 0
        ? null
        : raw.mergeFailureMessage.trim(),
  }
}

/** The pull request's page in Azure DevOps. */
export function pullRequestWebUrl(ref: {
  organization: string
  project: string
  repository: string
  pullRequestId: number
}): string {
  const parts = [ref.organization, ref.project, '_git', ref.repository, 'pullrequest']
  return `https://dev.azure.com/${parts.map(encodeURIComponent).join('/')}/${ref.pullRequestId}`
}

// --- Updates ------------------------------------------------------------------------
// Each intent is one PATCH, sent once (the transport never retries non-GET requests).
// https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/update

const COMMIT_ID = /^[0-9a-f]{40}$/i

/**
 * Sends one PATCH. Answers the pull request as Azure DevOps returned it, or null when the
 * write succeeded but the answer could not be read (re-read it then; never assume a state).
 */
async function updatePullRequest(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
  body: Readonly<Record<string, unknown>>,
): Promise<PullRequest | null> {
  const response = await client.json({
    method: 'PATCH',
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
    ],
    body,
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const parsed = v.safeParse(PullRequestSchema, response.data)
  return parsed.success ? toPullRequest(parsed.output) : null
}

export interface CompletePullRequestParams extends PullRequestScope {
  /**
   * The source commit the user saw. Azure DevOps refuses the completion when the source
   * branch has moved since, so a push after the page loaded is never merged unseen.
   */
  lastMergeSourceCommit: string
  options: CompletionChoices
}

/**
 * Completes (merges) the pull request. Irreversible. Completion is asynchronous: the answer
 * may still be `active` with `mergeStatus: queued`; poll `getPullRequest` for the outcome.
 */
export async function completePullRequest(
  client: AzureDevOpsClient,
  { lastMergeSourceCommit, options, ...scope }: CompletePullRequestParams,
): Promise<PullRequest | null> {
  if (!COMMIT_ID.test(lastMergeSourceCommit)) {
    throw new AzureDevOpsError('unexpected', 'A completion needs the full source commit id')
  }
  return updatePullRequest(client, scope, {
    status: 'completed',
    lastMergeSourceCommit: { commitId: lastMergeSourceCommit },
    completionOptions: buildCompletionOptions(options),
  })
}

export interface SetAutoCompleteParams extends PullRequestScope {
  /** The current user's id: auto-complete is set in their name. */
  userId: string
  options: CompletionChoices
}

/** Completes the pull request by itself once every required policy passes. */
export async function setAutoComplete(
  client: AzureDevOpsClient,
  { userId, options, ...scope }: SetAutoCompleteParams,
): Promise<PullRequest | null> {
  if (userId.length === 0 || userId === EMPTY_IDENTITY_ID) {
    throw new AzureDevOpsError('unexpected', 'Auto-complete needs the current user id')
  }
  return updatePullRequest(client, scope, {
    autoCompleteSetBy: { id: userId },
    completionOptions: buildCompletionOptions(options),
  })
}

/** Cancels auto-complete (whoever set it): the empty identity id. */
export async function cancelAutoComplete(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<PullRequest | null> {
  return updatePullRequest(client, scope, { autoCompleteSetBy: { id: EMPTY_IDENTITY_ID } })
}

export async function abandonPullRequest(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<PullRequest | null> {
  return updatePullRequest(client, scope, { status: 'abandoned' })
}

export async function reactivatePullRequest(
  client: AzureDevOpsClient,
  scope: PullRequestScope,
): Promise<PullRequest | null> {
  return updatePullRequest(client, scope, { status: 'active' })
}

/** Azure DevOps keeps at most this many characters of a description (JavaScript length). */
export const PULL_REQUEST_DESCRIPTION_LIMIT = 4000

export interface UpdatePullRequestTextParams extends PullRequestScope {
  title?: string
  description?: string
}

/**
 * Changes the title, the description or both: only the fields given are sent. Refuses,
 * without a request, no field, a blank title and a description over the limit.
 */
export async function updatePullRequestText(
  client: AzureDevOpsClient,
  { title, description, ...scope }: UpdatePullRequestTextParams,
): Promise<PullRequest | null> {
  if (title === undefined && description === undefined) {
    throw new AzureDevOpsError('unexpected', 'Nothing to update')
  }
  if (title !== undefined && title.trim().length === 0) {
    throw new AzureDevOpsError('unexpected', 'A pull request needs a title')
  }
  if (description !== undefined && description.length > PULL_REQUEST_DESCRIPTION_LIMIT) {
    throw new AzureDevOpsError(
      'unexpected',
      `A description holds at most ${PULL_REQUEST_DESCRIPTION_LIMIT} characters`,
    )
  }
  return updatePullRequest(client, scope, {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
  })
}

export interface SetPullRequestDraftParams extends PullRequestScope {
  isDraft: boolean
}

/**
 * Publishes a draft (`false`) or turns a pull request back into a draft (`true`), which
 * resets every reviewer's vote.
 */
export async function setPullRequestDraft(
  client: AzureDevOpsClient,
  { isDraft, ...scope }: SetPullRequestDraftParams,
): Promise<PullRequest | null> {
  return updatePullRequest(client, scope, { isDraft })
}
