import { describe, expect, test } from 'bun:test'
import type { CommentThread } from '@azdiffs/azure-devops'
import type { ChangedFile } from './change-set.ts'
import {
  buildDiffItem,
  buildFileDiff,
  firstChangedLine,
  lineTextOf,
  type SideContent,
} from './diff-items.ts'
import {
  anchorThread,
  type DiffSide,
  normalizeSelection,
  type ThreadComparison,
  toThreadContext,
} from './thread-anchors.ts'

// Hand-written fixtures only: no real organization, person, or code.

const modified: ChangedFile = {
  path: 'src/client/retry.ts',
  change: 'modified',
  objectId: 'new',
  originalObjectId: 'old',
  changeTrackingId: 3,
}
const added: ChangedFile = {
  path: 'src/new.ts',
  change: 'added',
  objectId: 'n',
  changeTrackingId: 4,
}
const deleted: ChangedFile = {
  path: 'src/gone.js',
  change: 'deleted',
  originalObjectId: 'o',
  changeTrackingId: 5,
}
const ALL: ThreadComparison = { iteration: 4 }
const SINCE_2: ThreadComparison = { iteration: 4, baseIteration: 2 }

/** What Azure DevOps hands back for a thread created with this context. */
function readBack(context: ReturnType<typeof toThreadContext>): CommentThread {
  return {
    id: 1,
    status: 'active',
    isDeleted: false,
    publishedDate: null,
    lastUpdatedDate: null,
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: { id: 'me', displayName: 'Me' },
        content: 'x',
        commentType: 'text',
        publishedDate: null,
        lastUpdatedDate: null,
        isDeleted: false,
        likes: 0,
      },
    ],
    threadContext: context.threadContext,
    pullRequestThreadContext: context.pullRequestThreadContext,
    identities: [],
  }
}

describe('toThreadContext', () => {
  test('right-side single line: start and end offset 1, as the web UI writes it', () => {
    expect(
      toThreadContext({
        file: modified,
        side: 'additions',
        startLine: 30,
        endLine: 30,
        endLineLength: 48,
        comparison: ALL,
      }),
    ).toEqual({
      threadContext: {
        filePath: '/src/client/retry.ts',
        leftFileStart: null,
        leftFileEnd: null,
        rightFileStart: { line: 30, offset: 1 },
        rightFileEnd: { line: 30, offset: 1 },
      },
      pullRequestThreadContext: {
        changeTrackingId: 3,
        iterationContext: { firstComparingIteration: 4, secondComparingIteration: 4 },
      },
    })
  })

  test('right-side range ends after the last character of its last line', () => {
    const { threadContext } = toThreadContext({
      file: modified,
      side: 'additions',
      startLine: 30,
      endLine: 32,
      endLineLength: 25,
      comparison: ALL,
    })
    expect(threadContext.rightFileStart).toEqual({ line: 30, offset: 1 })
    expect(threadContext.rightFileEnd).toEqual({ line: 32, offset: 26 })
    expect(threadContext.leftFileStart).toBeNull()
  })

  test('left side on a deleted line uses leftFile*', () => {
    const { threadContext } = toThreadContext({
      file: modified,
      side: 'deletions',
      startLine: 31,
      endLine: 31,
      endLineLength: 26,
      comparison: ALL,
    })
    expect(threadContext.leftFileStart).toEqual({ line: 31, offset: 1 })
    expect(threadContext.leftFileEnd).toEqual({ line: 31, offset: 1 })
    expect(threadContext.rightFileStart).toBeNull()
    expect(threadContext.rightFileEnd).toBeNull()
  })

  test('added files anchor to the new version, deleted files to the old one', () => {
    const onAdded = toThreadContext({
      file: added,
      side: 'deletions',
      startLine: 2,
      endLine: 2,
      endLineLength: 5,
      comparison: ALL,
    })
    expect(onAdded.threadContext.rightFileEnd).toEqual({ line: 2, offset: 1 })
    expect(onAdded.threadContext.leftFileEnd).toBeNull()
    expect(onAdded.pullRequestThreadContext.changeTrackingId).toBe(4)
    const onDeleted = toThreadContext({
      file: deleted,
      side: 'additions',
      startLine: 1,
      endLine: 2,
      endLineLength: 3,
      comparison: ALL,
    })
    expect(onDeleted.threadContext.filePath).toBe('/src/gone.js')
    expect(onDeleted.threadContext.leftFileStart).toEqual({ line: 1, offset: 1 })
    expect(onDeleted.threadContext.leftFileEnd).toEqual({ line: 2, offset: 4 })
    expect(onDeleted.threadContext.rightFileStart).toBeNull()
  })

  test('file-level: a path and no positions', () => {
    expect(toThreadContext({ file: modified, comparison: ALL })).toEqual({
      threadContext: {
        filePath: '/src/client/retry.ts',
        leftFileStart: null,
        leftFileEnd: null,
        rightFileStart: null,
        rightFileEnd: null,
      },
      pullRequestThreadContext: {
        changeTrackingId: 3,
        iterationContext: { firstComparingIteration: 4, secondComparingIteration: 4 },
      },
    })
  })

  test('all changes → { N, N }; since update k → { k, N }', () => {
    const line = { file: modified, side: 'additions' as const, startLine: 1, endLine: 1 }
    expect(
      toThreadContext({ ...line, endLineLength: 1, comparison: ALL }).pullRequestThreadContext
        .iterationContext,
    ).toEqual({ firstComparingIteration: 4, secondComparingIteration: 4 })
    expect(
      toThreadContext({ ...line, endLineLength: 1, comparison: SINCE_2 }).pullRequestThreadContext
        .iterationContext,
    ).toEqual({ firstComparingIteration: 2, secondComparingIteration: 4 })
  })

  test('a reversed range is put in order', () => {
    const { threadContext } = toThreadContext({
      file: modified,
      side: 'additions',
      startLine: 9,
      endLine: 7,
      endLineLength: 3,
      comparison: ALL,
    })
    expect(threadContext.rightFileStart?.line).toBe(7)
    expect(threadContext.rightFileEnd?.line).toBe(9)
  })
})

