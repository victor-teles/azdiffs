// Fake Azure DevOps for browser tests: serves the JSON fixtures in e2e/fixtures through
// page.route, records any request it does not know, and checks that every request
// carried the right fake credential: the bearer token for fixture-org and the account
// host, the PAT's Basic header for the PAT organization. Writes (threads, comments,
// votes) change an in-memory copy of the fixtures and are recorded with their bodies.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page, Route } from '@playwright/test'
import { CONFLICT_BLOBS, conflicts } from '../fixtures/conflicts.ts'
import { defaultInbox, SECOND_ORGANIZATION } from '../fixtures/inbox.ts'
import {
  BLOBS,
  changes,
  type FilesScenario,
  headFiles,
  ITEMS,
  iterations,
  LARGE_PULL_REQUEST_ID,
  largeBlob,
  largeChanges,
  largeIterations,
  latestSourceCommit,
  REPOSITORY_ID,
  threads,
} from '../fixtures/pull-request-files.ts'
import {
  ARTIFACT_ID,
  ASSIGNED_WORK_ITEM_IDS,
  commit,
  commitChanges,
  commitPage,
  evaluations,
  overviewThreads,
  statuses,
  UNLINKED_WORK_ITEMS,
  WORK_ITEM_IDS,
  workItemRefs,
  workItemsBatch,
} from '../fixtures/pull-request-overview.ts'
import { FAKE_AUTHORIZATION, FAKE_PAT_AUTHORIZATION, PAT_ORGANIZATION } from './env.ts'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures')
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'))

export const FIXTURE = {
  organization: 'fixture-org',
  project: 'Fixture Project',
  repository: 'fixture-repo',
  pullRequestId: 1234,
  title: 'Add retry with backoff to the fixture client',
  author: 'Fixture Author',
  userName: 'Fixture User',
  sourceBranch: 'feature/fixture-retry',
  targetBranch: 'main',
} as const

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'OPTIONS,GET,POST,PATCH,PUT,DELETE',
  'access-control-allow-headers': 'authorization,content-type,x-tfs-fedauthredirect',
  // Azure DevOps lets pages read the commits list's continuation token.
  'access-control-expose-headers': 'x-ms-continuationtoken',
}

/** The credential each organization expects. */
const EXPECTED_AUTHORIZATION: Readonly<Record<string, string>> = {
  [FIXTURE.organization]: FAKE_AUTHORIZATION,
  [SECOND_ORGANIZATION]: FAKE_AUTHORIZATION,
  [PAT_ORGANIZATION]: FAKE_PAT_AUTHORIZATION,
}

/** The signed-in fixture user (connection-data.json). */
export const FIXTURE_USER = {
  id: '00000000-0000-4000-8000-00000000a11c',
  displayName: 'Fixture User',
  uniqueName: 'fixture.user@example.test',
}

/** `CommentThreadStatus` codes the client sends. */
const STATUS_NAMES = ['unknown', 'active', 'fixed', 'wontFix', 'closed', 'byDesign', 'pending']

export interface WriteRecord {
  method: string
  /** The path after `/pullRequests/{id}`, for example `/threads` or `/reviewers/{id}`. */
  path: string
  url: string
  body: unknown
}

export interface AzureDevOpsScenario {
  /** The organization answers 203 with an HTML sign-in page, as when it refuses the token. */
  refuseOrganization: boolean
  files: FilesScenario
  /** Blob ids that answer 500 once, then succeed. */
  failBlobsOnce: Set<string>
  /** Delay of every file content answer, to observe concurrency. */
  contentDelayMs: number
  /** Answer the next writes with this status (and a JSON error) instead of applying them. */
  failWrites: { status: number; times: number } | null
  /** Delay of every write answer, to observe what the page does while it is in flight. */
  writeDelayMs: number
  /** The pull request's status. */
  pullRequestStatus: 'active' | 'completed' | 'abandoned'
  /** The pull request's `mergeStatus` (the fixture says `succeeded`). */
  mergeStatus: string | null
  /**
   * How the work items batch fails: 403, 401 (a PAT without Work Items: Read), or 401
   * without CORS headers, as Azure DevOps really answers it (the browser then reports a
   * CORS failure). Null: it answers.
   */
  workItemsBatchFailure: 'forbidden' | 'unauthorized' | 'unauthorized-no-cors' | null
  /** These Overview reads answer 500. */
  failReads: Set<'evaluations' | 'statuses' | 'workitems' | 'threads' | 'commits'>
  /** Organizations whose organization-wide pull request list answers 404 (project fallback). */
  noOrganizationWide: Set<string>
  /** Projects per organization, for `_apis/projects` (the fallback). */
  projects: Record<string, string[]>
  /** Delay of every pull request list answer, to observe concurrency. */
  listDelayMs: number
  /** Delay of `connectionData` answers (the sign-in lookup) for these organizations. */
  slowConnectionData: { organizations: Set<string>; delayMs: number }
  /**
   * What a completion does: `immediate` answers completed; `queued` answers active with
   * mergeStatus queued and completes after `completeAfterReads` reads of the pull request;
   * `fails` turns into mergeStatus rejectedByPolicy after those reads.
   */
  completion: 'immediate' | 'queued' | 'fails'
  completeAfterReads: number
  /** The source branch's head as the refs API reports it; null: the latest iteration's commit. */
  branchHead: string | null
  /** Someone pushes to the source branch between the head check and the push. */
  pushRace: boolean
  /** Reads of the pull request before a re-merge after the last resolution finishes. */
  remergeAfterReads: number
  /**
   * Resolutions answer 401 without CORS headers, as Azure DevOps does for a token that cannot
   * write code (seen live 2026-11-28): the browser reports a network error.
   */
  refuseResolutionsWithoutCors: boolean
  /** Delay of every attachment answer, uploads and reads (Plan 017). */
  attachmentDelayMs: number
  /** The next uploads answer this status (and a JSON error) instead of storing the file. */
  failAttachments: { status: number; times: number } | null
  /** How work item writes fail (Plan 020): 403, or 401 without CORS headers. Null: applied. */
  workItemWriteFailure: 'forbidden' | 'unauthorized-no-cors' | null
  /** What a WIQL "assigned to me" query answers. Title searches match the fixtures' titles. */
  wiqlIds: number[]
  /** Applied at the next read of the small pull request: someone else edits it meanwhile. */
  changeBeforeSave: { title?: string; description?: string } | null
}

