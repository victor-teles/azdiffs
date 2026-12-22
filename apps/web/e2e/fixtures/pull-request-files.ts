// Hand-written Azure DevOps answers for the Files tab: iterations, changes, threads and
// file contents. No real organization, person, or code.

import { SEARCH_BLOBS, searchFiles } from './review-guide.ts'

export const REPOSITORY_ID = '00000000-0000-4000-8000-0000000000c1'
export const BASE_COMMIT = 'c'.repeat(40)
const TARGET_COMMIT = '2'.repeat(40)

const author = (name: string, id: string) => ({
  displayName: name,
  id: `00000000-0000-4000-8000-0000000000${id}`,
  uniqueName: `${name.toLowerCase().replace(/ /g, '.')}@example.test`,
})
const ADA = author('Ada Reviewer', 'a1')
const LIN = author('Lin Author', 'a2')

// --- the small pull request (1234) --------------------------------------------

const retryLines = (variant: 'base' | 'v1' | 'v2' | 'v3' | 'v4' | 'v5'): string => {
  const lines = Array.from(
    { length: 60 },
    (_, index) => `export const setting${index + 1} = ${index + 1}`,
  )
  lines[0] = "import { sleep } from './sleep'"
  if (variant !== 'base') {
    lines[29] = 'export const attempts = 5 // retried with backoff'
    lines[30] = 'export const delayMs = 250'
  }
  if (variant >= 'v2') lines[31] = 'export const backoff = 2'
  if (variant >= 'v3') lines[45] = 'export const jitter = true'
  if (variant >= 'v4') lines[46] = 'export const cap = 8'
  if (variant >= 'v5') lines[47] = 'export const quiet = false'
  return `${lines.join('\n')}\n`
}

/**
 * The whitespace scenario's retry.ts: update 2 plus changes that are only whitespace, far
 * from the real change at lines 30–32 (line 10 reindented, line 50 with trailing spaces).
 */
const retryWithWhitespace = (): string => {
  const lines = retryLines('v2').split('\n')
  lines[9] = `    ${lines[9]}`
  lines[49] = `${lines[49]}   `
  return lines.join('\n')
}

/** A file whose only change is whitespace: reindented and converted to CRLF. */
const formatOld = `export function format(value: number): string {\n  return value.toFixed(2)\n}\n`
const formatNew = `export function format(value: number): string {\r\n    return value.toFixed(2)\r\n}\r\n`

const httpOld = `export function request(url: string) {\n  return fetch(url)\n}\n`
const httpNew = `export function request(url: string, init?: RequestInit) {\n  return fetch(url, init)\n}\n`

/** Blob id → contents (a string, or bytes for the binary file). */
export const BLOBS: Readonly<Record<string, string | Uint8Array>> = {
  'blob-retry-v1': retryLines('v1'),
  'blob-retry-v2': retryLines('v2'),
  'blob-retry-v3': retryLines('v3'),
  'blob-retry-v4': retryLines('v4'),
  'blob-retry-v5': retryLines('v5'),
  'blob-backoff': `export function backoff(attempt: number): number {\n  return 2 ** attempt * 100\n}\n`,
  'blob-legacy': `module.exports = function retry(task) {\n  return task()\n}\n`,
  'blob-http-old': httpOld,
  'blob-http-new': httpNew,
  'blob-logo': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
  'blob-lock-old': `# fixture lockfile\nlockfileVersion: 1\n`,
  'blob-lock-new': `# fixture lockfile\nlockfileVersion: 2\n`,
  'blob-retry-ws': retryWithWhitespace(),
  'blob-format-old': formatOld,
  'blob-format-new': formatNew,
  ...SEARCH_BLOBS,
}

/** Path at a commit → contents (old sides Azure DevOps reports no blob id for). */
export const ITEMS: Readonly<Record<string, string>> = {
  [`${BASE_COMMIT}:/src/client/retry.ts`]: retryLines('base'),
}

/**
 * The source branch's files at each iteration's head commit (what the branch holds when a
 * suggestion is applied), path → contents.
 */
