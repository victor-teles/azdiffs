import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import { addPullRequestLabel, removePullRequestLabel } from './labels.ts'
import {
  PULL_REQUEST_DESCRIPTION_LIMIT,
  setPullRequestDraft,
  updatePullRequestText,
} from './pull-requests.ts'
import { setVote, VOTES } from './reviewers.ts'
import {
  createThread,
  deleteComment,
  fileThreadContext,
  lineSpanPositions,
  replyToThread,
  setThreadStatus,
  THREAD_STATUS_CODES,
  updateComment,
} from './threads.ts'

// Hand-written fixtures: no real organization, person, or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const SCOPE = { project: 'Big Project', repositoryId: REPO, pullRequestId: 7 }
const PR = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}/pullRequests/7`

interface Call {
  method: string
  url: string
  body: unknown
  contentType: string | null
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function fake(answer: () => Response) {
  const calls: Call[] = []
  const fetch: FetchLike = async (input, init) => {
    const headers = new Headers(init.headers)
    calls.push({
      method: init.method ?? 'GET',
      url: String(input),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      contentType: headers.get('content-type'),
    })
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

const AUTHOR = { id: 'me-id', displayName: 'Ada Example', uniqueName: 'ada@example.test' }

const THREAD_RESPONSE = {
  id: 148,
  publishedDate: '2026-11-21T10:00:00Z',
  lastUpdatedDate: '2026-11-21T10:00:00Z',
  status: 'active',
  comments: [
    {
      id: 1,
      parentCommentId: 0,
      author: AUTHOR,
      content: 'Why five?',
      publishedDate: '2026-11-21T10:00:00Z',
      lastUpdatedDate: '2026-11-21T10:00:00Z',
      commentType: 'text',
    },
  ],
  threadContext: {
    filePath: '/src/a.ts',
    rightFileStart: { line: 30, offset: 1 },
    rightFileEnd: { line: 30, offset: 1 },
  },
  pullRequestThreadContext: {
    changeTrackingId: 3,
    iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
  },
  properties: {},
  isDeleted: false,
}

describe('line span positions', () => {
  test('a single line is start {L, 1}, end {L, 1}, as the web UI writes it', () => {
    expect(
      lineSpanPositions({ side: 'right', startLine: 9, endLine: 9, endLineLength: 26 }),
    ).toEqual({ start: { line: 9, offset: 1 }, end: { line: 9, offset: 1 } })
  })

  test('a range ends after the last character of its last line', () => {
    expect(
      lineSpanPositions({ side: 'left', startLine: 12, endLine: 14, endLineLength: 29 }),
    ).toEqual({ start: { line: 12, offset: 1 }, end: { line: 14, offset: 30 } })
  })

  test('one side only; null span is the whole file', () => {
    expect(
      fileThreadContext('/a.ts', { side: 'left', startLine: 3, endLine: 3, endLineLength: 0 }),
    ).toEqual({
      filePath: '/a.ts',
      leftFileStart: { line: 3, offset: 1 },
      leftFileEnd: { line: 3, offset: 1 },
      rightFileStart: null,
      rightFileEnd: null,
    })
    expect(fileThreadContext('/a.ts', null)).toEqual({
      filePath: '/a.ts',
      leftFileStart: null,
      leftFileEnd: null,
      rightFileStart: null,
      rightFileEnd: null,
    })
  })
})

describe('createThread', () => {
  test('POSTs a file thread with integer enums and parses string enums back', async () => {
    const { client, calls } = fake(() => json(THREAD_RESPONSE))
    const thread = await createThread(client, {
      ...SCOPE,
      content: 'Why five?',
      threadContext: fileThreadContext('/src/a.ts', {
        side: 'right',
        startLine: 30,
        endLine: 30,
        endLineLength: 48,
      }),
      pullRequestThreadContext: {
        changeTrackingId: 3,
        iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
      },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      method: 'POST',
      url: `${PR}/threads?api-version=7.1`,
      contentType: 'application/json',
      body: {
        comments: [{ parentCommentId: 0, content: 'Why five?', commentType: 1 }],
        status: 1,
        threadContext: {
          filePath: '/src/a.ts',
          leftFileStart: null,
          leftFileEnd: null,
          rightFileStart: { line: 30, offset: 1 },
          rightFileEnd: { line: 30, offset: 1 },
        },
        pullRequestThreadContext: {
          changeTrackingId: 3,
          iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
        },
      },
    })
    expect(thread.id).toBe(148)
    expect(thread.status).toBe('active')
    expect(thread.comments[0]?.commentType).toBe('text')
    expect(thread.comments[0]?.author.id).toBe('me-id')
    expect(thread.threadContext?.rightFileEnd).toEqual({ line: 30, offset: 1 })
  })

  test('a pull-request-level thread has no contexts', async () => {
    const { client, calls } = fake(() =>
      json({ ...THREAD_RESPONSE, threadContext: null, pullRequestThreadContext: null }),
    )
    const thread = await createThread(client, { ...SCOPE, content: 'Looks good' })
    expect(calls[0]?.body).toEqual({
      comments: [{ parentCommentId: 0, content: 'Looks good', commentType: 1 }],
      status: 1,
    })
    expect(thread.threadContext).toBeNull()
  })

  test('forbidden is mapped and the POST is not retried', async () => {
    const { client, calls } = fake(() => json({ message: 'TF401027: no permission' }, 403))
    const error = await createThread(client, { ...SCOPE, content: 'x' }).catch((e) => e)
    expect(error).toBeInstanceOf(AzureDevOpsError)
    expect((error as AzureDevOpsError).kind).toBe('forbidden')
    expect(calls).toHaveLength(1)
  })

  test('throttling and server errors are not retried either', async () => {
    for (const status of [429, 500]) {
      const { client, calls } = fake(() => json({ message: 'busy' }, status))
      const error = await createThread(client, { ...SCOPE, content: 'x' }).catch((e) => e)
      expect((error as AzureDevOpsError).kind).toBe(status === 429 ? 'rate-limited' : 'unexpected')
      expect(calls).toHaveLength(1)
    }
  })

  test('an answer that is not a thread is unexpected', async () => {
    const { client } = fake(() => json({ nothing: true }))
    const error = await createThread(client, { ...SCOPE, content: 'x' }).catch((e) => e)
    expect((error as AzureDevOpsError).kind).toBe('unexpected')
  })
})

const COMMENT_RESPONSE = {
  id: 4,
  parentCommentId: 1,
  author: AUTHOR,
  content: 'Fixed',
  publishedDate: '2026-11-21T11:00:00Z',
  lastUpdatedDate: '2026-11-21T11:00:00Z',
  commentType: 'text',
}

describe('comments', () => {
  test('reply POSTs content, parent and the text type', async () => {
    const { client, calls } = fake(() => json(COMMENT_RESPONSE))
    const comment = await replyToThread(client, {
      ...SCOPE,
      threadId: 148,
      parentCommentId: 1,
      content: 'Fixed',
    })
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `${PR}/threads/148/comments?api-version=7.1`,
      body: { content: 'Fixed', parentCommentId: 1, commentType: 1 },
    })
    expect(comment).toEqual({
      id: 4,
      parentCommentId: 1,
      author: AUTHOR,
      content: 'Fixed',
      commentType: 'text',
      publishedDate: '2026-11-21T11:00:00.000Z',
      lastUpdatedDate: '2026-11-21T11:00:00.000Z',
      isDeleted: false,
      likes: 0,
    })
  })

  test('edit PATCHes the content only', async () => {
    const { client, calls } = fake(() => json({ ...COMMENT_RESPONSE, content: 'Edited' }))
    const comment = await updateComment(client, {
      ...SCOPE,
      threadId: 148,
      commentId: 4,
      content: 'Edited',
    })
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      url: `${PR}/threads/148/comments/4?api-version=7.1`,
      body: { content: 'Edited' },
    })
    expect(comment.content).toBe('Edited')
  })

  test('delete sends DELETE with no body and accepts an empty answer', async () => {
    const { client, calls } = fake(() => new Response(null, { status: 200 }))
    await deleteComment(client, { ...SCOPE, threadId: 148, commentId: 4 })
    expect(calls).toEqual([
      {
        method: 'DELETE',
        url: `${PR}/threads/148/comments/4?api-version=7.1`,
        body: undefined,
        contentType: null,
      },
    ])
  })

  test('a sign-in page on delete is unauthorized, not success', async () => {
    const { client } = fake(() => new Response('<html></html>', { status: 203 }))
    const error = await deleteComment(client, { ...SCOPE, threadId: 1, commentId: 1 }).catch(
      (e) => e,
    )
    expect((error as AzureDevOpsError).kind).toBe('unauthorized')
  })
})

describe('setThreadStatus', () => {
  test('PATCHes the integer status and parses the thread', async () => {
    const { client, calls } = fake(() => json({ ...THREAD_RESPONSE, status: 'wontFix' }))
    const thread = await setThreadStatus(client, { ...SCOPE, threadId: 148, status: 'wontFix' })
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      url: `${PR}/threads/148?api-version=7.1`,
      body: { status: 3 },
    })
    expect(thread.status).toBe('wontFix')
  })

  test('the documented CommentThreadStatus order', () => {
    expect(THREAD_STATUS_CODES).toEqual({
      unknown: 0,
      active: 1,
      fixed: 2,
      wontFix: 3,
      closed: 4,
      byDesign: 5,
      pending: 6,
    })
  })
})

describe('setVote', () => {
  test('PUTs the vote for the given reviewer id', async () => {
    const { client, calls } = fake(() =>
      json({ ...AUTHOR, vote: 10, isRequired: true, reviewerUrl: 'https://x' }),
    )
    const reviewer = await setVote(client, { ...SCOPE, reviewerId: 'me-id', vote: VOTES.approved })
    expect(calls[0]).toEqual({
      method: 'PUT',
      url: `${PR}/reviewers/me-id?api-version=7.1`,
      contentType: 'application/json',
      body: { vote: 10 },
    })
    expect(reviewer).toEqual({ ...AUTHOR, vote: 10, isRequired: true, hasDeclined: false })
  })

  test('reset sends 0; forbidden is mapped and not retried', async () => {
    const { client, calls } = fake(() => json({ message: 'no' }, 403))
    const error = await setVote(client, { ...SCOPE, reviewerId: 'me-id', vote: 0 }).catch((e) => e)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toEqual({ vote: 0 })
    expect((error as AzureDevOpsError).kind).toBe('forbidden')
  })
})

const RAW_PULL_REQUEST = {
  pullRequestId: 7,
  title: 'Fixture pull request',
  status: 'active',
  createdBy: { id: 'me-id', displayName: 'Ada Example' },
  creationDate: '2026-11-20T10:00:00Z',
  sourceRefName: 'refs/heads/feature',
  targetRefName: 'refs/heads/main',
  repository: { id: REPO, name: 'api', project: { id: 'pid', name: 'Big Project' } },
}

describe('updatePullRequestText', () => {
  test('sends only the fields given, in one PATCH', async () => {
    for (const fields of [
      { title: 'New title' },
      { description: 'New **text**' },
      { title: 'Both', description: '' },
    ]) {
      const { client, calls } = fake(() => json({ ...RAW_PULL_REQUEST, ...fields }))
      const answer = await updatePullRequestText(client, { ...SCOPE, ...fields })
      expect(calls).toHaveLength(1)
      expect(calls[0]?.method).toBe('PATCH')
      expect(calls[0]?.url).toBe(`${PR}?api-version=7.1`)
      expect(calls[0]?.body).toEqual(fields)
      expect(answer?.title).toBe(fields.title ?? RAW_PULL_REQUEST.title)
    }
  })

  test('refuses no field, a blank title and a description over the limit, sending nothing', async () => {
    const { client, calls } = fake(() => json(RAW_PULL_REQUEST))
    for (const fields of [
      {},
      { title: '   ' },
      { description: 'x'.repeat(PULL_REQUEST_DESCRIPTION_LIMIT + 1) },
    ]) {
      await expect(updatePullRequestText(client, { ...SCOPE, ...fields })).rejects.toBeInstanceOf(
        AzureDevOpsError,
      )
    }
    expect(calls).toEqual([])
    // Exactly at the limit is fine.
    await updatePullRequestText(client, {
      ...SCOPE,
      description: 'x'.repeat(PULL_REQUEST_DESCRIPTION_LIMIT),
    })
    expect(calls).toHaveLength(1)
  })

  test('an answer that cannot be read is null: written, re-read it', async () => {
    const { client } = fake(() => json({ unexpected: true }))
    expect(await updatePullRequestText(client, { ...SCOPE, title: 'T' })).toBeNull()
  })
})

describe('setPullRequestDraft', () => {
  test('sends { isDraft } only', async () => {
    for (const isDraft of [true, false]) {
      const { client, calls } = fake(() => json({ ...RAW_PULL_REQUEST, isDraft }))
      const answer = await setPullRequestDraft(client, { ...SCOPE, isDraft })
      expect(calls.map((call) => [call.method, call.body])).toEqual([['PATCH', { isDraft }]])
      expect(answer?.isDraft).toBe(isDraft)
    }
  })
})

describe('labels', () => {
  test('add: one POST with the trimmed name', async () => {
    const { client, calls } = fake(() =>
      json({ id: 'label-id', name: 'needs review', active: true, url: 'https://x' }),
    )
    const label = await addPullRequestLabel(client, { ...SCOPE, name: ' needs review ' })
    expect(calls).toEqual([
      {
        method: 'POST',
        url: `${PR}/labels?api-version=7.1`,
        body: { name: 'needs review' },
        contentType: 'application/json',
      },
    ])
    expect(label).toEqual({ id: 'label-id', name: 'needs review' })
  })

  test('remove: DELETE with the name as one encoded segment; an empty answer is fine', async () => {
    for (const answer of [
      () => new Response(null, { status: 204 }),
      () => new Response('', { status: 200 }),
    ]) {
      const { client, calls } = fake(answer)
      await removePullRequestLabel(client, { ...SCOPE, name: 'web/ui fix' })
      expect(calls.map((call) => [call.method, call.url])).toEqual([
        ['DELETE', `${PR}/labels/web%2Fui%20fix?api-version=7.1`],
      ])
    }
  })

  test('a blank name sends nothing', async () => {
    const { client, calls } = fake(() => json({}))
    await expect(addPullRequestLabel(client, { ...SCOPE, name: ' ' })).rejects.toBeInstanceOf(
      AzureDevOpsError,
    )
    await expect(removePullRequestLabel(client, { ...SCOPE, name: '' })).rejects.toBeInstanceOf(
      AzureDevOpsError,
    )
    expect(calls).toEqual([])
  })
})