/** The fake server's data, changed by writes. */
export interface AzureDevOpsState {
  threads: Record<string, unknown>[]
  reviewers: Record<string, unknown>[]
  /** Policy evaluations and statuses of the small pull request; tests may change them. */
  evaluations: Record<string, unknown>[]
  statuses: Record<string, unknown>[]
  /** Fields of the small pull request changed by PATCH writes (status, auto-complete…). */
  pullRequest: Record<string, unknown>
  /** Raw pull requests per organization for the list endpoints (inbox). */
  inbox: Record<string, Record<string, unknown>[]>
  /** Files at commits (`{commit}:{path}`), served by `items`; pushes add to it. */
  files: Record<string, string>
  /** The small pull request's merge conflicts (raw), changed by resolutions (Plan 013). */
  conflicts: Record<string, unknown>[]
  /** The small pull request's attachments by name (uploads add to it; tests may seed it). */
  attachmentFiles: Record<string, Buffer>
  /** Work items linked to the small pull request (Plan 020); `…/workitems` answers them. */
  workItemLinks: number[]
  /** Each work item's revision; writes increment it. */
  workItemRevisions: Record<number, number>
}

/** One work item write or WIQL query (Plan 020). */
export interface WorkItemRequest {
  method: string
  url: string
  contentType: string | null
  body: unknown
}

/** One attachment upload (Plan 017). */
export interface AttachmentUpload {
  name: string
  contentType: string | null
  bytes: number
}

/** One Pushes - Create request, with its body. */
export interface PushRecord {
  url: string
  body: unknown
}

export interface AzureDevOpsMock {
  scenario: AzureDevOpsScenario
  /** `METHOD URL` of every request seen. */
  requests: string[]
  /** Unknown requests and requests without the expected fake credential. */
  problems: string[]
  /** File content requests (blobs and items) in flight now, and the most at once. */
  content: { inFlight: number; maxInFlight: number; total: number }
  /** Every non-GET request to the small pull request, in order, with its JSON body. */
  writes: WriteRecord[]
  /** Bodies of the work items batch requests (a POST that reads). */
  workItemBatches: unknown[]
  /** Pushes - Create requests, in order (also counted in `requests`). */
  pushes: PushRecord[]
  /** Attachment uploads, in order (not in `writes`). */
  attachments: AttachmentUpload[]
  /** Work item PATCHes, in order (not in `writes`). */
  workItemWrites: WorkItemRequest[]
  /** WIQL queries, in order. */
  wiql: WorkItemRequest[]
  /** `refs` reads (the head check). */
  refReads: string[]
  state: AzureDevOpsState
  /** Pull request list requests in flight now and the most at once, per search criterion. */
  lists: { inFlight: Record<string, number>; maxInFlight: Record<string, number>; urls: string[] }
}

export async function mockAzureDevOps(page: Page): Promise<AzureDevOpsMock> {
  const mock: AzureDevOpsMock = {
    scenario: {
      refuseOrganization: false,
      files: { iterations: 2 },
      failBlobsOnce: new Set(),
      contentDelayMs: 0,
      failWrites: null,
      writeDelayMs: 0,
      pullRequestStatus: 'active',
      mergeStatus: null,
      workItemsBatchFailure: null,
      failReads: new Set(),
      noOrganizationWide: new Set(),
      projects: {},
      listDelayMs: 0,
      slowConnectionData: { organizations: new Set(), delayMs: 0 },
      completion: 'queued',
      completeAfterReads: 1,
      branchHead: null,
      pushRace: false,
      remergeAfterReads: 1,
      refuseResolutionsWithoutCors: false,
      attachmentDelayMs: 0,
      failAttachments: null,
      workItemWriteFailure: null,
      wiqlIds: [...ASSIGNED_WORK_ITEM_IDS],
      changeBeforeSave: null,
    },
    requests: [],
    problems: [],
    content: { inFlight: 0, maxInFlight: 0, total: 0 },
    writes: [],
    workItemBatches: [],
    pushes: [],
    attachments: [],
    workItemWrites: [],
    wiql: [],
    refReads: [],
    state: {
      threads: structuredClone([...threads().value, ...overviewThreads()]) as Record<
        string,
        unknown
      >[],
      evaluations: evaluations(),
      conflicts: [],
      statuses: statuses(),
      reviewers: structuredClone(
        (fixture('pull-request.json') as { reviewers: Record<string, unknown>[] }).reviewers,
      ),
      pullRequest: {},
      inbox: defaultInbox(),
      files: headFiles(),
      attachmentFiles: {},
      workItemLinks: [...WORK_ITEM_IDS],
      workItemRevisions: {},
    },
    lists: { inFlight: {}, maxInFlight: {}, urls: [] },
  }
  let readsSinceCompletion = 0

  const handle = async (route: Route): Promise<void> => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 200, headers: CORS })
      return
    }
    mock.requests.push(`${request.method()} ${url.href}`)
    const authorization = await request.headerValue('authorization')
    const organization = decodeURIComponent(url.pathname.split('/')[1] ?? '')
    const expected =
      url.host === 'dev.azure.com' ? EXPECTED_AUTHORIZATION[organization] : FAKE_AUTHORIZATION
    if (authorization !== expected) {
      mock.problems.push(`request without the expected fake credential: ${url.href}`)
    }

    const isContent = /\/_apis\/git\/repositories\/[^/]+\/(blobs|items)\b/.test(url.pathname)
    if (isContent) {
      mock.content.total++
      mock.content.inFlight++
      mock.content.maxInFlight = Math.max(mock.content.maxInFlight, mock.content.inFlight)
      if (mock.scenario.contentDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, mock.scenario.contentDelayMs))
      }
    }
    const slow = mock.scenario.slowConnectionData
    if (
      url.pathname.endsWith('/_apis/connectionData') &&
      slow.organizations.has(decodeURIComponent(url.pathname.split('/')[1] ?? ''))
    ) {
      await new Promise((resolve) => setTimeout(resolve, slow.delayMs))
    }
    const listCriterion = isPullRequestList(url)
    if (listCriterion !== null) {
      mock.lists.urls.push(url.href)
      const inFlight = (mock.lists.inFlight[listCriterion] ?? 0) + 1
      mock.lists.inFlight[listCriterion] = inFlight
      mock.lists.maxInFlight[listCriterion] = Math.max(
        mock.lists.maxInFlight[listCriterion] ?? 0,
        inFlight,
      )
      if (mock.scenario.listDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, mock.scenario.listDelayMs))
      }
      mock.lists.inFlight[listCriterion] = (mock.lists.inFlight[listCriterion] ?? 1) - 1
    }
    let answer: Answer | null
    const attachment = attachmentNameOf(url)
    try {
      if (attachment !== null) {
        answer = await attachmentAnswer(mock, request.method(), attachment, () => ({
          body: request.postDataBuffer(),
          contentType: request.headers()['content-type'] ?? null,
        }))
      } else if (request.method() === 'GET') {
        if (isSmallPullRequest(url) && mock.scenario.changeBeforeSave !== null) {
          editElsewhere(mock, mock.scenario.changeBeforeSave)
          mock.scenario.changeBeforeSave = null
        }
        if (isSmallPullRequest(url)) readsSinceCompletion++
        progressCompletion(mock, readsSinceCompletion)
        if (isSmallPullRequest(url)) progressRemerge(mock)
        answer = respond(mock, url)
      } else if (workItemIdOf(url) !== null || isWiql(url)) {
        const record = {
          method: request.method(),
          url: url.href,
          contentType: request.headers()['content-type'] ?? null,
          body: request.postData() === null ? undefined : (request.postDataJSON() as unknown),
        }
        if (mock.scenario.writeDelayMs > 0 && record.method === 'PATCH') {
          await new Promise((resolve) => setTimeout(resolve, mock.scenario.writeDelayMs))
        }
        answer = isWiql(url) ? wiqlAnswer(mock, record) : workItemWrite(mock, record)
      } else if (isWorkItemsBatch(url)) {
        // A POST that only reads: not a write.
        const body: unknown = request.postDataJSON()
        mock.workItemBatches.push(body)
        answer = workItemsBatchAnswer(mock, body)
      } else {
        const body: unknown = request.postData() === null ? undefined : request.postDataJSON()
        if (mock.scenario.writeDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, mock.scenario.writeDelayMs))
        }
        answer = write(mock, request.method(), url, body)
        if (answer !== null && isSmallPullRequestPatch(request.method(), url)) {
          readsSinceCompletion = 0
        }
      }
    } finally {
      if (isContent) mock.content.inFlight--
    }
    if (answer === null) {
      mock.problems.push(`unmocked request: ${request.method()} ${url.href}`)
      await route.abort('blockedbyclient')
      return
    }
    await route.fulfill({
      status: answer.status,
      headers: {
        ...(answer.noCors === true ? {} : CORS),
        'content-type': answer.contentType,
        ...answer.headers,
      },
      body: answer.body,
    })
  }

  await page.route('https://dev.azure.com/**', handle)
  await page.route('https://app.vssps.visualstudio.com/**', handle)
  return mock
}