export function headFiles(): Record<string, string> {
  const files: Record<string, string> = {}
  const heads: [string, 'v1' | 'v2' | 'v3'][] = [
    ['a'.repeat(40), 'v1'],
    ['1'.repeat(40), 'v2'],
    ['3'.repeat(40), 'v3'],
  ]
  for (const [commit, variant] of heads) {
    files[`${commit}:/src/client/retry.ts`] = retryLines(variant)
    files[`${commit}:/src/client/backoff.ts`] = BLOBS['blob-backoff'] as string
  }
  return files
}

/** Each update's head commit, the first one first. */
const HEADS = ['a', '1', '3', '4', '5'].map((digit) => digit.repeat(40))

/** The source branch's latest commit for a scenario (its last iteration's source commit). */
export function latestSourceCommit(scenario: FilesScenario): string {
  return HEADS[scenario.iterations - 1] as string
}

export interface FilesScenario {
  /** 2 (default) or more: later pushes that each change src/client/retry.ts again. */
  iterations: 2 | 3 | 4 | 5
  /** Rewrites the list of updates: a rebase, a lost update… */
  editIterations?: (list: FixtureIteration[]) => FixtureIteration[]
  /**
   * Whitespace-only changes: retry.ts also gets some (lines 10 and 50), and
   * src/client/format.ts changes only whitespace. Off: every answer is as without it.
   */
  whitespace?: boolean
  /** The fictional search change of fixtures/review-guide.ts instead of the retry one. */
  search?: boolean
}

export interface FixtureIteration {
  id: number
  description: string
  author: typeof LIN
  createdDate: string
  reason: string
  sourceRefCommit: { commitId: string }
  targetRefCommit: { commitId: string }
  commonRefCommit: { commitId: string }
}

export function iterations(scenario: FilesScenario) {
  const all: FixtureIteration[] = [
    {
      id: 1,
      description: 'First version',
      author: LIN,
      createdDate: '2026-11-20T10:00:00Z',
      reason: 'create',
      sourceRefCommit: { commitId: 'a'.repeat(40) },
      targetRefCommit: { commitId: TARGET_COMMIT },
      commonRefCommit: { commitId: BASE_COMMIT },
    },
    {
      id: 2,
      description: 'Add backoff',
      author: LIN,
      createdDate: '2026-11-21T10:00:00Z',
      reason: 'push',
      sourceRefCommit: { commitId: '1'.repeat(40) },
      targetRefCommit: { commitId: TARGET_COMMIT },
      commonRefCommit: { commitId: BASE_COMMIT },
    },
    {
      id: 3,
      description: 'Add jitter',
      author: LIN,
      createdDate: '2026-11-22T10:00:00Z',
      reason: 'push',
      sourceRefCommit: { commitId: '3'.repeat(40) },
      targetRefCommit: { commitId: TARGET_COMMIT },
      commonRefCommit: { commitId: BASE_COMMIT },
    },
    ...[4, 5].map((id) => ({
      id,
      description: `Update ${id}`,
      author: LIN,
      createdDate: `2026-11-2${id - 1}T10:00:00Z`,
      reason: 'push',
      sourceRefCommit: { commitId: HEADS[id - 1] as string },
      targetRefCommit: { commitId: TARGET_COMMIT },
      commonRefCommit: { commitId: BASE_COMMIT },
    })),
  ]
  const value = all.slice(0, scenario.iterations)
  const edited = scenario.editIterations?.(value) ?? value
  return { count: edited.length, value: edited }
}

const entry = (
  changeTrackingId: number,
  changeType: string,
  path: string,
  objectId: string | null,
  extra: { originalObjectId?: string; originalPath?: string } = {},
) => ({
  changeTrackingId,
  changeId: changeTrackingId,
  changeType,
  ...(extra.originalPath === undefined ? {} : { originalPath: extra.originalPath }),
  item: {
    path,
    ...(objectId === null ? {} : { objectId }),
    ...(extra.originalObjectId === undefined ? {} : { originalObjectId: extra.originalObjectId }),
  },
})

