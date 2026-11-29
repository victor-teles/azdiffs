import { describe, expect, test } from 'bun:test'
import type { CommentThread, IterationChange } from '@azdiffs/azure-devops'
import {
  buildChangeSet,
  type ChangedFile,
  changeKind,
  compareTreePaths,
  toChangedFile,
} from './change-set.ts'
import { createContentQueue } from './content-queue.ts'
import {
  buildDiffItem,
  buildFileDiff,
  diffStats,
  type FileNotice,
  fileNotice,
  filterThreads,
  isLineRendered,
  type SideContent,
  threadsByPath,
} from './diff-items.ts'
import { decodeFileContent, MAX_DIFF_BYTES, MAX_LINE_LENGTH } from './file-content.ts'
import { isGeneratedFile } from './generated-files.ts'
import { anchorThread } from './thread-anchors.ts'
import { type FileSummary, sumTotals } from './use-diff-items.ts'
import { createViewedStore, type KeyValueStorage } from './viewed-store.ts'

// Hand-written fixtures only: no real organization, person, or code.

function change(extra: Partial<IterationChange> & { path: string }): IterationChange {
  return {
    changeTrackingId: 1,
    changeId: 1,
    changeType: 'edit',
    originalPath: null,
    objectId: 'new-blob',
    originalObjectId: null,
    ...extra,
  }
}

describe('change-set', () => {
  test.each([
    ['add', 'added'],
    ['edit', 'modified'],
    ['delete', 'deleted'],
    ['rename', 'renamed'],
    ['edit, rename', 'renamed'],
    ['Edit, Rename', 'renamed'],
    ['sourceRename, edit', 'renamed'],
    ['delete, sourceRename', 'deleted'],
    ['undelete', 'added'],
    ['encoding', 'modified'],
    ['edit, encoding', 'modified'],
    ['merge, edit', 'modified'],
    ['none', 'modified'],
  ] as const)('changeType %p → %p', (flags, kind) => {
    expect(changeKind(flags)).toBe(kind)
  })

  test('a rename keeps both paths and both blob ids', () => {
    expect(
      toChangedFile(
        change({
          path: '/src/new.ts',
          originalPath: '/src/old.ts',
          changeType: 'edit, rename',
          originalObjectId: 'old-blob',
          changeTrackingId: 4,
        }),
      ),
    ).toEqual({
      path: 'src/new.ts',
      originalPath: 'src/old.ts',
      change: 'renamed',
      objectId: 'new-blob',
      originalObjectId: 'old-blob',
      changeTrackingId: 4,
    })
  })

  test('a rename without its old path is shown as an edit', () => {
    expect(toChangedFile(change({ path: '/a.ts', changeType: 'rename' }))?.change).toBe('modified')
  })

  test('a delete keeps the reported blob as the old version', () => {
    expect(
      toChangedFile(change({ path: '/gone.ts', changeType: 'delete', objectId: 'old' })),
    ).toEqual({ path: 'gone.ts', change: 'deleted', originalObjectId: 'old', changeTrackingId: 1 })
  })

  test('entries without a blob (folders, submodules) are skipped', () => {
    expect(toChangedFile(change({ path: '/src', objectId: null }))).toBeNull()
  })

  test('concatenated pages become one list in tree order, without repeats', () => {
    const set = buildChangeSet({
      baseCommit: 'base',
      targetCommit: 'target',
      entries: [
        change({ path: '/README.md' }),
        change({ path: '/src/z.ts' }),
        change({ path: '/src/lib/b.ts' }),
        change({ path: '/src/file10.ts' }),
        change({ path: '/src/file2.ts' }),
        change({ path: '/a/deep/x.ts' }),
        change({ path: '/src/z.ts' }),
        change({ path: '/folder', objectId: null }),
      ],
    })
    expect(set.baseCommit).toBe('base')
    expect(set.files.map((file) => file.path)).toEqual([
      'a/deep/x.ts',
      'src/lib/b.ts',
      'src/file2.ts',
      'src/file10.ts',
      'src/z.ts',
      'README.md',
    ])
  })

  test('tree order puts directories before files at every level', () => {
    expect(compareTreePaths('src/a.ts', 'src/a/b.ts')).toBeGreaterThan(0)
    expect(compareTreePaths('B/x.ts', 'a.ts')).toBeLessThan(0)
  })
})

