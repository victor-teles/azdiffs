import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { getBlobBytes, getItemBytesAtCommit } from './content.ts'
import { AzureDevOpsError } from './errors.ts'
import { listIterationChanges, listIterations } from './iterations.ts'
import { listThreads } from './threads.ts'

// Hand-written fixtures: no real organization, person, or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const SCOPE = { project: 'Big Project', repositoryId: REPO, pullRequestId: 7 }
const BASE = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}`

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function fake(answer: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; accept: string | null }[] = []
  const fetch: FetchLike = async (input, init) => {
    calls.push({ url: String(input), accept: new Headers(init.headers).get('accept') })
    return answer(input, init)
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {}, random: () => 0.5 },
  })
  return { client, calls }
}

describe('listIterations', () => {
  test('maps iterations to domain types, oldest first', async () => {
    const { client, calls } = fake(() =>
      json({
        count: 2,
        value: [
          {
            id: 2,
            createdDate: '2026-11-21T10:00:00.123Z',
            author: { id: 'a', displayName: 'Ada Example' },
            reason: 'push',
            sourceRefCommit: { commitId: 's2' },
            targetRefCommit: { commitId: 't2' },
            commonRefCommit: { commitId: 'c2' },
          },
          { id: 1, reason: 'create', description: 'First', sourceRefCommit: { commitId: 's1' } },
        ],
      }),
    )
    const iterations = await listIterations(client, SCOPE)
    expect(calls[0]?.url).toBe(`${BASE}/pullRequests/7/iterations?api-version=7.1`)
    expect(iterations).toEqual([
      {
        id: 1,
        createdDate: null,
        author: null,
        description: 'First',
        reason: 'create',
        sourceCommit: 's1',
        targetCommit: null,
        commonCommit: null,
      },
      {
        id: 2,
        createdDate: '2026-11-21T10:00:00.123Z',
        author: { id: 'a', displayName: 'Ada Example' },
        description: '',
        reason: 'push',
        sourceCommit: 's2',
        targetCommit: 't2',
        commonCommit: 'c2',
      },
    ])
  })

  test('an unknown reason does not make the list unreadable', async () => {
    const { client } = fake(() => json({ value: [{ id: 1, reason: 'teleport' }] }))
    expect((await listIterations(client, SCOPE))[0]?.reason).toBe('unknown')
  })
})

describe('listIterationChanges', () => {
  const entry = (n: number, extra: Record<string, unknown> = {}) => ({
    changeTrackingId: n,
    changeId: n,
    changeType: 'edit',
    item: { path: `/src/file-${n}.ts`, objectId: `blob-${n}` },
    ...extra,
  })

  test('pages with $skip until nextSkip is 0, and keeps files only', async () => {
    const { client, calls } = fake((url) => {
      const skip = url.searchParams.get('$skip')
      if (skip === null)
        return json({ changeEntries: [entry(1), entry(2)], nextSkip: 2, nextTop: 2 })
      if (skip === '2') {
        return json({
          changeEntries: [
            entry(3, { item: { path: '/src', isFolder: true, gitObjectType: 'tree' } }),
            entry(4),
          ],
          nextSkip: 0,
          nextTop: 0,
        })
      }
      return json({ message: 'unexpected page' }, 500)
    })
    const changes = await listIterationChanges(client, { ...SCOPE, iterationId: 3, top: 2 })
    expect(changes.map((change) => change.path)).toEqual([
      '/src/file-1.ts',
      '/src/file-2.ts',
      '/src/file-4.ts',
    ])
    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/pullRequests/7/iterations/3/changes?$top=2&$compareTo=0&api-version=7.1`,
      `${BASE}/pullRequests/7/iterations/3/changes?$top=2&$skip=2&$compareTo=0&api-version=7.1`,
    ])
  })

  test('stops when nextSkip is absent and sends $compareTo', async () => {
    const { client, calls } = fake(() => json({ changeEntries: [entry(1)] }))
    const changes = await listIterationChanges(client, { ...SCOPE, iterationId: 3, compareTo: 1 })
    expect(changes).toHaveLength(1)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toContain('$compareTo=1')
    expect(calls[0]?.url).toContain('$top=2000')
  })

  test('maps renames, numeric change types and missing blob ids', async () => {
    const { client } = fake(() =>
      json({
        changeEntries: [
          {
            changeTrackingId: 5,
            changeId: 9,
            changeType: 'edit, rename',
            originalPath: '/old/name.ts',
            item: { path: '/new/name.ts', objectId: 'n', originalObjectId: 'o' },
          },
          { changeTrackingId: 6, changeType: 16, item: { path: '/gone.ts' } },
          { changeTrackingId: 7, changeType: 'add', item: { path: '/a.ts', objectId: 'a' } },
        ],
      }),
    )
    expect(await listIterationChanges(client, { ...SCOPE, iterationId: 1 })).toEqual([
      {
        changeTrackingId: 5,
        changeId: 9,
        changeType: 'edit, rename',
        path: '/new/name.ts',
        originalPath: '/old/name.ts',
        objectId: 'n',
        originalObjectId: 'o',
      },
      {
        changeTrackingId: 6,
        changeId: 0,
        changeType: 'delete',
        path: '/gone.ts',
        originalPath: null,
        objectId: null,
        originalObjectId: null,
      },
      {
        changeTrackingId: 7,
        changeId: 0,
        changeType: 'add',
        path: '/a.ts',
        originalPath: null,
        objectId: 'a',
        originalObjectId: null,
      },
    ])
  })
})

