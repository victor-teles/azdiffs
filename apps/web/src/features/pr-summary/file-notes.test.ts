import { describe, expect, test } from 'bun:test'
import { sensitiveFiles, unseenCount } from './file-notes.ts'
import type { GuideFinding, GuideGroup } from './guide.ts'
import { sensitiveKind } from './path-kinds.ts'

describe('what azdiffs adds by itself', () => {
  test('sensitive files no finding is about', () => {
    const group = {
      steps: ['package.json', 'src/a.ts', 'db/migrations/1.sql'].map((path) => ({ path })),
    } as GuideGroup
    expect(sensitiveFiles(group, [])).toEqual([
      { path: 'package.json', kind: 'dependencies' },
      { path: 'db/migrations/1.sql', kind: 'database' },
    ])
    const findings = [{ path: 'package.json' } as GuideFinding]
    expect(sensitiveFiles(group, findings).map(({ path }) => path)).toEqual(['db/migrations/1.sql'])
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