export function changes(scenario: FilesScenario, iteration: number, compareTo: number) {
  if (scenario.search === true) {
    return {
      changeEntries: searchFiles(iteration, compareTo).map(([path, type, blob, old], index) =>
        entry(
          index + 1,
          type,
          `/${path}`,
          blob,
          old === undefined ? {} : { originalObjectId: old },
        ),
      ),
    }
  }
  const latestRetry = `blob-retry-v${iteration}`
  if (compareTo > 0) {
    // Since update k: only retry.ts changed after update 1.
    const previous = `blob-retry-v${compareTo}`
    return {
      changeEntries: [
        entry(1, 'edit', '/src/client/retry.ts', latestRetry, { originalObjectId: previous }),
      ],
    }
  }
  const whitespace = scenario.whitespace === true
  return {
    changeEntries: [
      entry(1, 'edit', '/src/client/retry.ts', whitespace ? 'blob-retry-ws' : latestRetry),
      entry(2, 'add', '/src/client/backoff.ts', 'blob-backoff'),
      entry(3, 'delete', '/src/legacy/old-client.js', 'blob-legacy'),
      entry(4, 'edit, rename', '/src/client/http.ts', 'blob-http-new', {
        originalObjectId: 'blob-http-old',
        originalPath: '/src/http-client.ts',
      }),
      entry(5, 'add', '/assets/logo.png', 'blob-logo'),
      entry(6, 'edit', '/bun.lock', 'blob-lock-new', { originalObjectId: 'blob-lock-old' }),
      {
        changeTrackingId: 7,
        changeId: 7,
        changeType: 'edit',
        item: { path: '/src/client', isFolder: true, gitObjectType: 'tree' },
      },
      ...(whitespace
        ? [
            entry(8, 'edit', '/src/client/format.ts', 'blob-format-new', {
              originalObjectId: 'blob-format-old',
            }),
          ]
        : []),
    ],
    nextSkip: 0,
    nextTop: 0,
  }
}

const comment = (
  id: number,
  by: typeof ADA,
  content: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  parentCommentId: id === 1 ? 0 : 1,
  author: by,
  content,
  publishedDate: '2026-11-21T12:00:00Z',
  lastUpdatedDate: '2026-11-21T12:00:00Z',
  commentType: 'text',
  usersLiked: [],
  ...extra,
})

const position = (line: number, offset = 1) => ({ line, offset })

export const THREAD_TEXT = {
  line: 'Should attempts come from the configuration?',
  reply: 'Good point, will follow up.',
  multiLine: 'These three settings belong together.',
  leftSide: 'Why was the old delay removed?',
  fileLevel: 'The rename makes sense.',
  resolved: 'Consider a cap on the delay.',
  system: 'Fixture Reviewer voted 10',
  pullRequest: 'General discussion about the whole pull request.',
  deleted: 'This thread was deleted.',
  offDiff: 'The import at the top could be type-only.',
  markup:
    'Escaped: <script>window.__azdInjected = true</script> **bold** [docs](https://example.test/docs)',
}