describe('file-content', () => {
  const utf8 = (text: string) => new TextEncoder().encode(text)

  test('UTF-8, with and without a byte-order mark', () => {
    expect(decodeFileContent(utf8('héllo\n'))).toEqual({ kind: 'text', text: 'héllo\n' })
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('hi')])
    expect(decodeFileContent(bom)).toEqual({ kind: 'text', text: 'hi' })
  })

  test('UTF-16 LE and BE by byte-order mark', () => {
    const le = new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0xe9, 0x00, 0x0a, 0x00])
    expect(decodeFileContent(le)).toEqual({ kind: 'text', text: 'hé\n' })
    const be = new Uint8Array([0xfe, 0xff, 0x00, 0x68, 0x00, 0xe9])
    expect(decodeFileContent(be)).toEqual({ kind: 'text', text: 'hé' })
  })

  test('a NUL byte in the first 8 KB means binary', () => {
    expect(decodeFileContent(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toEqual({
      kind: 'binary',
    })
    const late = new Uint8Array(9000).fill(0x61)
    late[8500] = 0
    expect(decodeFileContent(late).kind).toBe('text')
  })

  test('size and line-length limits, and ignoring them', () => {
    const big = new Uint8Array(MAX_DIFF_BYTES + 1).fill(0x61)
    expect(decodeFileContent(big)).toEqual({
      kind: 'too-large',
      reason: 'size',
      bytes: MAX_DIFF_BYTES + 1,
    })
    expect(decodeFileContent(big, { ignoreLimits: true }).kind).toBe('text')
    const longLine = utf8(`short\n${'x'.repeat(MAX_LINE_LENGTH + 1)}\nshort`)
    expect(decodeFileContent(longLine)).toMatchObject({ kind: 'too-large', reason: 'long-line' })
    expect(decodeFileContent(utf8('x'.repeat(MAX_LINE_LENGTH))).kind).toBe('text')
  })

  test('an empty file is empty text', () => {
    expect(decodeFileContent(new Uint8Array())).toEqual({ kind: 'text', text: '' })
  })
})

let nextThreadId = 1
function thread(extra: Partial<CommentThread> = {}): CommentThread {
  return {
    id: nextThreadId++,
    status: 'active',
    isDeleted: false,
    publishedDate: '2026-11-20T10:00:00.000Z',
    lastUpdatedDate: null,
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: { id: 'u', displayName: 'Ada Example' },
        content: 'A comment',
        commentType: 'text',
        publishedDate: null,
        lastUpdatedDate: null,
        isDeleted: false,
        likes: 0,
      },
    ],
    threadContext: null,
    pullRequestThreadContext: null,
    identities: [],
    ...extra,
  }
}

const at = (line: number, offset = 1) => ({ line, offset })
function fileContext(context: Partial<NonNullable<CommentThread['threadContext']>> = {}) {
  return {
    filePath: '/src/a.ts',
    leftFileStart: null,
    leftFileEnd: null,
    rightFileStart: null,
    rightFileEnd: null,
    ...context,
  }
}

describe('thread-anchors', () => {
  test('right side anchors at the end line', () => {
    expect(
      anchorThread(
        thread({ threadContext: fileContext({ rightFileStart: at(3), rightFileEnd: at(5, 9) }) }),
      ),
    ).toEqual({
      kind: 'line',
      path: 'src/a.ts',
      side: 'additions',
      lineNumber: 5,
      startLineNumber: 3,
    })
  })

  test('left side only anchors on the deletions side', () => {
    expect(
      anchorThread(
        thread({ threadContext: fileContext({ leftFileStart: at(7), leftFileEnd: at(7, 20) }) }),
      ),
    ).toMatchObject({ kind: 'line', side: 'deletions', lineNumber: 7, startLineNumber: 7 })
  })

  test('file-level, pull-request-level, system and deleted threads', () => {
    expect(anchorThread(thread({ threadContext: fileContext() }))).toEqual({
      kind: 'file',
      path: 'src/a.ts',
    })
    expect(anchorThread(thread())).toEqual({ kind: 'pull-request' })
    const system = thread({ status: null })
    const first = system.comments[0]
    if (first !== undefined) first.commentType = 'system'
    expect(anchorThread(system)).toEqual({ kind: 'system' })
    expect(anchorThread(thread({ isDeleted: true, threadContext: fileContext() }))).toEqual({
      kind: 'deleted',
    })
    const allDeleted = thread({ threadContext: fileContext() })
    for (const comment of allDeleted.comments) comment.isDeleted = true
    expect(anchorThread(allDeleted)).toEqual({ kind: 'deleted' })
  })
})

