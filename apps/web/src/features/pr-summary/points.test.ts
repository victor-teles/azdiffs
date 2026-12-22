import { describe, expect, test } from 'bun:test'
import { lineId } from './changed-lines.ts'
import type { GuideFinding, GuideGroup, LineToRead, ReviewGuide } from './guide.ts'
import { sensitiveKind } from './path-kinds.ts'
import { pointsOf, sensitiveFiles, unseenCount } from './points.ts'

const at = (path: string, line: number) =>
  ({ path, side: 'additions', line, quote: `line ${line}` }) as const
const finding = (groupId: string, path: string, line: number, title: string) =>
  ({ ...at(path, line), groupId, title }) as GuideFinding
const toRead = (groupId: string, path: string, line: number, topic: LineToRead['topic']) =>
  ({ ...at(path, line), groupId, topic, why: topic, comment: null }) satisfies LineToRead

const guide = (extra: Partial<ReviewGuide>) =>
  ({ findings: [], linesToRead: [], ...extra }) as unknown as ReviewGuide

describe('pointsOf', () => {
  test('one point per line of the behavior, with everything said about it', () => {
    const points = pointsOf(
      guide({
        findings: [
          finding('g0', 'a.ts', 4, 'serious'),
          finding('g1', 'b.ts', 1, 'elsewhere'),
          finding('g0', 'a.ts', 9, 'less serious'),
          finding('g0', 'a.ts', 4, 'on the same line'),
        ],
        linesToRead: [
          toRead('g0', 'a.ts', 20, 'external'),
          toRead('g0', 'a.ts', 9, 'secrets'),
          toRead('g0', 'a.ts', 30, 'access'),
          toRead('g1', 'b.ts', 2, 'access'),
        ],
      }),
      'g0',
    )
    expect(
      points.map((point) => [
        point.line.line,
        point.findings.map((entry) => entry.title),
        point.toRead?.topic ?? null,
      ]),
    ).toEqual([
      [4, ['serious', 'on the same line'], null],
      [9, ['less serious'], 'secrets'],
      // Then the lines without a finding, the most serious topic first.
      [30, [], 'access'],
      [20, [], 'external'],
    ])
    expect(points[0]?.id).toBe(lineId(at('a.ts', 4)))
    expect(points[0]?.line).toEqual(at('a.ts', 4))
  })
})

describe('what azdiffs adds by itself', () => {
  test('sensitive files no point is about', () => {
    const group = {
      steps: ['package.json', 'src/a.ts', 'db/migrations/1.sql'].map((path) => ({ path })),
    } as GuideGroup
    expect(sensitiveFiles(group, [])).toEqual([
      { path: 'package.json', kind: 'dependencies' },
      { path: 'db/migrations/1.sql', kind: 'database' },
    ])
    const points = pointsOf(guide({ findings: [finding('g0', 'package.json', 3, 'x')] }), 'g0')
    expect(sensitiveFiles(group, points).map(({ path }) => path)).toEqual(['db/migrations/1.sql'])
  })

  test('files the tool never saw are counted; generated ones are left out on purpose', () => {
    expect(
      unseenCount([
        { path: 'a', skipped: null },
        { path: 'b', skipped: 'generated' },
        { path: 'c', skipped: 'binary' },
        { path: 'd', skipped: 'over-budget' },
      ]),
    ).toBe(2)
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
