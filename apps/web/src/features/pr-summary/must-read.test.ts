import { describe, expect, test } from 'bun:test'
import type { GuideFinding, LineToRead, ReviewGuide } from './guide.ts'
import { mustRead } from './must-read.ts'
import { isTestPath, sensitiveKind } from './path-kinds.ts'

const cited = (path: string, line = 1) => ({ path, side: 'additions' as const, line, quote: 'x' })
const finding = (path: string, extra: Partial<GuideFinding> = {}): GuideFinding => ({
  ...cited(path),
  id: `f-${path}`,
  groupId: 'g0',
  stepId: 'g0s0',
  category: 'bug',
  impact: 'high',
  title: 'May lose data',
  trigger: 'Always.',
  consequence: 'Loss.',
  verify: 'Try it.',
  ...extra,
})
const line = (path: string, topic: LineToRead['topic'], at = 1): LineToRead => ({
  ...cited(path, at),
  topic,
  why: 'Costly.',
})

function guide(
  grouped: readonly string[],
  extra: Partial<Pick<ReviewGuide, 'findings' | 'linesToRead' | 'other'>> = {},
): ReviewGuide {
  return {
    groups: [
      {
        id: 'g0',
        title: 'A behavior',
        question: 'Does it work?',
        steps: grouped.map((path, index) => ({
          id: `g0s${index}`,
          label: 'Step',
          path,
          reason: 'Changes it.',
        })),
        links: [],
        story: null,
      },
    ],
    findings: [],
    linesToRead: [],
    other: [],
    files: { total: 0, included: 0, grouped: 0 },
    discarded: 0,
    unverified: 0,
    truncated: 0,
    ...extra,
  }
}

const rows = (from: ReviewGuide) =>
  mustRead(from, from.findings).map((row) =>
    row.kind === 'finding'
      ? `finding ${row.finding.path}`
      : row.kind === 'line'
        ? `${row.line.topic} ${row.line.path}:${row.line.line}`
        : row.kind === 'ungrouped'
          ? `ungrouped ${row.count} ${row.path}`
          : `${row.kind} ${row.path}`,
  )

describe('mustRead', () => {
  test('serious findings, then the tool’s lines by topic, then what azdiffs knows itself', () => {
    expect(
      rows(
        guide(['a.ts', 'package.json'], {
          findings: [finding('a.ts'), finding('a.ts', { line: 9, impact: 'medium' })],
          linesToRead: [line('a.ts', 'external', 7), line('a.ts', 'access', 8)],
          other: [
            { path: 'logo.png', skipped: 'binary' },
            { path: 'notes.ts', skipped: null },
            { path: 'huge.ts', skipped: 'too-large' },
            { path: 'other.ts', skipped: null },
          ],
        }),
      ),
    ).toEqual([
      'finding a.ts',
      'access a.ts:8',
      'external a.ts:7',
      'unseen huge.ts',
      'unseen logo.png',
      'sensitive package.json',
      'ungrouped 2 notes.ts',
    ])
  })

  test('an answer that names nothing removes nothing', () => {
    expect(
      rows(
        guide(['src/auth.ts'], {
          other: [
            { path: 'late.ts', skipped: 'over-budget' },
            { path: 'gone.ts', skipped: 'unavailable' },
          ],
        }),
      ),
    ).toEqual(['unseen late.ts', 'unseen gone.ts', 'sensitive src/auth.ts'])
  })

  test('one row per line and per file, with its most specific reason', () => {
    expect(
      rows(
        guide(['src/auth.ts', 'db/add.sql'], {
          findings: [finding('src/auth.ts')],
          linesToRead: [
            line('src/auth.ts', 'access'),
            line('src/auth.ts', 'secrets'),
            line('db/add.sql', 'migration', 3),
          ],
          other: [{ path: 'token.ts', skipped: 'too-large' }],
        }),
      ),
    ).toEqual(['finding src/auth.ts', 'migration db/add.sql:3', 'unseen token.ts'])
  })

  test('a finding the reviewer dealt with leaves; the tool’s reason for the line stays', () => {
    const from = guide(['a.ts'], {
      findings: [finding('a.ts')],
      linesToRead: [line('a.ts', 'deletion')],
    })
    expect(mustRead(from, from.findings).map((row) => row.kind)).toEqual(['finding'])
    expect(mustRead(from, []).map((row) => row.kind)).toEqual(['line'])
  })

  test('generated files are not listed, and an ordinary change gives an empty list', () => {
    expect(rows(guide(['a.ts'], { other: [{ path: 'bun.lock', skipped: 'generated' }] }))).toEqual(
      [],
    )
  })
})

describe('sensitiveKind', () => {
  test.each([
    ['.github/workflows/release.yml', 'pipeline'],
    ['azure-pipelines-nightly.yaml', 'pipeline'],
    ['src/db/migrations/0004_add.ts', 'database'],
    ['reports/Monthly.SQL', 'database'],
    ['apps/web/package.json', 'dependencies'],
    ['requirements-dev.txt', 'dependencies'],
    ['src/Shop/Shop.csproj', 'dependencies'],
    ['Dockerfile', 'infrastructure'],
    ['infra/main.tf', 'infrastructure'],
    ['src/refreshAuthToken.ts', 'credentials'],
    ['src/user-permissions.py', 'credentials'],
    ['src/OAuthClient.cs', 'credentials'],
  ])('%s is %s', (path, kind) => {
    expect(sensitiveKind(path)).toBe(kind as never)
  })

  test('whole words only: near names and folders are ordinary files', () => {
    for (const path of [
      'src/author.ts',
      'src/tokenizer.ts',
      'src/secretary.ts',
      'src/auth/colors.ts',
      'docs/workflows/how.md',
      'package-lock.json',
      'tsconfig.json',
    ]) {
      expect(sensitiveKind(path)).toBeNull()
    }
  })
})

test('isTestPath: by folder or by name', () => {
  for (const path of [
    'tests/clear.ts',
    'apps/web/e2e/story.spec.ts',
    'src/story.test.ts',
    'pkg/story_test.go',
    'test_story.py',
    'src/StoryTests.cs',
  ]) {
    expect(isTestPath(path)).toBe(true)
  }
  for (const path of ['src/latest.ts', 'src/contest.ts', 'src/inspect.ts', 'src/testing-ui.ts']) {
    expect(isTestPath(path)).toBe(false)
  }
})