describe('diff-items', () => {
  const text = (value: string): SideContent => ({
    state: 'loaded',
    content: { kind: 'text', text: value },
  })
  const lines = (count: number, change?: [number, string]) =>
    `${Array.from({ length: count }, (_, index) =>
      change !== undefined && change[0] === index + 1 ? change[1] : `line ${index + 1}`,
    ).join('\n')}\n`
  const modified: ChangedFile = {
    path: 'src/a.ts',
    change: 'modified',
    objectId: 'new',
    originalObjectId: 'old',
    changeTrackingId: 1,
  }

  test('added and deleted files have one side', () => {
    const added = buildFileDiff(
      { path: 'n.ts', change: 'added', objectId: 'b', changeTrackingId: 1 },
      { state: 'absent' },
      text('a\nb\n'),
      'base',
    )
    expect(added?.type).toBe('new')
    expect(added === null ? null : diffStats(added)).toEqual({ additions: 2, deletions: 0 })
    const deleted = buildFileDiff(
      { path: 'd.ts', change: 'deleted', originalObjectId: 'o', changeTrackingId: 1 },
      text('x\n'),
      { state: 'absent' },
      'base',
    )
    expect(deleted?.type).toBe('deleted')
  })

  test('renames with and without edits', () => {
    const file: ChangedFile = {
      ...modified,
      path: 'src/b.ts',
      originalPath: 'src/a.ts',
      change: 'renamed',
    }
    expect(buildFileDiff(file, text('same\n'), text('same\n'), 'base')?.type).toBe('rename-pure')
    const edited = buildFileDiff(file, text('one\n'), text('two\n'), 'base')
    expect(edited?.type).toBe('rename-changed')
    expect(edited?.prevName).toBe('src/a.ts')
    expect(edited?.cacheKey).toBeDefined()
  })

  test('a placeholder becomes the loaded diff with a higher version', () => {
    const placeholder = buildDiffItem({
      file: modified,
      fileDiff: null,
      notice: { kind: 'loading' },
      threads: [],
      collapsed: false,
      version: 1,
    })
    expect(placeholder.id).toBe('src/a.ts')
    expect(placeholder.fileDiff.hunks).toEqual([])
    expect(placeholder.annotations?.[0]?.metadata).toMatchObject({
      kind: 'file',
      notice: { kind: 'loading' },
    })
    const loaded = buildDiffItem({
      file: modified,
      fileDiff: buildFileDiff(modified, text(lines(3)), text(lines(3, [2, 'two'])), 'base'),
      notice: null,
      threads: [],
      collapsed: false,
      version: (placeholder.version ?? 0) + 1,
    })
    expect(loaded.id).toBe(placeholder.id)
    expect(loaded.version).toBe(2)
    expect(loaded.annotations).toEqual([])
  })

  test('threads on the same line group oldest first; off-diff threads fall back to the file', () => {
    const fileDiff = buildFileDiff(
      modified,
      text(lines(40)),
      text(lines(40, [10, 'changed'])),
      'base',
    )
    if (fileDiff === null) throw new Error('expected a diff')
    const newer = thread({
      publishedDate: '2026-11-22T00:00:00.000Z',
      threadContext: fileContext({ rightFileStart: at(10), rightFileEnd: at(10) }),
    })
    const older = thread({
      publishedDate: '2026-11-21T00:00:00.000Z',
      threadContext: fileContext({ rightFileStart: at(9), rightFileEnd: at(10) }),
    })
    const far = thread({
      threadContext: fileContext({ rightFileStart: at(30), rightFileEnd: at(30) }),
    })
    const fileLevel = thread({ threadContext: fileContext() })
    const grouped = threadsByPath([newer, far, older, fileLevel])
    const item = buildDiffItem({
      file: modified,
      fileDiff,
      notice: null,
      threads: grouped.get('src/a.ts') ?? [],
      collapsed: false,
      version: 1,
    })
    const [top, line] = item.annotations ?? []
    expect(line).toEqual({
      side: 'additions',
      lineNumber: 10,
      metadata: { kind: 'threads', threads: [older, newer] },
    })
    expect(top?.lineNumber).toBe(0)
    expect(top?.metadata).toEqual({
      kind: 'file',
      notice: null,
      threads: [fileLevel],
      offDiff: [{ side: 'additions', lineNumber: 30, threads: [far] }],
    })
  })

  test('a line counts as rendered inside a hunk or a gap of one line', () => {
    const fileDiff = buildFileDiff(modified, text(lines(40)), text(lines(40, [10, 'x'])), 'b')
    if (fileDiff === null) throw new Error('expected a diff')
    expect(isLineRendered(fileDiff, 'additions', 10)).toBe(true)
    expect(isLineRendered(fileDiff, 'additions', 7)).toBe(true)
    expect(isLineRendered(fileDiff, 'additions', 2)).toBe(false)
    expect(isLineRendered(fileDiff, 'deletions', 13)).toBe(true)
    expect(isLineRendered(fileDiff, 'additions', 41)).toBe(false)
  })

  test('the file state follows both sides', () => {
    const cases: [SideContent, SideContent, FileNotice | null][] = [
      [{ state: 'pending' }, text('a'), { kind: 'loading' }],
      [
        { state: 'error', message: 'HTTP 500' },
        { state: 'pending' },
        { kind: 'error', message: 'HTTP 500' },
      ],
      [{ state: 'absent' }, { state: 'loaded', content: { kind: 'binary' } }, { kind: 'binary' }],
      [text('a'), text('b'), null],
    ]
    for (const [oldSide, newSide, notice] of cases)
      expect(fileNotice(oldSide, newSide)).toEqual(notice)
  })

  test('hiding whitespace leaves added and deleted files as they are', () => {
    const added: ChangedFile = { path: 'n.ts', change: 'added', objectId: 'b', changeTrackingId: 1 }
    const deleted: ChangedFile = {
      path: 'd.ts',
      change: 'deleted',
      originalObjectId: 'o',
      changeTrackingId: 1,
    }
    const hide = { hideWhitespace: true }
    expect(buildFileDiff(added, { state: 'absent' }, text('  a\n'), 'base', hide)).toEqual(
      buildFileDiff(added, { state: 'absent' }, text('  a\n'), 'base'),
    )
    expect(buildFileDiff(deleted, text('  x\n'), { state: 'absent' }, 'base', hide)).toEqual(
      buildFileDiff(deleted, text('  x\n'), { state: 'absent' }, 'base'),
    )
  })

  test('a thread on a line whose change is hidden moves to the top of the file', () => {
    const oldText = lines(40)
    const newText = lines(40, [10, 'changed']).replace('line 30\n', '    line 30\n')
    const onReal = thread({
      threadContext: fileContext({ rightFileStart: at(10), rightFileEnd: at(10) }),
    })
    const onHidden = thread({
      threadContext: fileContext({ rightFileStart: at(30), rightFileEnd: at(30) }),
    })
    const threads = threadsByPath([onHidden, onReal]).get('src/a.ts') ?? []
    const item = (hideWhitespace: boolean) => {
      const fileDiff = buildFileDiff(modified, text(oldText), text(newText), 'base', {
        hideWhitespace,
      })
      if (fileDiff === null) throw new Error('expected a diff')
      return {
        fileDiff,
        item: buildDiffItem({
          file: modified,
          fileDiff,
          notice: null,
          threads,
          collapsed: false,
          version: 1,
        }),
      }
    }

    const shown = item(false)
    expect(isLineRendered(shown.fileDiff, 'additions', 30)).toBe(true)
    expect(shown.item.annotations).toEqual([
      { side: 'additions', lineNumber: 10, metadata: { kind: 'threads', threads: [onReal] } },
      { side: 'additions', lineNumber: 30, metadata: { kind: 'threads', threads: [onHidden] } },
    ])

    const hidden = item(true)
    expect(isLineRendered(hidden.fileDiff, 'additions', 30)).toBe(false)
    expect(hidden.item.annotations).toEqual([
      {
        side: 'additions',
        lineNumber: 0,
        metadata: {
          kind: 'file',
          notice: null,
          threads: [],
          offDiff: [{ side: 'additions', lineNumber: 30, threads: [onHidden] }],
        },
      },
      { side: 'additions', lineNumber: 10, metadata: { kind: 'threads', threads: [onReal] } },
    ])
  })

  test('totals add up computed files and say when whitespace is hidden', () => {
    const summary = (stats: FileSummary['stats'], whitespaceHidden = false): FileSummary => ({
      file: modified,
      notice: null,
      stats,
      threadCount: 0,
      whitespaceHidden,
    })
    expect(
      sumTotals([
        summary({ additions: 2, deletions: 1 }),
        summary(null),
        summary({ additions: 3, deletions: 0 }),
      ]),
    ).toEqual({ additions: 5, deletions: 1, whitespaceHidden: false })
    expect(
      sumTotals([
        summary({ additions: 2, deletions: 1 }),
        summary({ additions: 0, deletions: 0 }, true),
      ]),
    ).toEqual({ additions: 2, deletions: 1, whitespaceHidden: true })
    expect(sumTotals([])).toEqual({ additions: 0, deletions: 0, whitespaceHidden: false })
  })

  test('comment filter', () => {
    const active = thread({ status: 'active' })
    const fixed = thread({ status: 'fixed' })
    expect(filterThreads([active, fixed], 'all')).toEqual([active, fixed])
    expect(filterThreads([active, fixed], 'active')).toEqual([active])
    expect(filterThreads([active, fixed], 'hidden')).toEqual([])
  })
})