describe('normalizeSelection', () => {
  test('one side: lines in order, whichever way it was dragged', () => {
    expect(normalizeSelection({ start: 12, end: 10, side: 'additions' })).toEqual({
      side: 'additions',
      startLine: 10,
      endLine: 12,
    })
    expect(normalizeSelection({ start: 4, end: 4 })).toEqual({
      side: 'additions',
      startLine: 4,
      endLine: 4,
    })
  })

  test('across both sides: the side and line where the selection ended', () => {
    expect(
      normalizeSelection({ start: 31, side: 'deletions', end: 33, endSide: 'additions' }),
    ).toEqual({ side: 'additions', startLine: 33, endLine: 33 })
    expect(
      normalizeSelection({ start: 33, side: 'additions', end: 30, endSide: 'deletions' }),
    ).toEqual({ side: 'deletions', startLine: 30, endLine: 30 })
  })
})

describe('round trip: a created thread reads back to the same side and end line', () => {
  const cases: [string, ChangedFile, DiffSide, number, number, ThreadComparison][] = [
    ['right single line, all changes', modified, 'additions', 30, 30, ALL],
    ['right range, all changes', modified, 'additions', 30, 32, ALL],
    ['left single line, all changes', modified, 'deletions', 31, 31, ALL],
    ['left range, all changes', modified, 'deletions', 5, 9, ALL],
    ['right single line, since update', modified, 'additions', 12, 12, SINCE_2],
    ['right range, since update', modified, 'additions', 12, 15, SINCE_2],
    ['left single line, since update', modified, 'deletions', 3, 3, SINCE_2],
    ['left range, since update', modified, 'deletions', 3, 6, SINCE_2],
    ['added file', added, 'additions', 1, 2, ALL],
    ['deleted file', deleted, 'deletions', 1, 1, SINCE_2],
  ]
  test.each(cases)('%s', (_name, file, side, startLine, endLine, comparison) => {
    const context = toThreadContext({
      file,
      side,
      startLine,
      endLine,
      endLineLength: 20,
      comparison,
    })
    expect(anchorThread(readBack(context))).toEqual({
      kind: 'line',
      path: file.path,
      side,
      lineNumber: endLine,
      startLineNumber: startLine,
    })
  })

  test('file-level', () => {
    expect(anchorThread(readBack(toThreadContext({ file: modified, comparison: ALL })))).toEqual({
      kind: 'file',
      path: modified.path,
    })
  })
})

describe('composer annotations', () => {
  const file: ChangedFile = {
    path: 'src/a.ts',
    change: 'modified',
    objectId: 'n',
    originalObjectId: 'o',
    changeTrackingId: 1,
  }
  const text = (lines: string[]): SideContent => ({
    state: 'loaded',
    content: { kind: 'text', text: `${lines.join('\n')}\n` },
  })
  const old = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`)
  const next = [...old]
  next[9] = 'changed ten'
  const fileDiff = buildFileDiff(file, text(old), text(next), null)

  test('first changed line and line text', () => {
    if (fileDiff === null) throw new Error('no diff')
    expect(firstChangedLine(fileDiff)).toEqual({ side: 'additions', lineNumber: 10 })
    expect(lineTextOf(fileDiff, 'additions', 10)).toBe('changed ten')
    expect(lineTextOf(fileDiff, 'deletions', 10)).toBe('line 10')
    expect(lineTextOf(fileDiff, 'additions', 99)).toBeNull()
  })

  test('composers come first, under their line, or above the file when the line is not shown', () => {
    const item = buildDiffItem({
      file,
      fileDiff,
      notice: null,
      threads: [],
      collapsed: false,
      version: 1,
      composers: [
        {
          key: 'a',
          anchor: { kind: 'line', path: file.path, side: 'additions', startLine: 9, endLine: 10 },
        },
        {
          key: 'b',
          anchor: { kind: 'line', path: file.path, side: 'deletions', startLine: 1, endLine: 1 },
        },
        { key: 'c', anchor: { kind: 'file', path: file.path } },
      ],
    })
    expect(
      item.annotations?.map((annotation) => [
        annotation.side,
        annotation.lineNumber,
        annotation.metadata.kind,
      ]),
    ).toEqual([
      ['additions', 10, 'composer'],
      ['additions', 0, 'composer'],
      ['additions', 0, 'composer'],
    ])
  })
})
