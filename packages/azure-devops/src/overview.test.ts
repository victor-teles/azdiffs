import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { getCommit, listCommitChanges, listPullRequestCommits } from './commits.ts'
import { AzureDevOpsError } from './errors.ts'
import { listPolicyEvaluations, pullRequestArtifactId } from './policy.ts'
import { listPullRequestStatuses } from './statuses.ts'
import { listThreads } from './threads.ts'
import { getWorkItems, listPullRequestWorkItems } from './work-items.ts'

// Hand-written fixtures: no real organization, person, or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const PROJECT_ID = '00000000-0000-4000-8000-0000000000d1'
const SCOPE = { project: 'Big Project', repositoryId: REPO, pullRequestId: 7 }
const REPO_URL = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}`

interface Call {
  method: string
  url: string
  body: unknown
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })
}

function fake(answer: (call: Call, index: number) => Response) {
  const calls: Call[] = []
  const fetch: FetchLike = async (input, init) => {
    const call = {
      method: init.method ?? 'GET',
      url: String(input),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return answer(call, calls.length - 1)
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {}, random: () => 0.5 },
  })
  return { client, calls }
}

describe('policy evaluations', () => {
  test('sends the preview api-version and the encoded artifact id', async () => {
    const { client, calls } = fake(() => json({ count: 0, value: [] }))
    await listPolicyEvaluations(client, {
      project: 'Big Project',
      projectId: PROJECT_ID,
      pullRequestId: 7,
    })
    expect(calls[0]?.url).toBe(
      `https://dev.azure.com/contoso/Big%20Project/_apis/policy/evaluations?artifactId=${encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${PROJECT_ID}/7`)}&api-version=7.1-preview.1`,
    )
    expect(calls[0]?.url).toContain('artifactId=vstfs%3A%2F%2F%2FCodeReview%2FCodeReviewId%2F')
    expect(pullRequestArtifactId(PROJECT_ID, 7)).toBe(
      `vstfs:///CodeReview/CodeReviewId/${PROJECT_ID}/7`,
    )
  })

  test('parses configuration, settings and context; unknown statuses and odd items survive', async () => {
    const { client } = fake(() =>
      json({
        count: 3,
        value: [
          {
            evaluationId: 'e1',
            status: 'running',
            configuration: {
              id: 4,
              isBlocking: true,
              isEnabled: true,
              type: { id: 't-build', displayName: 'Build' },
              settings: { buildDefinitionId: 12, displayName: 'CI build' },
            },
            context: { buildId: 88, isExpired: false },
            startedDate: '2026-11-21T10:00:00Z',
          },
          { evaluationId: 'e2', status: 'somethingNew', configuration: {} },
          { evaluationId: 'e3', configuration: 'not an object' },
        ],
      }),
    )
    const evaluations = await listPolicyEvaluations(client, {
      project: 'Big Project',
      projectId: PROJECT_ID,
      pullRequestId: 7,
    })
    expect(evaluations).toHaveLength(2)
    expect(evaluations[0]).toEqual({
      evaluationId: 'e1',
      status: 'running',
      configuration: {
        id: 4,
        isBlocking: true,
        isEnabled: true,
        isDeleted: false,
        type: { id: 't-build', displayName: 'Build' },
        settings: { buildDefinitionId: 12, displayName: 'CI build' },
      },
      context: { buildId: 88, isExpired: false },
      startedDate: '2026-11-21T10:00:00.000Z',
      completedDate: null,
    })
    expect(evaluations[1]?.status).toBe('unknown')
    expect(evaluations[1]?.configuration.isBlocking).toBe(false)
  })
})