describe('viewed-store', () => {
  function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
    const data = new Map<string, string>()
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    }
  }
  const scope = { organization: 'Contoso', repositoryId: 'REPO-1', pullRequestId: 7 }
  const file: ChangedFile = {
    path: 'a.ts',
    change: 'modified',
    objectId: 'v1',
    changeTrackingId: 1,
  }

  test('viewed only while the objectId matches, and it survives a reload', () => {
    const storage = memoryStorage()
    const store = createViewedStore(storage, scope)
    let notified = 0
    store.subscribe(() => notified++)
    store.setViewed(file, true)
    expect(store.isViewed(file)).toBe(true)
    expect(notified).toBe(1)
    const reloaded = createViewedStore(storage, scope)
    expect(reloaded.isViewed(file)).toBe(true)
    expect(reloaded.isViewed({ ...file, objectId: 'v2' })).toBe(false)
    reloaded.setViewed(file, false)
    expect(storage.data.size).toBe(0)
  })

  test('isolated per pull request and per repository id', () => {
    const storage = memoryStorage()
    createViewedStore(storage, scope).setViewed(file, true)
    expect(createViewedStore(storage, { ...scope, pullRequestId: 8 }).isViewed(file)).toBe(false)
    expect(createViewedStore(storage, { ...scope, repositoryId: 'REPO-2' }).isViewed(file)).toBe(
      false,
    )
    expect([...storage.data.keys()]).toEqual(['azdiffs:viewed:contoso:repo-1:7'])
  })

  test('unreadable storage is treated as empty', () => {
    const storage = memoryStorage()
    storage.data.set('azdiffs:viewed:contoso:repo-1:7', '{not json')
    expect(createViewedStore(storage, scope).isViewed(file)).toBe(false)
  })
})