interface Answer {
  status: number
  contentType: string
  body: string | Buffer
  headers?: Record<string, string>
  /** Sent without CORS headers (the browser blocks it). */
  noCors?: boolean
}

const json = (body: unknown, status = 200): Answer => ({
  status,
  contentType: 'application/json; charset=utf-8',
  body: JSON.stringify(body),
})

const SIGN_IN_PAGE: Answer = {
  status: 203,
  contentType: 'text/html; charset=utf-8',
  body: '<!doctype html><html><body>Sign in (fixture)</body></html>',
}

function respond(mock: AzureDevOpsMock, url: URL): Answer | null {
  const { scenario } = mock
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)

  if (url.host === 'app.vssps.visualstudio.com') {
    if (url.pathname === '/_apis/profile/profiles/me') return json(fixture('profile.json'))
    if (url.pathname === '/_apis/accounts') return json(fixture('accounts.json'))
    return null
  }

  const [organization, ...rest] = segments
  if (organization === undefined || EXPECTED_AUTHORIZATION[organization] === undefined) return null
  if (scenario.refuseOrganization) return SIGN_IN_PAGE

  if (rest.join('/') === '_apis/connectionData') return json(fixture('connection-data.json'))

  // _apis/git/pullrequests (organization-wide) and {project}/_apis/git/pullrequests: lists.
  if (rest.join('/') === '_apis/git/pullrequests') {
    if (scenario.noOrganizationWide.has(organization)) {
      return json({ message: 'The controller for path was not found.' }, 404)
    }
    return pullRequestList(mock, organization, null, url)
  }
  if (rest.length === 4 && rest.slice(1).join('/') === '_apis/git/pullrequests') {
    return pullRequestList(mock, organization, rest[0] ?? '', url)
  }
  // _apis/projects?$top=… (the fallback for an organization without the organization-wide list)
  if (rest.join('/') === '_apis/projects') {
    const names = scenario.projects[organization] ?? [FIXTURE.project]
    return json({
      count: names.length,
      value: names.map((name) => ({ id: `project-${name}`, name, state: 'wellFormed' })),
    })
  }

  // _apis/wit/workitems/{id}?$expand=relations (Plan 020: before an unlink)
  const workItemId = workItemIdOf(url)
  if (workItemId !== null) return workItemAnswer(mock, workItemId, url)

  const [project] = rest
  const knownProject = project === FIXTURE.project || project === FIXTURE.repository

  // {project}/_apis/policy/evaluations?artifactId=…&api-version=7.1-preview.1
  if (rest.length === 4 && rest.slice(1).join('/') === '_apis/policy/evaluations') {
    if (!knownProject || url.searchParams.get('api-version') !== '7.1-preview.1') return null
    if (scenario.failReads.has('evaluations')) return json({ message: 'Fixture failure' }, 500)
    const artifact = url.searchParams.get('artifactId')
    if (artifact === ARTIFACT_ID) {
      return json({ count: mock.state.evaluations.length, value: mock.state.evaluations })
    }
    if (artifact === ARTIFACT_ID.replace(/1234$/, String(LARGE_PULL_REQUEST_ID))) {
      return json({ count: 0, value: [] })
    }
    return null
  }

  // {project}/_apis/git/pullrequests/{id}
  if (rest.length === 5 && rest.slice(1, 4).join('/') === '_apis/git/pullrequests') {
    const id = rest[4]
    if (knownProject && id === String(LARGE_PULL_REQUEST_ID)) {
      return json({
        ...(fixture('pull-request.json') as object),
        pullRequestId: LARGE_PULL_REQUEST_ID,
        title: 'Generated pull request with 150 files',
      })
    }
    if (!knownProject || id !== String(FIXTURE.pullRequestId)) {
      return json({ message: 'TF401180: The requested pull request was not found.' }, 404)
    }
    return json(smallPullRequest(mock))
  }

  // {project}/_apis/git/repositories/{repositoryId}/...
  if (!knownProject || rest.slice(1, 4).join('/') !== '_apis/git/repositories') return null
  if (rest[4] !== REPOSITORY_ID) return json({ message: 'TF401019: repository not found' }, 404)
  return repositoryAnswer(mock, url, rest.slice(5))
}

/** The small pull request as the fake server has it now. */
function smallPullRequest(mock: AzureDevOpsMock): Record<string, unknown> {
  const { scenario } = mock
  return {
    ...(fixture('pull-request.json') as Record<string, unknown>),
    status: scenario.pullRequestStatus,
    reviewers: mock.state.reviewers,
    ...(scenario.mergeStatus === null ? {} : { mergeStatus: scenario.mergeStatus }),
    ...mock.state.pullRequest,
  }
}

