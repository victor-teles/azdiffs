import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import {
  buildCompletionOptions,
  defaultMergeCommitMessage,
  MERGE_STRATEGIES,
  strategyTakesCommitMessage,
} from './completion.ts'
import { AzureDevOpsError } from './errors.ts'
import {
  abandonPullRequest,
  cancelAutoComplete,
  completePullRequest,
  EMPTY_IDENTITY_ID,
  getPullRequest,
  listPullRequestsByCreator,
  reactivatePullRequest,
  setAutoComplete,
} from './pull-requests.ts'
import { toCreatedByMe } from './review-queue.ts'

// Hand-written fixtures: no real organization, person, or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const SCOPE = { project: 'Big Project', repositoryId: REPO, pullRequestId: 7 }
const PR_URL = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}/pullRequests/7?api-version=7.1`
const ME = '11111111-2222-3333-4444-555555555555'
const SHA = 'ab'.repeat(20)
const FORBIDDEN_KEYS = ['bypassPolicy', 'bypassReason', 'squashMerge', 'triggeredByAutoComplete']

function rawPullRequest(extra: Record<string, unknown> = {}) {
  return {
    pullRequestId: 7,
    title: 'Fixture pull request',
    status: 'active',
    createdBy: { id: ME, displayName: 'Ada Example' },
    creationDate: '2026-11-20T10:00:00Z',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    repository: { id: REPO, name: 'api', project: { id: 'pid', name: 'Big Project' } },
    ...extra,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

interface Call {
  method: string
  url: string
  body: unknown
}

function fake(answer: (call: Call) => Response) {
  const calls: Call[] = []
  const fetch: FetchLike = async (input, init) => {
    const call = {
      method: init.method ?? 'GET',
      url: String(input),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return answer(call)
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {}, random: () => 0.5 },
  })
  return { client, calls }
}

const CHOICES = {
  mergeStrategy: 'squash',
  deleteSourceBranch: true,
  transitionWorkItems: false,
  mergeCommitMessage: '  Merged PR 7: Fixture  ',
} as const

describe('buildCompletionOptions', () => {
  test('a commit message only for merge and squash, trimmed; empty means none', () => {
    for (const strategy of MERGE_STRATEGIES) {
      const body = buildCompletionOptions({ ...CHOICES, mergeStrategy: strategy })
      expect('mergeCommitMessage' in body).toBe(strategyTakesCommitMessage(strategy))
      if (strategyTakesCommitMessage(strategy)) {
        expect(body.mergeCommitMessage).toBe('Merged PR 7: Fixture')
      }
    }
    expect(
      buildCompletionOptions({
        ...CHOICES,
        mergeStrategy: 'noFastForward',
        mergeCommitMessage: ' ',
      }),
    ).toEqual({
      mergeStrategy: 'noFastForward',
      deleteSourceBranch: true,
      transitionWorkItems: false,
    })
    expect(strategyTakesCommitMessage('rebase')).toBe(false)
    expect(strategyTakesCommitMessage('rebaseMerge')).toBe(false)
  })

  test('forbidden keys are never present, even when smuggled into the choices', () => {
    const smuggled = {
      ...CHOICES,
      bypassPolicy: true,
      bypassReason: 'because',
      squashMerge: true,
      triggeredByAutoComplete: true,
    }
    const body = buildCompletionOptions(smuggled)
    for (const key of FORBIDDEN_KEYS) expect(key in body).toBe(false)
    expect(Object.keys(body).sort()).toEqual([
      'deleteSourceBranch',
      'mergeCommitMessage',
      'mergeStrategy',
      'transitionWorkItems',
    ])
  })

  test('an unknown strategy is refused', () => {
    expect(() =>
      buildCompletionOptions({ ...CHOICES, mergeStrategy: 'squashMerge' as 'squash' }),
    ).toThrow(TypeError)
  })

  test('the default message', () => {
    expect(defaultMergeCommitMessage(7, 'Add retry')).toBe('Merged PR 7: Add retry')
  })
})

describe('intent-level updates', () => {
  test('complete: one PATCH with status, the given commit and the built options', async () => {
    const { client, calls } = fake(() => json(rawPullRequest({ mergeStatus: 'queued' })))
    const answer = await completePullRequest(client, {
      ...SCOPE,
      lastMergeSourceCommit: SHA,
      options: CHOICES,
    })
    expect(calls).toEqual([
      {
        method: 'PATCH',
        url: PR_URL,
        body: {
          status: 'completed',
          lastMergeSourceCommit: { commitId: SHA },
          completionOptions: {
            mergeStrategy: 'squash',
            deleteSourceBranch: true,
            transitionWorkItems: false,
            mergeCommitMessage: 'Merged PR 7: Fixture',
          },
        },
      },
    ])
    expect(answer?.mergeStatus).toBe('queued')
  })

  test('complete refuses a missing or short commit id without sending anything', async () => {
    const { client, calls } = fake(() => json(rawPullRequest()))
    for (const commit of ['', 'abc', 'z'.repeat(40)]) {
      await expect(
        completePullRequest(client, { ...SCOPE, lastMergeSourceCommit: commit, options: CHOICES }),
      ).rejects.toBeInstanceOf(AzureDevOpsError)
    }
    expect(calls).toEqual([])
  })

  test('set auto-complete: the current user id and the options', async () => {
    const { client, calls } = fake(() =>
      json(rawPullRequest({ autoCompleteSetBy: { id: ME, displayName: 'Ada Example' } })),
    )
    const answer = await setAutoComplete(client, {
      ...SCOPE,
      userId: ME,
      options: { ...CHOICES, mergeStrategy: 'rebase' },
    })
    expect(calls[0]?.body).toEqual({
      autoCompleteSetBy: { id: ME },
      completionOptions: {
        mergeStrategy: 'rebase',
        deleteSourceBranch: true,
        transitionWorkItems: false,
      },
    })
    expect(answer?.autoCompleteSetBy).toEqual({ id: ME, displayName: 'Ada Example' })
    await expect(
      setAutoComplete(client, { ...SCOPE, userId: EMPTY_IDENTITY_ID, options: CHOICES }),
    ).rejects.toBeInstanceOf(AzureDevOpsError)
    expect(calls).toHaveLength(1)
  })

  test('cancel auto-complete sends the empty GUID; abandon and reactivate send the status', async () => {
    const { client, calls } = fake(() => json(rawPullRequest()))
    await cancelAutoComplete(client, SCOPE)
    await abandonPullRequest(client, SCOPE)
    await reactivatePullRequest(client, SCOPE)
    expect(calls.map((call) => [call.method, call.url, call.body])).toEqual([
      ['PATCH', PR_URL, { autoCompleteSetBy: { id: '00000000-0000-0000-0000-000000000000' } }],
      ['PATCH', PR_URL, { status: 'abandoned' }],
      ['PATCH', PR_URL, { status: 'active' }],
    ])
  })

  test('no request body ever contains a forbidden key', async () => {
    const { client, calls } = fake(() => json(rawPullRequest()))
    await completePullRequest(client, { ...SCOPE, lastMergeSourceCommit: SHA, options: CHOICES })
    await setAutoComplete(client, { ...SCOPE, userId: ME, options: CHOICES })
    for (const call of calls) {
      for (const key of FORBIDDEN_KEYS) expect(JSON.stringify(call.body)).not.toContain(key)
    }
  })

  test('a refusal is mapped and never retried; an unreadable success answers null', async () => {
    const refused = fake(() => json({ message: 'TF401027: You need permission.' }, 403))
    const error = await abandonPullRequest(refused.client, SCOPE).catch((caught: unknown) => caught)
    expect(error instanceof AzureDevOpsError && error.kind).toBe('forbidden')
    expect(refused.calls).toHaveLength(1)

    const conflict = fake(() => json({ message: 'The source branch changed.' }, 409))
    const stale = await completePullRequest(conflict.client, {
      ...SCOPE,
      lastMergeSourceCommit: SHA,
      options: CHOICES,
    }).catch((caught: unknown) => caught)
    expect(stale instanceof AzureDevOpsError && stale.message).toBe('The source branch changed.')
    expect(conflict.calls).toHaveLength(1)

    const odd = fake(() => json({ id: 7 }))
    expect(await reactivatePullRequest(odd.client, SCOPE)).toBeNull()
  })
})

describe('pull request completion fields', () => {
  test('auto-complete owner, completion options and failure message are read', async () => {
    const { client } = fake(() =>
      json(
        rawPullRequest({
          autoCompleteSetBy: { id: ME, displayName: 'Ada Example' },
          completionOptions: {
            mergeStrategy: 'rebaseMerge',
            deleteSourceBranch: true,
            mergeCommitMessage: 'x',
          },
          mergeFailureMessage: '  Policy rejected  ',
        }),
      ),
    )
    const pr = await getPullRequest(client, { project: 'p', pullRequestId: 7 })
    expect(pr.autoCompleteSetBy).toEqual({ id: ME, displayName: 'Ada Example' })
    expect(pr.completionOptions).toEqual({
      mergeStrategy: 'rebaseMerge',
      deleteSourceBranch: true,
      transitionWorkItems: false,
      mergeCommitMessage: 'x',
    })
    expect(pr.mergeFailureMessage).toBe('Policy rejected')
  })

  test('the empty GUID, missing fields and unknown strategies read as not set', async () => {
    const { client } = fake(() =>
      json(
        rawPullRequest({
          autoCompleteSetBy: { id: EMPTY_IDENTITY_ID },
          completionOptions: { mergeStrategy: 'somethingNew' },
        }),
      ),
    )
    const pr = await getPullRequest(client, { project: 'p', pullRequestId: 7 })
    expect(pr.autoCompleteSetBy).toBeNull()
    expect(pr.completionOptions?.mergeStrategy).toBeNull()
    expect(pr.mergeFailureMessage).toBeNull()
    const bare = fake(() => json(rawPullRequest()))
    const plain = await getPullRequest(bare.client, { project: 'p', pullRequestId: 7 })
    expect(plain.autoCompleteSetBy).toBeNull()
    expect(plain.completionOptions).toBeNull()
  })
})

describe('created by me', () => {
  test('lists by creatorId across the organization, active only', async () => {
    const { client, calls } = fake(() => json({ value: [rawPullRequest()] }))
    const result = await listPullRequestsByCreator(client, ME)
    expect(result.scope).toBe('organization')
    expect(calls.map((call) => call.url)).toEqual([
      `https://dev.azure.com/contoso/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.creatorId=${ME}&$top=100&api-version=7.1`,
    ])
  })

  test('falls back to projects like the reviewer list when the organization path is refused', async () => {
    const { client, calls } = fake((call) => {
      if (call.url.includes('/contoso/_apis/git/pullrequests')) return json({ message: 'no' }, 404)
      if (call.url.includes('/_apis/projects')) {
        return json({ value: [{ id: 'p1', name: 'One' }] })
      }
      return json({ value: [rawPullRequest()] })
    })
    const result = await listPullRequestsByCreator(client, ME)
    expect(result.scope).toBe('projects')
    expect(result.pullRequests).toHaveLength(1)
    expect(calls.at(-1)?.url).toContain('/contoso/p1/_apis/git/pullrequests?')
    expect(calls.at(-1)?.url).toContain(`searchCriteria.creatorId=${ME}`)
  })

  test('toCreatedByMe: own only, deduplicated, newest first', async () => {
    const { client } = fake(() =>
      json({
        value: [
          rawPullRequest({ pullRequestId: 1, creationDate: '2026-11-01T00:00:00Z' }),
          rawPullRequest({ pullRequestId: 3, creationDate: '2026-11-03T00:00:00Z' }),
          rawPullRequest({ pullRequestId: 3, creationDate: '2026-11-03T00:00:00Z' }),
          rawPullRequest({
            pullRequestId: 2,
            createdBy: { id: 'someone-else', displayName: 'Other' },
          }),
          rawPullRequest({ pullRequestId: 4, creationDate: '2026-11-01T00:00:00Z' }),
        ],
      }),
    )
    const { pullRequests } = await listPullRequestsByCreator(client, ME)
    expect(toCreatedByMe(pullRequests, ME.toUpperCase()).map((pr) => pr.pullRequestId)).toEqual([
      3, 4, 1,
    ])
  })
})