describe('generated-files', () => {
  test.each([
    ['bun.lock', true],
    ['package-lock.json', true],
    ['web/pnpm-lock.yaml', true],
    ['yarn.lock', true],
    ['Cargo.lock', true],
    ['src/App/packages.lock.json', true],
    ['poetry.lock', true],
    ['app.min.js', true],
    ['styles/site.min.css', true],
    ['__snapshots__/a.test.ts.snap', true],
    ['Form1.Designer.cs', true],
    ['obj/Model.g.cs', true],
    ['dist/index.js', true],
    ['packages/x/node_modules/y/index.js', true],
    ['src/unlock.ts', false],
    ['lock.md', false],
    ['package.json', false],
    ['src/min.js', false],
    ['styles/site.css', false],
    ['snapshot.ts', false],
    ['Designer.ts', false],
    ['src/g.cs', false],
    ['distribution/index.js', false],
    ['docs/dist.md', false],
  ] as const)('%p → %p', (path, generated) => {
    expect(isGeneratedFile(path)).toBe(generated)
  })
})

describe('content-queue', () => {
  test('at most 6 at once, in order, with prioritized keys first; dispose aborts', async () => {
    const started: string[] = []
    const aborted: string[] = []
    let inFlight = 0
    let maxInFlight = 0
    const releases: (() => void)[] = []
    const queue = createContentQueue({
      run: (key, signal) =>
        new Promise<void>((resolve) => {
          started.push(key)
          inFlight++
          maxInFlight = Math.max(maxInFlight, inFlight)
          signal.addEventListener('abort', () => aborted.push(key))
          releases.push(() => {
            inFlight--
            resolve()
          })
        }),
    })
    queue.add(Array.from({ length: 20 }, (_, index) => `f${index}`))
    expect(started).toEqual(['f0', 'f1', 'f2', 'f3', 'f4', 'f5'])
    queue.prioritize(['f15', 'f2'])
    expect(queue.pending()[0]).toBe('f15')
    releases.shift()?.()
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(started[6]).toBe('f15')
    expect(maxInFlight).toBe(6)
    queue.add(['f0'])
    expect(queue.pending()).not.toContain('f0')
    queue.dispose()
    expect(aborted.length).toBe(6)
    expect(queue.pending()).toEqual([])
  })
})