describe('content', () => {
  test('getBlobBytes asks for octet-stream and returns the bytes', async () => {
    const { client, calls } = fake(
      () =>
        new Response(new Uint8Array([104, 105]), {
          headers: { 'content-type': 'application/octet-stream' },
        }),
    )
    const result = await getBlobBytes(client, { ...SCOPE, objectId: 'abc' })
    expect(new Uint8Array(result.bytes)).toEqual(new Uint8Array([104, 105]))
    expect(result.contentType).toBe('application/octet-stream')
    expect(calls[0]?.url).toBe(`${BASE}/blobs/abc?$format=octetstream&api-version=7.1`)
    expect(calls[0]?.accept).toBe('application/octet-stream')
  })

  test('getItemBytesAtCommit addresses the path at a commit', async () => {
    const { client, calls } = fake(() => new Response('x'))
    await getItemBytesAtCommit(client, { ...SCOPE, path: '/src/a b.ts', commitId: 'c1' })
    expect(calls[0]?.url).toBe(
      `${BASE}/items?path=%2Fsrc%2Fa%20b.ts&versionDescriptor.version=c1&versionDescriptor.versionType=commit&$format=octetStream&download=false&api-version=7.1`,
    )
  })

  test('a sign-in page instead of bytes is unauthorized', async () => {
    const { client } = fake(() => new Response('<html></html>', { status: 203 }))
    const error = await getBlobBytes(client, { ...SCOPE, objectId: 'abc' }).catch((e) => e)
    expect(error).toBeInstanceOf(AzureDevOpsError)
    expect((error as AzureDevOpsError).kind).toBe('unauthorized')
  })
})

describe('listThreads', () => {
  test('maps threads and sends the iteration parameters', async () => {
    const { client, calls } = fake(() =>
      json({
        value: [
          {
            id: 11,
            status: 'active',
            publishedDate: '2026-11-21T10:00:00Z',
            threadContext: {
              filePath: '/src/a.ts',
              rightFileStart: { line: 3, offset: 1 },
              rightFileEnd: { line: 4, offset: 12 },
            },
            pullRequestThreadContext: {
              changeTrackingId: 2,
              iterationContext: { firstComparingIteration: 1, secondComparingIteration: 2 },
            },
            identities: {
              '1': { id: 'm-1', displayName: 'Mentioned Person', uniqueName: 'm@example.test' },
              '2': { displayName: 'No id' },
            },
            comments: [
              {
                id: 1,
                parentCommentId: 0,
                author: { id: 'u', displayName: 'Ada Example' },
                content: 'Looks **good**',
                commentType: 'text',
                usersLiked: [{}],
              },
              { id: 'broken' },
            ],
          },
          { id: 12, comments: [{ id: 1, commentType: 'system', content: 'voted' }] },
          { id: 'not a thread' },
        ],
      }),
    )
    const threads = await listThreads(client, { ...SCOPE, iteration: 2, baseIteration: 1 })
    expect(calls[0]?.url).toBe(
      `${BASE}/pullRequests/7/threads?$iteration=2&$baseIteration=1&api-version=7.1`,
    )
    expect(threads).toHaveLength(2)
    expect(threads[0]).toEqual({
      id: 11,
      status: 'active',
      isDeleted: false,
      publishedDate: '2026-11-21T10:00:00.000Z',
      lastUpdatedDate: null,
      comments: [
        {
          id: 1,
          parentCommentId: 0,
          author: { id: 'u', displayName: 'Ada Example' },
          content: 'Looks **good**',
          commentType: 'text',
          publishedDate: null,
          lastUpdatedDate: null,
          isDeleted: false,
          likes: 1,
        },
      ],
      threadContext: {
        filePath: '/src/a.ts',
        leftFileStart: null,
        leftFileEnd: null,
        rightFileStart: { line: 3, offset: 1 },
        rightFileEnd: { line: 4, offset: 12 },
      },
      pullRequestThreadContext: {
        changeTrackingId: 2,
        iterationContext: { firstComparingIteration: 1, secondComparingIteration: 2 },
      },
      identities: [{ id: 'm-1', displayName: 'Mentioned Person', uniqueName: 'm@example.test' }],
    })
    expect(threads[1]?.identities).toEqual([])
    expect(threads[1]?.status).toBeNull()
    expect(threads[1]?.threadContext).toBeNull()
    expect(threads[1]?.comments[0]?.commentType).toBe('system')
  })

  test('omits iteration parameters that are not given', async () => {
    const { client, calls } = fake(() => json({ value: [] }))
    expect(await listThreads(client, SCOPE)).toEqual([])
    expect(calls[0]?.url).toBe(`${BASE}/pullRequests/7/threads?api-version=7.1`)
  })
})
