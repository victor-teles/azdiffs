import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import {
  CONFLICTS_API_VERSION,
  CONFLICTS_PAGE_SIZE,
  listConflicts,
  parseConflict,
  resolveConflict,
  resolveConflictBody,
} from './conflicts.ts'
import { AzureDevOpsError } from './errors.ts'

// Hand-written fixtures shaped like a live answer (2026-11-28): no real organization or code.
const REPO = '00000000-0000-4000-8000-0000000000c1'
const SCOPE = { project: 'Big Project', repositoryId: REPO, pullRequestId: 33 }
const BASE = `https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/${REPO}/pullRequests/33/conflicts`
const COMMITS = {
  mergeBaseCommit: { commitId: '1'.repeat(40) },
  mergeSourceCommit: { commitId: '2'.repeat(40) },
  mergeTargetCommit: { commitId: '3'.repeat(40) },
}
const blob = (digit: string) => ({ objectId: digit.repeat(40), size: 0 })

const EDIT_EDIT = {
  conflictId: 2,
  conflictPath: '/app.config',
  conflictType: 'editEdit',
  ...COMMITS,
  mergeOrigin: {},
  resolution: {},
  baseBlob: blob('a'),
  sourceBlob: blob('b'),
  targetBlob: blob('c'),
}
const ADD_ADD = {
  conflictId: 6,
  conflictPath: '/CHANGELOG.md',
  conflictType: 'addAdd',
  ...COMMITS,
  resolution: {},
  sourceBlob: blob('d'),
  targetBlob: blob('e'),
}
const EDIT_DELETE = {
  conflictId: 4,
  conflictPath: '/legacy.txt',
  conflictType: 'editDelete',
  ...COMMITS,
  resolution: {},
  baseBlob: blob('a'),
  sourceBlob: blob('b'),
}
const DELETE_EDIT = {
  conflictId: 5,
  conflictPath: '/old-notes.txt',
  conflictType: 'deleteEdit',
  ...COMMITS,
  resolution: {},
  baseBlob: blob('a'),
  targetBlob: blob('c'),
}
const RENAME = {
  conflictId: 1,
  conflictPath: '/notes/a.txt',
  conflictType: 'rename1to2',
  ...COMMITS,
  resolution: {},
  baseBlob: blob('a'),
  sourceBlob: blob('a'),
  targetBlob: blob('a'),
  sourceNewPath: '/notes/feature-notes.txt',
  targetNewPath: '/notes/dev-notes.txt',
}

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

describe('parseConflict', () => {
  test('editEdit is a content conflict with three blobs and no resolution yet', () => {
    expect(parseConflict(EDIT_EDIT)).toEqual({
      conflictId: 2,
      path: '/app.config',
      type: 'editEdit',
      kind: 'content',
      mergeBaseCommit: '1'.repeat(40),
      mergeSourceCommit: '2'.repeat(40),
      mergeTargetCommit: '3'.repeat(40),
      resolutionStatus: 'unresolved',
      resolutionError: 'none',
      resolvedBy: null,
      resolvedDate: null,
      baseBlob: 'a'.repeat(40),
      sourceBlob: 'b'.repeat(40),
      targetBlob: 'c'.repeat(40),
      mergeType: 'undecided',
    })
  })

  test('addAdd has no base blob', () => {
    const conflict = parseConflict(ADD_ADD)
    expect(conflict.kind).toBe('content')
    expect(conflict.kind === 'content' && conflict.baseBlob).toBeNull()
  })

  test('editDelete and deleteEdit are pick-one conflicts keeping the surviving side', () => {
    const editDelete = parseConflict(EDIT_DELETE)
    const deleteEdit = parseConflict(DELETE_EDIT)
    expect(editDelete).toMatchObject({
      kind: 'pickOne',
      sourceBlob: 'b'.repeat(40),
      targetBlob: null,
    })
    expect(deleteEdit).toMatchObject({
      kind: 'pickOne',
      sourceBlob: null,
      targetBlob: 'c'.repeat(40),
    })
  })

  test('a rename to two paths with one content is a rename conflict', () => {
    expect(parseConflict(RENAME)).toEqual({
      conflictId: 1,
      path: '/notes/a.txt',
      type: 'rename1to2',
      kind: 'rename',
      mergeBaseCommit: '1'.repeat(40),
      mergeSourceCommit: '2'.repeat(40),
      mergeTargetCommit: '3'.repeat(40),
      resolutionStatus: 'unresolved',
      resolutionError: 'none',
      resolvedBy: null,
      resolvedDate: null,
      baseBlob: 'a'.repeat(40),
      blob: 'a'.repeat(40),
      sourceNewPath: '/notes/feature-notes.txt',
      targetNewPath: '/notes/dev-notes.txt',
      action: 'undecided',
    })
    expect(
      parseConflict({ ...RENAME, resolution: { action: 'keepTargetPath', mergeType: 2 } }),
    ).toMatchObject({ kind: 'rename', action: 'keepTargetPath' })
  })

  test('renames whose contents differ, and unknown types, are unsupported', () => {
    expect(parseConflict({ ...RENAME, targetBlob: blob('c') })).toMatchObject({
      kind: 'unsupported',
      type: 'rename1to2',
      sourceNewPath: '/notes/feature-notes.txt',
      targetNewPath: '/notes/dev-notes.txt',
    })
    expect(parseConflict({ ...RENAME, targetNewPath: null })).toMatchObject({
      kind: 'unsupported',
    })
    expect(parseConflict({ ...EDIT_EDIT, conflictType: 'somethingNew' })).toMatchObject({
      kind: 'unsupported',
      type: 'none',
    })
  })

  test('numeric enums map by index, resolved fields are read', () => {
    const conflict = parseConflict({
      ...EDIT_EDIT,
      conflictType: 8,
      resolutionStatus: 2,
      resolutionError: 0,
      resolution: { mergeType: 4 },
      resolvedBy: { id: 'u1', displayName: 'Ana Souza' },
      resolvedDate: '2026-11-28T10:00:00Z',
    })
    expect(conflict).toMatchObject({
      type: 'editEdit',
      resolutionStatus: 'resolved',
      mergeType: 'userMerged',
      resolvedBy: { id: 'u1', displayName: 'Ana Souza' },
      resolvedDate: '2026-11-28T10:00:00.000Z',
    })
    expect(parseConflict({ ...EDIT_EDIT, resolutionError: 255 }).resolutionError).toBe('otherError')
  })

  test('an editEdit without its blobs cannot be edited and is unsupported', () => {
    expect(parseConflict({ ...EDIT_EDIT, baseBlob: null }).kind).toBe('unsupported')
    expect(parseConflict({ ...EDIT_EDIT, sourceBlob: { objectId: 'nope' } }).kind).toBe(
      'unsupported',
    )
  })

  test('a malformed answer is unexpected', () => {
    expect(() => parseConflict({ conflictPath: '/x' })).toThrow(AzureDevOpsError)
  })
})