describe('pull request statuses', () => {
  test('reads state, context, target url and iteration', async () => {
    const { client, calls } = fake(() =>
      json({
        value: [
          {
            id: 3,
            state: 'failed',
            description: 'Lint failed',
            context: { name: 'lint', genre: 'ci' },
            targetUrl: 'https://ci.example.test/runs/3',
            iterationId: 2,
          },
          { id: 4, state: 'brandNew', context: { name: 'x' } },
        ],
      }),
    )
    const statuses = await listPullRequestStatuses(client, SCOPE)
    expect(calls[0]?.url).toBe(`${REPO_URL}/pullRequests/7/statuses?api-version=7.1`)
    expect(statuses[0]).toEqual({
      id: 3,
      state: 'failed',
      description: 'Lint failed',
      context: { name: 'lint', genre: 'ci' },
      targetUrl: 'https://ci.example.test/runs/3',
      iterationId: 2,
      creationDate: null,
      updatedDate: null,
    })
    expect(statuses[1]?.state).toBe('notSet')
    expect(statuses[1]?.context).toEqual({ name: 'x', genre: '' })
  })
})

describe('commits', () => {
  test('a page of pull request commits; the next token comes from the response header', async () => {
    const { client, calls } = fake((_call, index) =>
      index === 0
        ? json(
            {
              count: 1,
              value: [
                {
                  commitId: 'a'.repeat(40),
                  comment: 'Add retry\n\nLonger body',
                  author: {
                    name: 'Lin Author',
                    email: 'lin@example.test',
                    date: '2026-11-21T10:00:00Z',
                  },
                },
              ],
            },
            200,
            { 'X-MS-ContinuationToken': 'next-page-token' },
          )
        : json({ count: 0, value: [] }),
    )
    const first = await listPullRequestCommits(client, { ...SCOPE, top: 1 })
    expect(calls[0]?.url).toBe(`${REPO_URL}/pullRequests/7/commits?$top=1&api-version=7.1`)
    expect(first.continuationToken).toBe('next-page-token')
    expect(first.commits[0]).toEqual({
      commitId: 'a'.repeat(40),
      comment: 'Add retry\n\nLonger body',
      commentTruncated: false,
      author: { name: 'Lin Author', email: 'lin@example.test', date: '2026-11-21T10:00:00.000Z' },
      committer: null,
    })
    const second = await listPullRequestCommits(client, {
      ...SCOPE,
      top: 1,
      continuationToken: first.continuationToken,
    })
    expect(calls[1]?.url).toBe(
      `${REPO_URL}/pullRequests/7/commits?$top=1&continuationToken=next-page-token&api-version=7.1`,
    )
    expect(second.continuationToken).toBeNull()
  })

  test('getCommit reads parents; a root commit has none', async () => {
    const { client, calls } = fake((_call, index) =>
      json(
        index === 0
          ? { commitId: 'b'.repeat(40), parents: ['a'.repeat(40)], comment: 'x' }
          : { commitId: 'c'.repeat(40), comment: 'root' },
      ),
    )
    const commit = await getCommit(client, { ...SCOPE, commitId: 'b'.repeat(40) })
    expect(calls[0]?.url).toBe(`${REPO_URL}/commits/${'b'.repeat(40)}?api-version=7.1`)
    expect(commit.parents).toEqual(['a'.repeat(40)])
    expect((await getCommit(client, { ...SCOPE, commitId: 'c'.repeat(40) })).parents).toEqual([])
  })

  test('commit changes page with top/skip; folders and submodules are left out', async () => {
    const blob = (path: string, objectId: string) => ({
      changeType: 'edit',
      item: { gitObjectType: 'blob', path, objectId, originalObjectId: `${objectId}-old` },
    })
    const { client, calls } = fake((_call, index) =>
      json(
        index === 0
          ? {
              changeCounts: { Edit: 3 },
              changes: [
                blob('/a.ts', 'o1'),
                {
                  changeType: 'add',
                  item: { gitObjectType: 'tree', path: '/dir', isFolder: true },
                },
              ],
            }
          : {
              changes: [
                {
                  changeType: 'add',
                  item: { gitObjectType: 'commit', path: '/sub', objectId: 's' },
                },
              ],
            },
      ),
    )
    const changes = await listCommitChanges(client, { ...SCOPE, commitId: 'd'.repeat(40), top: 2 })
    expect(calls.map((call) => call.url)).toEqual([
      `${REPO_URL}/commits/${'d'.repeat(40)}/changes?top=2&api-version=7.1`,
      `${REPO_URL}/commits/${'d'.repeat(40)}/changes?top=2&skip=2&api-version=7.1`,
    ])
    expect(changes).toEqual([
      {
        changeTrackingId: 0,
        changeId: 0,
        changeType: 'edit',
        path: '/a.ts',
        originalPath: null,
        objectId: 'o1',
        originalObjectId: 'o1-old',
      },
    ])
  })
})

