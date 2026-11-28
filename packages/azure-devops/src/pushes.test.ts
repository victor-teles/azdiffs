import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import {
  branchRefName,
  getBranchHead,
  isStaleBranchError,
  PUSH_CONTENT_TYPE,
  pushFileEdit,
} from './pushes.ts'

// Hand-written fixtures: no real organization, person, or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const SCOPE = { project: 'Big Project', repositoryId: REPO }
const BASE = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}`
const HEAD = 'a'.repeat(40)
const NEW = 'b'.repeat(40)

interface Call {
  method: string
  url: string
  body: unknown
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function fake(answers: (() => Response)[]) {
  const calls: Call[] = []
  const fetch: FetchLike = async (input, init) => {
    calls.push({
      method: init.method ?? 'GET',
      url: String(input),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]
    if (answer === undefined) throw new Error('no answer')
    return answer()
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {}, random: () => 0.5 },
  })
  return { client, calls }
}

const PUSH = {
  pushId: 85,
  commits: [{ commitId: NEW, comment: 'Apply suggestion' }],
  refUpdates: [{ name: 'refs/heads/feature/x', oldObjectId: HEAD, newObjectId: NEW }],
}

describe('branchRefName', () => {
  test('adds refs/heads/ once', () => {
    expect(branchRefName('feature/x')).toBe('refs/heads/feature/x')
    expect(branchRefName('refs/heads/feature/x')).toBe('refs/heads/feature/x')
  })
})

describe('getBranchHead', () => {
  test('filters by heads/<branch> and picks the exact name from the prefix match', async () => {
    const { client, calls } = fake([
      () =>
        json({
          count: 2,
          value: [
            { name: 'refs/heads/feature/x-2', objectId: 'c'.repeat(40) },
            { name: 'refs/heads/feature/x', objectId: HEAD.toUpperCase() },
          ],
        }),
    ])
    expect(await getBranchHead(client, { ...SCOPE, branch: 'refs/heads/feature/x' })).toBe(HEAD)
    expect(calls).toEqual([
      {
        method: 'GET',
        url: `${BASE}/refs?filter=heads%2Ffeature%2Fx&api-version=7.1`,
        body: undefined,
      },
    ])
  })

  test('null when the branch is gone; a malformed id is refused', async () => {
    expect(
      await getBranchHead(fake([() => json({ value: [] })]).client, { ...SCOPE, branch: 'gone' }),
    ).toBeNull()
    await expect(
      getBranchHead(
        fake([() => json({ value: [{ name: 'refs/heads/x', objectId: 'nope' }] })]).client,
        { ...SCOPE, branch: 'x' },
      ),
    ).rejects.toBeInstanceOf(AzureDevOpsError)
  })
})

describe('pushFileEdit', () => {
  const params = {
    ...SCOPE,
    branch: 'feature/x',
    oldObjectId: HEAD,
    path: '/src/a.ts',
    contentBase64: Buffer.from('const a = 1\n').toString('base64'),
    message: 'Apply suggestion from Ada Example\n\nPull request #7, thread 148',
  }

  test('POSTs one edit with base64 content guarded by oldObjectId', async () => {
    const { client, calls } = fake([() => json(PUSH, 201)])
    expect(await pushFileEdit(client, params)).toEqual({ pushId: 85, commitId: NEW })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.url).toBe(`${BASE}/pushes?api-version=7.1`)
    expect(calls[0]?.body).toEqual({
      refUpdates: [{ name: 'refs/heads/feature/x', oldObjectId: HEAD }],
      commits: [
        {
          comment: params.message,
          changes: [
            {
              changeType: 'edit',
              item: { path: '/src/a.ts' },
              newContent: { content: 'Y29uc3QgYSA9IDEK', contentType: 'base64Encoded' },
            },
          ],
        },
      ],
    })
    expect(PUSH_CONTENT_TYPE).toBe('base64Encoded')
  })

  test('is never retried: a 429, a 500 or a network failure is one request', async () => {
    for (const answer of [
      () => json({ message: 'slow down' }, 429),
      () => json({ message: 'boom' }, 500),
      () => {
        throw new TypeError('Failed to fetch')
      },
    ]) {
      const { client, calls } = fake([answer, () => json(PUSH, 201)])
      await expect(pushFileEdit(client, params)).rejects.toBeInstanceOf(AzureDevOpsError)
      expect(calls).toHaveLength(1)
    }
  })

  test('403 is forbidden; a moved branch (409 / TF401028) is recognised as stale', async () => {
    const forbidden = fake([() => json({ message: 'TF401027: You need GenericContribute' }, 403)])
    const denied = await pushFileEdit(forbidden.client, params).catch((error: unknown) => error)
    expect(denied).toBeInstanceOf(AzureDevOpsError)
    expect((denied as AzureDevOpsError).kind).toBe('forbidden')
    expect(isStaleBranchError(denied)).toBe(false)

    const moved = fake([
      () =>
        json(
          {
            message:
              "TF401028: The reference 'refs/heads/feature/x' has already been updated by another client, so you cannot update it.",
          },
          409,
        ),
    ])
    const stale = await pushFileEdit(moved.client, params).catch((error: unknown) => error)
    expect(isStaleBranchError(stale)).toBe(true)
    expect(moved.calls).toHaveLength(1)
  })

  test('refuses before sending without a commit id, a path or a branch', async () => {
    for (const bad of [{ oldObjectId: 'main' }, { path: 'src/a.ts' }, { branch: 'refs/heads/' }]) {
      const { client, calls } = fake([() => json(PUSH, 201)])
      await expect(pushFileEdit(client, { ...params, ...bad })).rejects.toBeInstanceOf(
        AzureDevOpsError,
      )
      expect(calls).toHaveLength(0)
    }
  })

  test('an answer without the new commit is unexpected', async () => {
    const { client } = fake([() => json({ pushId: 1, commits: [], refUpdates: [] }, 201)])
    await expect(pushFileEdit(client, params)).rejects.toBeInstanceOf(AzureDevOpsError)
  })
})