describe('listConflicts', () => {
  test('reads non-obsolete conflicts with the preview api-version', async () => {
    const { client, calls } = fake([
      () => json({ count: 5, value: [RENAME, EDIT_EDIT, EDIT_DELETE, DELETE_EDIT, ADD_ADD] }),
    ])
    const conflicts = await listConflicts(client, SCOPE)
    expect(conflicts.map((conflict) => conflict.kind)).toEqual([
      'rename',
      'content',
      'pickOne',
      'pickOne',
      'content',
    ])
    expect(calls).toHaveLength(1)
    const url = new URL(calls[0]?.url ?? '')
    expect(`${url.origin}${url.pathname}`).toBe(BASE)
    expect(url.searchParams.get('api-version')).toBe(CONFLICTS_API_VERSION)
    expect(url.searchParams.get('$skip')).toBe('0')
    expect(url.searchParams.get('$top')).toBe(String(CONFLICTS_PAGE_SIZE))
    expect(url.searchParams.get('includeObsolete')).toBe('false')
  })

  test('pages until a short page', async () => {
    const full = Array.from({ length: CONFLICTS_PAGE_SIZE }, (_, index) => ({
      ...EDIT_EDIT,
      conflictId: index + 1,
    }))
    const { client, calls } = fake([() => json({ value: full }), () => json({ value: [ADD_ADD] })])
    const conflicts = await listConflicts(client, SCOPE)
    expect(conflicts).toHaveLength(CONFLICTS_PAGE_SIZE + 1)
    expect(calls.map((call) => new URL(call.url).searchParams.get('$skip'))).toEqual([
      '0',
      String(CONFLICTS_PAGE_SIZE),
    ])
  })
})