/**
 * The small pull request with merge conflicts: `mergeStatus` conflicts and the fixture's
 * conflicts on its current merge commits (Plan 013).
 */
export function withConflicts(mock: AzureDevOpsMock): void {
  const pullRequest = smallPullRequest(mock) as {
    lastMergeSourceCommit: { commitId: string }
    lastMergeTargetCommit: { commitId: string }
  }
  mock.state.pullRequest.mergeStatus = 'conflicts'
  mock.state.conflicts = conflicts(
    pullRequest.lastMergeSourceCommit.commitId,
    pullRequest.lastMergeTargetCommit.commitId,
  )
}

/** After the last resolution Azure DevOps merges again: queued, then succeeded. */
function progressRemerge(mock: AzureDevOpsMock): void {
  const state = mock.state.pullRequest
  if (state.remerging !== true) return
  const reads = Number(state.remergeReads ?? 0) + 1
  state.remergeReads = reads
  if (reads < mock.scenario.remergeAfterReads) return
  delete state.remerging
  delete state.remergeReads
  state.mergeStatus = 'succeeded'
  state.lastMergeCommit = { commitId: '9'.repeat(40) }
}

/** A queued completion finishes (or fails) after enough reads of the pull request. */
function progressCompletion(mock: AzureDevOpsMock, reads: number): void {
  const state = mock.state.pullRequest
  if (state.mergeStatus !== 'queued' || state.completing !== true) return
  if (reads < mock.scenario.completeAfterReads) return
  delete state.completing
  if (mock.scenario.completion === 'fails') {
    state.mergeStatus = 'rejectedByPolicy'
    state.mergeFailureMessage = 'The build policy rejected the merge.'
  } else {
    state.status = 'completed'
    state.mergeStatus = 'succeeded'
    state.closedDate = new Date().toISOString()
  }
}

function isSmallPullRequest(url: URL): boolean {
  return /\/_apis\/git\/pullrequests\/1234$/i.test(url.pathname)
}

function isSmallPullRequestPatch(method: string, url: URL): boolean {
  return method === 'PATCH' && /\/pullRequests\/1234$/.test(url.pathname)
}

/** `reviewerId`, `creatorId` or `all` for a pull request list request; null otherwise. */
function isPullRequestList(url: URL): string | null {
  if (url.host !== 'dev.azure.com' || !/\/_apis\/git\/pullrequests$/.test(url.pathname)) {
    return null
  }
  if (url.searchParams.has('searchCriteria.reviewerId')) return 'reviewerId'
  if (url.searchParams.has('searchCriteria.creatorId')) return 'creatorId'
  return 'all'
}

/** One page of the organization's (or one project's) active pull requests matching the search. */
function pullRequestList(
  mock: AzureDevOpsMock,
  organization: string,
  project: string | null,
  url: URL,
): Answer {
  const query = url.searchParams
  const projectName = project?.startsWith('project-') ? project.slice('project-'.length) : project
  const reviewerId = query.get('searchCriteria.reviewerId')?.toLowerCase()
  const creatorId = query.get('searchCriteria.creatorId')?.toLowerCase()
  const status = query.get('searchCriteria.status') ?? 'active'
  const all = mock.state.inbox[organization] ?? []
  const matching = all.filter((item) => {
    const repository = item.repository as { project: { name: string } }
    if (projectName !== null && repository.project.name !== projectName) return false
    if (status !== 'all' && item.status !== status) return false
    const reviewers = item.reviewers as { id: string }[]
    if (
      reviewerId !== undefined &&
      !reviewers.some((entry) => entry.id.toLowerCase() === reviewerId)
    ) {
      return false
    }
    const author = item.createdBy as { id: string }
    if (creatorId !== undefined && author.id.toLowerCase() !== creatorId) return false
    return true
  })
  const skip = Number(query.get('$skip') ?? '0')
  const top = Number(query.get('$top') ?? '101')
  const page = matching.slice(skip, skip + top)
  return json({ count: page.length, value: page })
}

function repositoryAnswer(mock: AzureDevOpsMock, url: URL, path: string[]): Answer | null {
  const { scenario } = mock
  const query = url.searchParams
  if (path[0] === 'blobs' && path.length === 2) {
    const id = path[1] ?? ''
    if (query.get('$format') !== 'octetstream') return null
    if (scenario.failBlobsOnce.delete(id)) {
      return json({ message: 'Fixture failure for this blob' }, 500)
    }
    const contents = BLOBS[id] ?? CONFLICT_BLOBS[id] ?? largeBlob(id)
    if (contents === undefined || contents === null) return json({ message: 'blob not found' }, 404)
    return {
      status: 200,
      contentType: 'application/octet-stream',
      body: Buffer.from(
        typeof contents === 'string' ? new TextEncoder().encode(contents) : contents,
      ),
    }
  }
  if (path[0] === 'items' && path.length === 1) {
    const commit = query.get('versionDescriptor.version')
    if (query.get('versionDescriptor.versionType') !== 'commit' || commit === null) return null
    const key = `${commit}:${query.get('path') ?? ''}`
    const contents = mock.state.files[key] ?? ITEMS[key]
    if (contents === undefined) return json({ message: 'item not found' }, 404)
    return { status: 200, contentType: 'application/octet-stream', body: Buffer.from(contents) }
  }
  if (path[0] === 'refs' && path.length === 1) {
    const filter = query.get('filter') ?? ''
    mock.refReads.push(filter)
    const name = `refs/${filter}`
    // `filter` is a prefix match: a sibling branch answers too.
    const refs = [
      { name: `refs/heads/${FIXTURE.sourceBranch}`, objectId: branchHead(mock) },
      { name: `refs/heads/${FIXTURE.sourceBranch}-2`, objectId: 'f'.repeat(40) },
    ].filter((ref) => ref.name.startsWith(name))
    return json({ count: refs.length, value: refs })
  }
  if (path[0] === 'commits' && path.length >= 2) {
    const commitId = path[1] ?? ''
    if (path.length === 2) {
      const body = commit(commitId)
      return body === null ? json({ message: 'TF401175: commit not found' }, 404) : json(body)
    }
    if (path.length === 3 && path[2] === 'changes') {
      const body = commitChanges(commitId)
      return body === null ? json({ message: 'TF401175: commit not found' }, 404) : json(body)
    }
    return null
  }
  if (path[0] !== 'pullRequests') return null
  const id = Number(path[1])
  const tail = path.slice(2)
  const large = id === LARGE_PULL_REQUEST_ID
  if (!large && id !== FIXTURE.pullRequestId) return json({ message: 'not found' }, 404)
  if (tail.length === 1 && tail[0] === 'iterations') {
    return json(large ? largeIterations() : iterations(scenario.files))
  }
  if (tail.length === 3 && tail[0] === 'iterations' && tail[2] === 'changes') {
    const compareTo = Number(query.get('$compareTo') ?? '0')
    return json(large ? largeChanges() : changes(scenario.files, Number(tail[1]), compareTo))
  }
  if (tail.length === 1 && tail[0] === 'threads') {
    if (!large && scenario.failReads.has('threads') && !query.has('$iteration')) {
      return json({ message: 'Fixture failure' }, 500)
    }
    return json(
      large ? { value: [] } : { count: mock.state.threads.length, value: mock.state.threads },
    )
  }
  if (tail.length === 1 && tail[0] === 'conflicts') {
    if (large) return json({ count: 0, value: [] })
    if (query.get('api-version') !== '7.1-preview.1') return null
    const skip = Number(query.get('$skip') ?? '0')
    const top = Number(query.get('$top') ?? '100')
    const page = mock.state.conflicts.slice(skip, skip + top)
    return json({ count: page.length, value: page })
  }
  if (tail.length === 1 && tail[0] === 'statuses') {
    if (scenario.failReads.has('statuses')) return json({ message: 'Fixture failure' }, 500)
    return json(
      large ? { value: [] } : { count: mock.state.statuses.length, value: mock.state.statuses },
    )
  }
  if (tail.length === 1 && tail[0] === 'workitems') {
    if (scenario.failReads.has('workitems')) return json({ message: 'Fixture failure' }, 500)
    return json(large ? { count: 0, value: [] } : workItemRefs(mock.state.workItemLinks))
  }
  if (tail.length === 1 && tail[0] === 'commits') {
    if (scenario.failReads.has('commits')) return json({ message: 'Fixture failure' }, 500)
    if (large) return json({ count: 0, value: [] })
    const page = commitPage(query.get('continuationToken'))
    return {
      ...json(page.body),
      ...(page.token === null ? {} : { headers: { 'x-ms-continuationtoken': page.token } }),
    }
  }
  return null
}