describe('work items', () => {
  test('linked ids are read as numbers, without duplicates', async () => {
    const { client, calls } = fake(() =>
      json({ count: 3, value: [{ id: '12', url: 'u' }, { id: 7 }, { id: '12' }] }),
    )
    expect(await listPullRequestWorkItems(client, SCOPE)).toEqual([{ id: 12 }, { id: 7 }])
    expect(calls[0]?.url).toBe(`${REPO_URL}/pullRequests/7/workitems?api-version=7.1`)
  })

  test('the batch request: organization level, fields, omit policy, 200 ids per call', async () => {
    const ids = Array.from({ length: 201 }, (_, index) => index + 1)
    const { client, calls } = fake((_call, index) =>
      json({
        count: 2,
        value:
          index === 0
            ? [
                {
                  id: 1,
                  fields: {
                    'System.Title': 'Fix it',
                    'System.State': 'Active',
                    'System.WorkItemType': 'Bug',
                  },
                },
                null,
              ]
            : [{ id: 201, fields: {} }],
      }),
    )
    const items = await getWorkItems(client, { ids })
    expect(calls).toHaveLength(2)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/_apis/wit/workitemsbatch?api-version=7.1',
    )
    expect(calls[0]?.body).toEqual({
      ids: ids.slice(0, 200),
      fields: ['System.Title', 'System.State', 'System.WorkItemType'],
      errorPolicy: 'omit',
    })
    expect(calls[1]?.body).toMatchObject({ ids: [201] })
    expect(items).toEqual([
      { id: 1, title: 'Fix it', type: 'Bug', state: 'Active' },
      { id: 201, title: '', type: '', state: '' },
    ])
  })

  test('forbidden is reported as such and the POST is sent once', async () => {
    const { client, calls } = fake(() => json({ message: 'TF401019: no access' }, 403))
    const failure = await getWorkItems(client, { ids: [1] }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(AzureDevOpsError)
    expect((failure as AzureDevOpsError).kind).toBe('forbidden')
    expect(calls).toHaveLength(1)
  })
})

describe('thread type', () => {
  test('system threads carry their CodeReviewThreadType property', async () => {
    const { client } = fake(() =>
      json({
        value: [
          {
            id: 1,
            comments: [{ id: 1, content: 'Ada voted 10', commentType: 'system' }],
            properties: { CodeReviewThreadType: { $type: 'System.String', $value: 'VoteUpdate' } },
          },
          { id: 2, comments: [{ id: 1, content: 'hi' }] },
          {
            id: 3,
            comments: [{ id: 1, content: 'Ada voted -5', commentType: 'system' }],
            properties: {
              CodeReviewThreadType: { $value: 'VoteUpdate' },
              CodeReviewVoteResult: { $type: 'System.Int32', $value: '-5' },
            },
          },
          {
            id: 4,
            comments: [{ id: 1, content: 'x', commentType: 'system' }],
            properties: { CodeReviewVoteResult: { $value: 10 } },
          },
          {
            id: 5,
            comments: [{ id: 1, content: 'x', commentType: 'system' }],
            properties: { CodeReviewVoteResult: { $value: 'ten' } },
          },
        ],
      }),
    )
    const threads = await listThreads(client, SCOPE)
    expect(threads[0]?.threadType).toBe('VoteUpdate')
    expect(threads[1]?.threadType).toBeUndefined()
    expect(threads[0]?.voteResult).toBeUndefined()
    expect(threads[2]?.voteResult).toBe(-5)
    expect(threads[3]?.voteResult).toBe(10)
    expect(threads[4]?.voteResult).toBeUndefined()
  })
})