export function threads() {
  return {
    count: 10,
    value: [
      {
        id: 101,
        status: 'active',
        publishedDate: '2026-11-21T12:00:00Z',
        threadContext: {
          filePath: '/src/client/retry.ts',
          rightFileStart: position(30),
          rightFileEnd: position(30, 49),
        },
        pullRequestThreadContext: {
          changeTrackingId: 1,
          iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
        },
        comments: [
          comment(1, ADA, THREAD_TEXT.line),
          comment(2, LIN, THREAD_TEXT.reply),
          comment(3, LIN, THREAD_TEXT.markup),
        ],
      },
      {
        id: 102,
        status: 'active',
        publishedDate: '2026-11-21T12:05:00Z',
        threadContext: {
          filePath: '/src/client/retry.ts',
          rightFileStart: position(30),
          rightFileEnd: position(32, 26),
        },
        comments: [comment(1, ADA, THREAD_TEXT.multiLine)],
      },
      {
        id: 103,
        status: 'active',
        publishedDate: '2026-11-21T12:10:00Z',
        threadContext: {
          filePath: '/src/client/retry.ts',
          leftFileStart: position(31),
          leftFileEnd: position(31, 27),
        },
        comments: [comment(1, ADA, THREAD_TEXT.leftSide)],
      },
      {
        id: 104,
        status: 'active',
        publishedDate: '2026-11-21T12:15:00Z',
        threadContext: { filePath: '/src/client/http.ts' },
        comments: [comment(1, ADA, THREAD_TEXT.fileLevel)],
      },
      {
        id: 105,
        status: 'fixed',
        publishedDate: '2026-11-21T12:20:00Z',
        threadContext: {
          filePath: '/src/client/backoff.ts',
          rightFileStart: position(2),
          rightFileEnd: position(2, 30),
        },
        comments: [comment(1, ADA, THREAD_TEXT.resolved)],
      },
      {
        id: 106,
        publishedDate: '2026-11-21T12:25:00Z',
        comments: [comment(1, ADA, THREAD_TEXT.system, { commentType: 'system' })],
        properties: { CodeReviewThreadType: { $type: 'System.String', $value: 'VoteUpdate' } },
      },
      {
        id: 107,
        status: 'active',
        publishedDate: '2026-11-21T12:30:00Z',
        comments: [comment(1, LIN, THREAD_TEXT.pullRequest)],
      },
      {
        id: 108,
        status: 'active',
        isDeleted: true,
        publishedDate: '2026-11-21T12:35:00Z',
        threadContext: {
          filePath: '/src/client/retry.ts',
          rightFileStart: position(31),
          rightFileEnd: position(31),
        },
        comments: [comment(1, ADA, THREAD_TEXT.deleted)],
      },
      {
        id: 109,
        status: 'active',
        publishedDate: '2026-11-21T12:40:00Z',
        threadContext: {
          filePath: '/src/client/retry.ts',
          rightFileStart: position(1),
          rightFileEnd: position(1, 31),
        },
        comments: [comment(1, ADA, THREAD_TEXT.offDiff)],
      },
    ],
  }
}

export const WHITESPACE_TEXT = {
  hiddenLine: 'Why is this line indented now?',
}

/** A thread on retry.ts line 10, whose only change in the whitespace scenario is indentation. */
export function whitespaceThread() {
  return {
    id: 110,
    status: 'active',
    publishedDate: '2026-11-21T12:45:00Z',
    threadContext: {
      filePath: '/src/client/retry.ts',
      rightFileStart: position(10),
      rightFileEnd: position(10, 30),
    },
    comments: [comment(1, ADA, WHITESPACE_TEXT.hiddenLine)],
  }
}

// --- the generated pull request (1500, 150 files) ---------------------------------

export const LARGE_PULL_REQUEST_ID = 1500
export const LARGE_FILE_COUNT = 150

const largePath = (index: number) =>
  `/src/module-${String(Math.floor(index / 10)).padStart(2, '0')}/file-${String(index).padStart(3, '0')}.ts`

export function largePath0(index: number): string {
  return largePath(index).slice(1)
}

export function largeIterations() {
  return {
    count: 1,
    value: [
      {
        id: 1,
        author: LIN,
        createdDate: '2026-11-20T10:00:00Z',
        reason: 'create',
        sourceRefCommit: { commitId: '5'.repeat(40) },
        targetRefCommit: { commitId: TARGET_COMMIT },
        commonRefCommit: { commitId: BASE_COMMIT },
      },
    ],
  }
}

export function largeChanges() {
  return {
    changeEntries: Array.from({ length: LARGE_FILE_COUNT }, (_, index) =>
      entry(index + 1, 'edit', largePath(index), `gen-new-${index}`, {
        originalObjectId: `gen-old-${index}`,
      }),
    ),
  }
}

/** Contents of a generated blob (`gen-old-i` / `gen-new-i`): 120 lines, a few changed. */
export function largeBlob(id: string): string | null {
  const match = /^gen-(old|new)-(\d+)$/.exec(id)
  if (match === null) return null
  const index = Number(match[2])
  const lines = Array.from(
    { length: 120 },
    (_, line) =>
      `export function handler${index}_${line}(input: number): number { return input + ${line} }`,
  )
  if (match[1] === 'new') {
    lines[10] = `export function handler${index}_10(input: number): number { return input * 10 } // changed`
    lines[70] = `export const marker${index} = 'file ${index} changed here'`
  }
  return `${lines.join('\n')}\n`
}