function branchHead(mock: AzureDevOpsMock): string {
  return mock.scenario.branchHead ?? latestSourceCommit(mock.scenario.files)
}

/** `{org}/{project}/_apis/git/repositories/{repo}/pushes` of the fixture repository. */
function isPush(url: URL): boolean {
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)
  return (
    url.host === 'dev.azure.com' &&
    segments.length === 7 &&
    segments[0] === FIXTURE.organization &&
    segments[1] === FIXTURE.project &&
    segments.slice(2, 5).join('/') === '_apis/git/repositories' &&
    segments[5] === REPOSITORY_ID &&
    segments[6] === 'pushes'
  )
}

let pushCounter = 0

/** Pushes - Create: one edit on the source branch, refused when `oldObjectId` is not the head. */
function push(mock: AzureDevOpsMock, url: URL, body: unknown): Answer {
  mock.pushes.push({ url: url.href, body })
  if (mock.scenario.failWrites !== null && mock.scenario.failWrites.times > 0) {
    const { status } = mock.scenario.failWrites
    mock.scenario.failWrites.times--
    return json(
      {
        message:
          status === 403
            ? "TF401027: You need the Git 'GenericContribute' permission to perform this action."
            : 'Fixture failure for this push',
      },
      status,
    )
  }
  const input = body as {
    refUpdates?: { name?: string; oldObjectId?: string }[]
    commits?: {
      comment?: string
      changes?: {
        changeType?: string
        item?: { path?: string }
        newContent?: { content?: string; contentType?: string }
      }[]
    }[]
  }
  const update = input.refUpdates?.[0]
  const change = input.commits?.[0]?.changes?.[0]
  const name = `refs/heads/${FIXTURE.sourceBranch}`
  if (
    input.refUpdates?.length !== 1 ||
    update?.name !== name ||
    input.commits?.length !== 1 ||
    input.commits[0]?.changes?.length !== 1 ||
    change?.changeType !== 'edit' ||
    change.newContent?.contentType !== 'base64Encoded' ||
    typeof change.newContent.content !== 'string' ||
    typeof change.item?.path !== 'string'
  ) {
    return json({ message: 'Fixture: malformed push' }, 400)
  }
  if (mock.scenario.pushRace) mock.scenario.branchHead = 'e'.repeat(40)
  if (update.oldObjectId !== branchHead(mock)) {
    return json(
      {
        message: `TF401028: The reference '${name}' has already been updated by another client, so you cannot update it. Please try again.`,
      },
      409,
    )
  }
  pushCounter++
  const commitId = `${'d'.repeat(38)}${String(pushCounter % 100).padStart(2, '0')}`
  mock.scenario.branchHead = commitId
  mock.state.files[`${commitId}:${change.item.path}`] = Buffer.from(
    change.newContent.content,
    'base64',
  ).toString('utf8')
  return json(
    {
      pushId: 900 + pushCounter,
      commits: [{ commitId, comment: input.commits[0]?.comment ?? '' }],
      refUpdates: [{ name, oldObjectId: update.oldObjectId, newObjectId: commitId }],
    },
    201,
  )
}

function isWorkItemsBatch(url: URL): boolean {
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)
  return (
    url.host === 'dev.azure.com' &&
    segments.length === 4 &&
    EXPECTED_AUTHORIZATION[segments[0] ?? ''] !== undefined &&
    segments.slice(1).join('/') === '_apis/wit/workitemsbatch'
  )
}

function workItemsBatchAnswer(mock: AzureDevOpsMock, body: unknown): Answer {
  const failure = mock.scenario.workItemsBatchFailure
  if (failure === 'forbidden') {
    return json(
      { message: 'TF237111: The current user does not have permissions to read work items.' },
      403,
    )
  }
  if (failure !== null) {
    return {
      ...json({ message: 'TF400813: The user is not authorized to access this resource.' }, 401),
      noCors: failure === 'unauthorized-no-cors',
    }
  }
  const ids = (body as { ids?: number[] } | null)?.ids ?? []
  return json(workItemsBatch(ids))
}

/** An attachment of the small pull request: `…/pullRequests/1234/attachments/{name}`. */
function attachmentNameOf(url: URL): string | null {
  const tail = pullRequestTail(url)
  return tail !== null && tail.length === 2 && tail[0] === 'attachments' ? (tail[1] ?? null) : null
}