describe('resolveConflictBody', () => {
  test('a rename keeps a path (or both), the content following the kept name', () => {
    expect(resolveConflictBody(1, 'rename1to2', { kind: 'rename', keep: 'source' })).toEqual({
      conflictId: 1,
      conflictType: 'rename1to2',
      resolutionStatus: 'resolved',
      resolution: { action: 'keepSourcePath', mergeType: 'takeSourceContent' },
    })
    expect(
      resolveConflictBody(1, 'rename1to2', { kind: 'rename', keep: 'target' }).resolution,
    ).toEqual({ action: 'keepTargetPath', mergeType: 'takeTargetContent' })
    expect(
      resolveConflictBody(1, 'rename1to2', { kind: 'rename', keep: 'both' }).resolution,
    ).toEqual({ action: 'keepBothFiles', mergeType: 'takeSourceContent' })
  })

  test('content resolutions use mergeType; user content is base64 by default', () => {
    expect(resolveConflictBody(2, 'editEdit', { kind: 'takeSource' })).toEqual({
      conflictId: 2,
      conflictType: 'editEdit',
      resolutionStatus: 'resolved',
      resolution: { mergeType: 'takeSourceContent' },
    })
    expect(resolveConflictBody(2, 'editEdit', { kind: 'takeTarget' }).resolution).toEqual({
      mergeType: 'takeTargetContent',
    })
    const content = new TextEncoder().encode('a=1\r\nb=2\r\n')
    expect(resolveConflictBody(2, 'editEdit', { kind: 'userMerged', content }).resolution).toEqual({
      mergeType: 'userMerged',
      userMergedContent: btoa('a=1\r\nb=2\r\n'),
    })
    expect(
      resolveConflictBody(2, 'editEdit', { kind: 'userMerged', content }, 'array').resolution,
    ).toEqual({ mergeType: 'userMerged', userMergedContent: Array.from(content) })
  })

  test('pick-one resolutions use action', () => {
    expect(resolveConflictBody(4, 'editDelete', { kind: 'pickSource' }).resolution).toEqual({
      action: 'pickSourceAction',
    })
    expect(resolveConflictBody(5, 'deleteEdit', { kind: 'pickTarget' }).resolution).toEqual({
      action: 'pickTargetAction',
    })
  })
})

describe('resolveConflict', () => {
  test('one PATCH to the conflict, returning the stored conflict', async () => {
    const { client, calls } = fake([
      () =>
        json({
          ...EDIT_EDIT,
          resolutionStatus: 'resolved',
          resolution: { mergeType: 'takeTargetContent' },
        }),
    ])
    const conflict = await resolveConflict(client, {
      ...SCOPE,
      conflictId: 2,
      conflictType: 'editEdit',
      resolution: { kind: 'takeTarget' },
    })
    expect(conflict).toMatchObject({ resolutionStatus: 'resolved', mergeType: 'takeTargetContent' })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe('PATCH')
    expect(calls[0]?.url).toBe(`${BASE}/2?api-version=${CONFLICTS_API_VERSION}`)
    expect(calls[0]?.body).toEqual({
      conflictId: 2,
      conflictType: 'editEdit',
      resolutionStatus: 'resolved',
      resolution: { mergeType: 'takeTargetContent' },
    })
  })

  test('is never retried', async () => {
    const { client, calls } = fake([() => json({ message: 'Fixture failure' }, 500)])
    await expect(
      resolveConflict(client, {
        ...SCOPE,
        conflictId: 2,
        conflictType: 'editEdit',
        resolution: { kind: 'takeTarget' },
      }),
    ).rejects.toBeInstanceOf(AzureDevOpsError)
    expect(calls).toHaveLength(1)
  })

  test('403 is forbidden', async () => {
    const { client } = fake([() => json({ message: 'TF401027: permission' }, 403)])
    await expect(
      resolveConflict(client, {
        ...SCOPE,
        conflictId: 2,
        conflictType: 'editEdit',
        resolution: { kind: 'takeTarget' },
      }),
    ).rejects.toMatchObject({ kind: 'forbidden' })
  })

  test('a stored resolution error is thrown', async () => {
    const { client } = fake([() => json({ ...EDIT_EDIT, resolutionError: 'mergeContentNotFound' })])
    await expect(
      resolveConflict(client, {
        ...SCOPE,
        conflictId: 2,
        conflictType: 'editEdit',
        resolution: { kind: 'takeTarget' },
      }),
    ).rejects.toThrow(/mergeContentNotFound/)
  })

  test('refuses, before sending, what azdiffs cannot write', async () => {
    const { client, calls } = fake([() => json({})])
    const attempts = [
      {
        conflictId: 1,
        conflictType: 'rename1to2' as const,
        resolution: { kind: 'takeSource' as const },
      },
      {
        conflictId: 2,
        conflictType: 'editEdit' as const,
        resolution: { kind: 'pickSource' as const },
      },
      {
        conflictId: 4,
        conflictType: 'editDelete' as const,
        resolution: { kind: 'rename' as const, keep: 'source' as const },
      },
      {
        conflictId: 2,
        conflictType: 'editEdit' as const,
        resolution: { kind: 'rename' as const, keep: 'both' as const },
      },
      {
        conflictId: 3,
        conflictType: 'renameRename' as const,
        resolution: { kind: 'rename' as const, keep: 'source' as const },
      },
      {
        conflictId: 4,
        conflictType: 'editDelete' as const,
        resolution: { kind: 'takeSource' as const },
      },
      {
        conflictId: 0,
        conflictType: 'editEdit' as const,
        resolution: { kind: 'takeSource' as const },
      },
    ]
    for (const attempt of attempts) {
      await expect(resolveConflict(client, { ...SCOPE, ...attempt })).rejects.toBeInstanceOf(
        AzureDevOpsError,
      )
    }
    expect(calls).toHaveLength(0)
  })
})