/** A 1×1 image to serve as an attachment. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

/** The URL Azure DevOps answers for an attachment (with the project's id, as it does). */
export function attachmentUrl(name: string): string {
  return `https://dev.azure.com/${FIXTURE.organization}/${FIXTURE_PROJECT_ID}/_apis/git/repositories/${REPOSITORY_ID}/pullRequests/${FIXTURE.pullRequestId}/attachments/${encodeURIComponent(name)}`
}

const FIXTURE_PROJECT_ID = '00000000-0000-4000-8000-0000000000d1'

async function attachmentAnswer(
  mock: AzureDevOpsMock,
  method: string,
  name: string,
  upload: () => { body: Buffer | null; contentType: string | null },
): Promise<Answer | null> {
  if (mock.scenario.attachmentDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, mock.scenario.attachmentDelayMs))
  }
  if (method === 'GET') {
    const bytes = mock.state.attachmentFiles[name]
    if (bytes === undefined) return json({ message: 'attachment not found' }, 404)
    return { status: 200, contentType: 'application/octet-stream', body: bytes }
  }
  if (method !== 'POST') return null
  const { body, contentType } = upload()
  mock.attachments.push({ name, contentType, bytes: body?.length ?? 0 })
  const failure = mock.scenario.failAttachments
  if (failure !== null && failure.times > 0) {
    failure.times--
    return json({ message: 'TF401027: You need the Git Contribute permission.' }, failure.status)
  }
  mock.state.attachmentFiles[name] = body ?? Buffer.alloc(0)
  return json({ id: mock.attachments.length, displayName: name, url: attachmentUrl(name) }, 201)
}

/** `{org}/{project}/_apis/git/repositories/{repo}/pullRequests/1234/...`: the part after the id. */
function pullRequestTail(url: URL): string[] | null {
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)
  const index = segments.indexOf('pullRequests')
  if (
    url.host !== 'dev.azure.com' ||
    index !== 6 ||
    segments[5] !== REPOSITORY_ID ||
    segments[index + 1] !== String(FIXTURE.pullRequestId)
  ) {
    return null
  }
  return segments.slice(index + 2)
}

const now = () => new Date().toISOString()

function write(mock: AzureDevOpsMock, method: string, url: URL, body: unknown): Answer | null {
  if (method === 'POST' && isPush(url)) return push(mock, url, body)
  const tail = pullRequestTail(url)
  if (tail === null) return null
  mock.writes.push({ method, path: `/${tail.join('/')}`, url: url.href, body })
  if (mock.scenario.failWrites !== null && mock.scenario.failWrites.times > 0) {
    const { status } = mock.scenario.failWrites
    mock.scenario.failWrites.times--
    const message =
      status === 403
        ? "TF401027: You need the Git 'PullRequestContribute' permission to perform this action."
        : 'Fixture failure for this write'
    return json({ message }, status)
  }
  const input = (body ?? {}) as Record<string, unknown>
  const threads = mock.state.threads
  const findThread = (id: string | undefined) => threads.find((thread) => String(thread.id) === id)
  const commentsOf = (thread: Record<string, unknown>) =>
    thread.comments as Record<string, unknown>[]

  // POST threads
  if (method === 'POST' && tail.length === 1 && tail[0] === 'threads') {
    const id = Math.max(200, ...threads.map((thread) => Number(thread.id))) + 1
    const first = (input.comments as Record<string, unknown>[] | undefined)?.[0] ?? {}
    const thread: Record<string, unknown> = {
      id,
      status: STATUS_NAMES[Number(input.status ?? 1)] ?? 'unknown',
      publishedDate: now(),
      lastUpdatedDate: now(),
      comments: [
        {
          id: 1,
          parentCommentId: 0,
          author: FIXTURE_USER,
          content: first.content,
          publishedDate: now(),
          lastUpdatedDate: now(),
          commentType: 'text',
          usersLiked: [],
        },
      ],
      threadContext: input.threadContext ?? null,
      pullRequestThreadContext: input.pullRequestThreadContext ?? null,
      properties: {},
      isDeleted: false,
    }
    threads.push(thread)
    return json(thread)
  }
  // PATCH conflicts/{id}: a resolution (Plan 013)
  if (method === 'PATCH' && tail.length === 2 && tail[0] === 'conflicts') {
    return resolveConflictAnswer(mock, url, Number(tail[1]), input)
  }
  // PATCH threads/{id}
  if (method === 'PATCH' && tail.length === 2 && tail[0] === 'threads') {
    const thread = findThread(tail[1])
    if (thread === undefined) return json({ message: 'thread not found' }, 404)
    thread.status = STATUS_NAMES[Number(input.status)] ?? 'unknown'
    thread.lastUpdatedDate = now()
    return json(thread)
  }
  // POST threads/{id}/comments
  if (method === 'POST' && tail.length === 3 && tail[0] === 'threads' && tail[2] === 'comments') {
    const thread = findThread(tail[1])
    if (thread === undefined) return json({ message: 'thread not found' }, 404)
    const comments = commentsOf(thread)
    const comment = {
      id: Math.max(0, ...comments.map((entry) => Number(entry.id))) + 1,
      parentCommentId: input.parentCommentId ?? 1,
      author: FIXTURE_USER,
      content: input.content,
      publishedDate: now(),
      lastUpdatedDate: now(),
      commentType: 'text',
      usersLiked: [],
    }
    comments.push(comment)
    thread.lastUpdatedDate = now()
    return json(comment)
  }
  // PATCH / DELETE threads/{id}/comments/{commentId}
  if (tail.length === 4 && tail[0] === 'threads' && tail[2] === 'comments') {
    const thread = findThread(tail[1])
    const comment =
      thread === undefined
        ? undefined
        : commentsOf(thread).find((entry) => String(entry.id) === tail[3])
    if (thread === undefined || comment === undefined) return json({ message: 'not found' }, 404)
    if (method === 'PATCH') {
      comment.content = input.content
      comment.lastUpdatedDate = now()
      return json(comment)
    }
    if (method === 'DELETE') {
      comment.isDeleted = true
      if (commentsOf(thread).every((entry) => entry.isDeleted === true)) thread.isDeleted = true
      return { status: 200, contentType: 'text/plain', body: '' }
    }
  }
  // PATCH the pull request itself: complete, auto-complete, abandon, reactivate.
  if (method === 'PATCH' && tail.length === 0) {
    const state = mock.state.pullRequest
    const current = smallPullRequest(mock)
    if (input.status === 'completed') {
      const sent = (input.lastMergeSourceCommit as { commitId?: string } | undefined)?.commitId
      const head = (current.lastMergeSourceCommit as { commitId: string }).commitId
      if (sent !== head) {
        return json(
          {
            message:
              'TF401181: The pull request cannot be completed because the source branch was updated.',
          },
          409,
        )
      }
      state.completionOptions = input.completionOptions
      if (mock.scenario.completion === 'immediate') {
        state.status = 'completed'
        state.closedDate = now()
      } else {
        state.mergeStatus = 'queued'
        state.completing = true
      }
    } else if (input.status === 'abandoned' || input.status === 'active') {
      state.status = input.status
      mock.scenario.pullRequestStatus = input.status
    }
    // Plan 020: title, description, draft.
    if (typeof input.title === 'string') {
      state.title = input.title
      renameInInbox(mock, input.title)
    }
    if (typeof input.description === 'string') state.description = input.description
    if (typeof input.isDraft === 'boolean') {
      state.isDraft = input.isDraft
      // "Marking a PR as draft removes all existing votes."
      if (input.isDraft) for (const reviewer of mock.state.reviewers) reviewer.vote = 0
    }
    if (input.autoCompleteSetBy !== undefined) {
      const id = (input.autoCompleteSetBy as { id: string }).id
      state.autoCompleteSetBy =
        id === '00000000-0000-0000-0000-000000000000'
          ? null
          : { id, displayName: id === FIXTURE_USER.id ? FIXTURE_USER.displayName : 'Someone' }
      if (input.completionOptions !== undefined) state.completionOptions = input.completionOptions
    }
    const { completing: _completing, ...visible } = smallPullRequest(mock)
    return json(visible)
  }
  // POST labels; DELETE labels/{name} (Plan 020)
  if (tail[0] === 'labels') return labelWrite(mock, method, tail, input)
  // PUT reviewers/{id}
  if (method === 'PUT' && tail.length === 2 && tail[0] === 'reviewers') {
    const id = tail[1] ?? ''
    let reviewer = mock.state.reviewers.find((entry) => entry.id === id)
    if (reviewer === undefined) {
      reviewer =
        id === FIXTURE_USER.id
          ? { ...FIXTURE_USER, isRequired: false, hasDeclined: false, isFlagged: false }
          : { id, displayName: 'Unknown', isRequired: false }
      mock.state.reviewers.push(reviewer)
    }
    reviewer.vote = input.vote
    return json(reviewer)
  }
  return null
}

const CONTENT_MERGE_TYPES = new Set(['takeSourceContent', 'takeTargetContent', 'userMerged'])
const PICK_ACTIONS = new Set(['pickSourceAction', 'pickTargetAction'])
const RENAME_ACTIONS = new Set(['keepSourcePath', 'keepTargetPath', 'keepBothFiles'])

/** Stores a resolution the way the service would; the last one starts a new merge. */
function resolveConflictAnswer(
  mock: AzureDevOpsMock,
  url: URL,
  conflictId: number,
  input: Record<string, unknown>,
): Answer {
  if (url.searchParams.get('api-version') !== '7.1-preview.1') {
    return json({ message: 'Fixture: wrong api-version' }, 400)
  }
  if (mock.scenario.refuseResolutionsWithoutCors) {
    return { status: 401, contentType: 'text/plain', body: '', noCors: true }
  }
  const conflict = mock.state.conflicts.find((entry) => entry.conflictId === conflictId)
  if (conflict === undefined) return json({ message: 'Fixture: conflict not found' }, 404)
  const resolution = (input.resolution ?? {}) as Record<string, unknown>
  const type = conflict.conflictType
  const content = type === 'editEdit' || type === 'addAdd'
  const pick = type === 'editDelete' || type === 'deleteEdit'
  const valid =
    input.conflictId === conflictId &&
    input.conflictType === type &&
    ((content &&
      CONTENT_MERGE_TYPES.has(String(resolution.mergeType)) &&
      (resolution.mergeType !== 'userMerged' ||
        typeof resolution.userMergedContent === 'string')) ||
      (pick && PICK_ACTIONS.has(String(resolution.action))) ||
      (type === 'rename1to2' &&
        RENAME_ACTIONS.has(String(resolution.action)) &&
        CONTENT_MERGE_TYPES.has(String(resolution.mergeType))))
  if (!valid) return json({ message: 'Fixture: malformed resolution' }, 400)
  // Like the service: without `resolutionStatus: 'resolved'` the choice is stored, unresolved.
  if (input.resolutionStatus !== 'resolved') return json({ ...conflict, resolution })
  Object.assign(conflict, {
    resolution,
    resolutionStatus: 'resolved',
    resolutionError: 'none',
    resolvedBy: FIXTURE_USER,
    resolvedDate: now(),
  })
  if (mock.state.conflicts.every((entry) => entry.resolutionStatus === 'resolved')) {
    mock.state.pullRequest.mergeStatus = 'queued'
    mock.state.pullRequest.remerging = true
    mock.state.pullRequest.remergeReads = 0
  }
  return json(conflict)
}

// --- Plan 020: labels, work item links, WIQL ------------------------------------------

/** Someone else edits the small pull request (the inbox shows the title too). */
function editElsewhere(mock: AzureDevOpsMock, change: { title?: string; description?: string }) {
  if (change.title !== undefined) {
    mock.state.pullRequest.title = change.title
    renameInInbox(mock, change.title)
  }
  if (change.description !== undefined) mock.state.pullRequest.description = change.description
}

function renameInInbox(mock: AzureDevOpsMock, title: string) {
  for (const entry of mock.state.inbox[FIXTURE.organization] ?? []) {
    if (entry.pullRequestId === FIXTURE.pullRequestId) entry.title = title
  }
}

type RawLabel = { id: string; name: string; active: boolean }

function labelWrite(
  mock: AzureDevOpsMock,
  method: string,
  tail: string[],
  input: Record<string, unknown>,
): Answer | null {
  const labels = structuredClone(smallPullRequest(mock).labels as RawLabel[])
  const same = (label: RawLabel, name: string) => label.name.toLowerCase() === name.toLowerCase()
  if (method === 'POST' && tail.length === 1) {
    const name = String(input.name ?? '').trim()
    if (name.length === 0) return json({ message: 'Fixture: a label needs a name' }, 400)
    let label = labels.find((entry) => same(entry, name))
    if (label === undefined) {
      label = { id: `label-${labels.length + 1}`, name, active: true }
      labels.push(label)
    } else label.active = true
    mock.state.pullRequest.labels = labels
    return json({ ...label, url: 'https://dev.azure.com/fixture-org/_apis/label' })
  }
  if (method === 'DELETE' && tail.length === 2) {
    const name = tail[1] ?? ''
    const label = labels.find((entry) => entry.active && same(entry, name))
    if (label === undefined) return json({ message: 'Fixture: label not found' }, 404)
    mock.state.pullRequest.labels = labels.filter((entry) => entry !== label)
    return { status: 204, contentType: 'text/plain', body: '' }
  }
  return null
}

/** `{org}/_apis/wit/workitems/{id}` (organization level): the id; null otherwise. */
function workItemIdOf(url: URL): number | null {
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)
  if (
    url.host !== 'dev.azure.com' ||
    segments.length !== 5 ||
    segments[0] !== FIXTURE.organization ||
    segments.slice(1, 4).join('/').toLowerCase() !== '_apis/wit/workitems'
  ) {
    return null
  }
  const id = Number(segments[4])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** `{org}/{project}/_apis/wit/wiql`. */
function isWiql(url: URL): boolean {
  const segments = url.pathname.split('/').slice(1).map(decodeURIComponent)
  return (
    url.host === 'dev.azure.com' &&
    segments.length === 5 &&
    segments[0] === FIXTURE.organization &&
    segments[1] === FIXTURE.project &&
    segments.slice(2).join('/') === '_apis/wit/wiql'
  )
}

const PULL_REQUEST_LINK = `vstfs:///Git/PullRequestId/${FIXTURE_PROJECT_ID}%2F${REPOSITORY_ID}%2F${FIXTURE.pullRequestId}`
const isThisPullRequest = (url: unknown) =>
  typeof url === 'string' &&
  url.replace(/%2f/gi, '/').toLowerCase() === PULL_REQUEST_LINK.replace(/%2f/gi, '/').toLowerCase()

/** A work item's relations: a parent, and the link to the small pull request when linked. */
function relationsOf(mock: AzureDevOpsMock, id: number) {
  const relations: { rel: string; url: string; attributes: Record<string, unknown> }[] = [
    {
      rel: 'System.LinkTypes.Hierarchy-Reverse',
      url: 'https://dev.azure.com/fixture-org/_apis/wit/workItems/4000',
      attributes: { isLocked: false, name: 'Parent' },
    },
  ]
  if (mock.state.workItemLinks.includes(id)) {
    relations.push({
      rel: 'ArtifactLink',
      url: PULL_REQUEST_LINK,
      attributes: { name: 'Pull Request' },
    })
  }
  return relations
}

const revisionOf = (mock: AzureDevOpsMock, id: number) => mock.state.workItemRevisions[id] ?? 3

function workItemFailure(mock: AzureDevOpsMock): Answer | null {
  const failure = mock.scenario.workItemWriteFailure
  if (failure === 'forbidden') {
    return json({ message: 'TF237111: You do not have permission to save this work item.' }, 403)
  }
  if (failure === 'unauthorized-no-cors') {
    return { status: 401, contentType: 'text/plain', body: '', noCors: true }
  }
  return null
}

function workItemAnswer(mock: AzureDevOpsMock, id: number, url: URL): Answer {
  const failure = workItemFailure(mock)
  if (failure !== null) return failure
  const known = [...WORK_ITEM_IDS, ...Object.keys(UNLINKED_WORK_ITEMS).map(Number)]
  if (!known.includes(id))
    return json({ message: `TF401232: Work item ${id} does not exist.` }, 404)
  const relations =
    url.searchParams.get('$expand') === 'relations' ? relationsOf(mock, id) : undefined
  return json({
    id,
    rev: revisionOf(mock, id),
    fields: {},
    ...(relations === undefined ? {} : { relations }),
  })
}

function workItemWrite(mock: AzureDevOpsMock, record: WorkItemRequest): Answer | null {
  if (record.method !== 'PATCH') return null
  mock.workItemWrites.push(record)
  const failure = workItemFailure(mock)
  if (failure !== null) return failure
  const id = workItemIdOf(new URL(record.url)) ?? 0
  if (record.contentType !== 'application/json-patch+json') {
    return json({ message: 'Fixture: a work item update needs application/json-patch+json' }, 415)
  }
  const operations = (Array.isArray(record.body) ? record.body : []) as {
    op?: string
    path?: string
    value?: unknown
  }[]
  const relations = relationsOf(mock, id)
  for (const operation of operations) {
    if (operation.op === 'test' && operation.path === '/rev') {
      if (operation.value !== revisionOf(mock, id)) {
        return json({ message: 'TF26071: This work item has been changed by someone else.' }, 400)
      }
    } else if (operation.op === 'add' && operation.path === '/relations/-') {
      const value = (operation.value ?? {}) as { rel?: string; url?: unknown }
      if (value.rel !== 'ArtifactLink' || !isThisPullRequest(value.url)) {
        return json({ message: 'Fixture: unexpected relation' }, 400)
      }
      if (mock.state.workItemLinks.includes(id)) {
        return json({ message: 'TF201035: The relation already exists.' }, 400)
      }
      mock.state.workItemLinks.push(id)
    } else if (operation.op === 'remove' && operation.path?.startsWith('/relations/') === true) {
      const removed = relations[Number(operation.path.slice('/relations/'.length))]
      if (removed === undefined) return json({ message: 'Fixture: no such relation' }, 400)
      if (!isThisPullRequest(removed.url)) {
        return json({ message: 'Fixture: removed the wrong relation' }, 400)
      }
      mock.state.workItemLinks = mock.state.workItemLinks.filter((linked) => linked !== id)
    } else {
      return json({ message: 'Fixture: unexpected operation' }, 400)
    }
  }
  mock.state.workItemRevisions[id] = revisionOf(mock, id) + 1
  return json({ id, rev: revisionOf(mock, id) })
}

function wiqlAnswer(mock: AzureDevOpsMock, record: WorkItemRequest): Answer {
  mock.wiql.push(record)
  const query = String((record.body as { query?: unknown } | undefined)?.query ?? '')
  const top = Number(new URL(record.url).searchParams.get('$top') ?? '200')
  let ids: number[]
  const contains = /CONTAINS '((?:[^']|'')*)'/.exec(query)
  if (query.includes('[System.AssignedTo] = @Me')) {
    ids = mock.scenario.wiqlIds
  } else if (contains !== null) {
    const text = (contains[1] ?? '').replaceAll("''", "'").toLowerCase()
    const titles: Record<number, string> = {
      4101: 'Retry failed requests with backoff',
      4102: 'Client gives up after one attempt',
      ...Object.fromEntries(
        Object.entries(UNLINKED_WORK_ITEMS).map(([id, item]) => [id, item.title]),
      ),
    }
    ids = Object.entries(titles)
      .filter(([, title]) => title.toLowerCase().includes(text))
      .map(([id]) => Number(id))
  } else {
    return json({ message: 'Fixture: unexpected WIQL' }, 400)
  }
  return json({
    queryType: 'flat',
    workItems: ids.slice(0, top).map((id) => ({
      id,
      url: `https://dev.azure.com/fixture-org/_apis/wit/workItems/${id}`,
    })),
  })
}
