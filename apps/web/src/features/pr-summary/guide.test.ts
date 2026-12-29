import { describe, expect, test } from 'bun:test'
import type { ChangedFile } from '../pr-files/change-set.ts'
import { type ChangedLines, indexChangedLines } from './changed-lines.ts'
import type { SkippedFile } from './collect.ts'
import {
  buildGuide,
  CATEGORIES,
  guidePaths,
  IMPACTS,
  MAX_FINDINGS,
  MAX_GUIDE_BYTES,
  nextUnviewed,
  type ReviewGuide,
  UnusableGuideError,
} from './guide.ts'

// Hand-written fixtures only: no real organization, person, or code.

function file(path: string, extra: Partial<ChangedFile> = {}): ChangedFile {
  return { path, change: 'modified', changeTrackingId: 1, objectId: `new:${path}`, ...extra }
}

/** Every file's patch changes line 2 and adds line 3. */
function patchOf(path: string): string {
  return [
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,3 +1,4 @@',
    ' first',
    `-  old(${path})`,
    `+  changed(${path})`,
    `+  added(${path})`,
    ' last',
    '',
  ].join('\n')
}

function build(answer: unknown, paths: readonly string[], skipped: SkippedFile[] = []) {
  const left = new Set(skipped.map((entry) => entry.path))
  const changedLines = new Map<string, ChangedLines>(
    paths.filter((path) => !left.has(path)).map((path) => [path, indexChangedLines(patchOf(path))]),
  )
  return buildGuide({
    text: typeof answer === 'string' ? answer : JSON.stringify(answer),
    files: paths.map((path) => file(path)),
    collected: { skipped, changedLines },
  })
}

const step = (id: string, path: string, extra: object = {}) => ({
  id,
  label: `Step ${id}`,
  path,
  reason: 'Changes the behavior.',
  ...extra,
})

const finding = (stepId: string, path: string, extra: object = {}) => ({
  step: stepId,
  category: 'bug',
  impact: 'medium',
  title: `Concern in ${path}`,
  example: 'Ana types "a", then "ab". The first answer takes 3 s, the second 1 s.',
  trace: [
    { text: 'The answer to "ab" arrives', value: '4 results' },
    { text: 'The answer to "a" arrives and replaces it' },
  ],
  expected: '4 results for "ab"',
  actual: '90 results for "a"',
  evidence: { side: 'additions', line: 2, quote: `changed(${path})` },
  fix: 'Ignore an answer that is not for the last search.',
  ...extra,
})

const group = (steps: unknown[], extra: object = {}) => ({
  title: 'Recover from an empty search',
  question: 'Does clearing a filter restore the results?',
  steps,
  links: [],
  findings: [],
  ...extra,
})

/** Every path of the guide, as the reviewer sees them. */
const shownPaths = (guide: ReviewGuide) => guidePaths(guide)

describe('buildGuide: files', () => {
  test('15 files, two behaviors, a lockfile, an invented path and a duplicate: 15 paths once', () => {
    const paths = [
      ...Array.from({ length: 14 }, (_, index) => `src/file-${index}.ts`),
      'package-lock.json',
    ]
    const guide = build(
      {
        groups: [
          group([
            step('a', 'src/file-3.ts'),
            step('b', 'src/file-1.ts'),
            step('ghost', 'src/invented.ts'),
          ]),
          group([step('a', 'src/file-7.ts'), step('b', 'src/file-3.ts')], {
            title: 'Update the dependency',
          }),
          group([step('lock', 'package-lock.json')], { title: 'Lockfile' }),
        ],
      },
      paths,
      [{ path: 'package-lock.json', reason: 'generated' }],
    )
    expect(guide.groups.map((entry) => entry.steps.map((item) => item.path))).toEqual([
      ['src/file-3.ts', 'src/file-1.ts'],
      ['src/file-7.ts'],
    ])
    expect(shownPaths(guide)).toHaveLength(15)
    expect([...shownPaths(guide)].sort()).toEqual([...paths].sort())
    expect(new Set(shownPaths(guide)).size).toBe(15)
    // The rest keeps the tree's order, and the lockfile says why it was not sent.
    expect(guide.other.map((entry) => entry.path)).toEqual(
      paths.filter((path) => !['src/file-3.ts', 'src/file-1.ts', 'src/file-7.ts'].includes(path)),
    )
    expect(guide.other.at(-1)).toEqual({ path: 'package-lock.json', skipped: 'generated' })
    expect(guide.other[0]).toEqual({ path: 'src/file-0.ts', skipped: null })
    expect(guide.files).toEqual({ total: 15, included: 14, grouped: 3 })
    // The invented path, the duplicate, the lockfile step and its empty group.
    expect(guide.discarded).toBe(4)
    expect(guide.unverified).toBe(0)
  })

  test('only the exact display path counts: no slash, patch prefix, case or old name', () => {
    const changed = [
      file('src/New.ts', { change: 'renamed', originalPath: 'src/Old.ts' }),
      file('src/gone.ts', { change: 'deleted' }),
    ]
    const read = (path: string) => {
      try {
        return buildGuide({
          text: JSON.stringify({ groups: [group([step('a', path)])] }),
          files: changed,
          collected: { skipped: [], changedLines: new Map() },
        }).files.grouped
      } catch {
        return 0
      }
    }
    expect(read('src/New.ts')).toBe(1)
    expect(read('src/gone.ts')).toBe(1)
    for (const path of ['/src/New.ts', 'b/src/New.ts', 'src/new.ts', 'src/Old.ts', ' src/New.ts']) {
      expect(read(path)).toBe(0)
    }
  })

  test('one file is enough; with none sent there is nothing to group', () => {
    const answer = { groups: [group([step('a', 'a.ts')])] }
    expect(build(answer, ['a.ts']).files).toEqual({ total: 1, included: 1, grouped: 1 })
    expect(() => build(answer, ['a.ts'], [{ path: 'a.ts', reason: 'binary' }])).toThrow(
      UnusableGuideError,
    )
  })
})

describe('buildGuide: the answer', () => {
  const good = { groups: [group([step('a', 'a.ts')])] }

  test('one JSON value, alone or in one code fence', () => {
    expect(build(`\n${JSON.stringify(good)}\n`, ['a.ts']).groups).toHaveLength(1)
    const fenced = `\`\`\`json\n${JSON.stringify(good, null, 2)}\n\`\`\``
    expect(build(fenced, ['a.ts']).groups).toHaveLength(1)
  })

  test('anything else is refused as a whole', () => {
    for (const answer of [
      '',
      'Here is the guide: {"groups":[]}',
      JSON.stringify(good).slice(0, -4),
      `${JSON.stringify(good)}\n${JSON.stringify(good)}`,
      'null',
      '[]',
      { groups: [] },
      { groups: 'none' },
      { behaviors: good.groups },
      { groups: [group([step('a', 'unknown.ts')])] },
      { groups: [{ title: 'No steps', question: 'Why?' }] },
    ]) {
      expect(() => build(answer, ['a.ts'])).toThrow(UnusableGuideError)
    }
    const huge = { ...good, padding: 'x'.repeat(MAX_GUIDE_BYTES) }
    expect(() => build(huge, ['a.ts'])).toThrow(UnusableGuideError)
  })

  test('a field that is missing, blank, too long or not plain text drops its item only', () => {
    const paths = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts', 'g.ts']
    const guide = build(
      {
        groups: [
          group([
            step('a', 'a.ts', { label: 'x'.repeat(48), reason: 'y'.repeat(280) }),
            step('b', 'b.ts', { label: 'x'.repeat(49) }),
            step('c', 'c.ts', { reason: '  \n ' }),
            step('Upper', 'd.ts'),
            step('e', 'e.ts', { reason: 'Reads \u202eas something else' }),
            { id: 'f', path: 'f.ts' },
            'g.ts',
          ]),
          group([step('b', 'b.ts')], { title: 'x'.repeat(101) }),
          group([step('b', 'b.ts')], { question: '' }),
          'not a group',
        ],
      },
      paths,
    )
    expect(guide.groups).toHaveLength(1)
    expect(guide.groups[0]?.steps.map((entry) => entry.path)).toEqual(['a.ts'])
    expect(guide.other.map((entry) => entry.path)).toEqual(paths.slice(1))
    expect(guide.discarded).toBe(9)
  })

  test('line breaks in prose become spaces; markup stays plain text', () => {
    const guide = build(
      {
        groups: [
          group([step('a', 'a.ts', { reason: 'One\nline,  <b>not</b> [a](http://x.test) link' })]),
        ],
      },
      ['a.ts'],
    )
    expect(guide.groups[0]?.steps[0]?.reason).toBe('One line, <b>not</b> [a](http://x.test) link')
  })

  test('at most 12 groups, 20 steps and 24 links are read; the rest counts as dropped', () => {
    const paths = Array.from({ length: 60 }, (_, index) => `f${index}.ts`)
    const many = build(
      { groups: paths.slice(0, 14).map((path) => group([step('a', path)])) },
      paths,
    )
    expect(many.groups).toHaveLength(12)
    expect(many.discarded).toBe(2)
    const long = build(
      {
        groups: [
          group(
            paths.slice(0, 22).map((path, index) => step(`s${index}`, path)),
            {
              links: Array.from({ length: 26 }, (_, index) => ({
                from: `s${index % 19}`,
                to: `s${(index % 19) + 1}`,
                relation: index < 19 ? 'calls' : 'supplies',
              })),
            },
          ),
        ],
      },
      paths,
    )
    expect(long.groups[0]?.steps).toHaveLength(20)
    expect(long.groups[0]?.links).toHaveLength(24)
    expect(long.discarded).toBe(4)
    expect(shownPaths(long)).toHaveLength(60)
  })
})

describe('buildGuide: links', () => {
  const paths = ['a.ts', 'b.ts', 'c.ts', 'd.ts']

  test('only relations between two known steps of the same group remain', () => {
    const link = (from: string, to: string, relation = 'calls') => ({ from, to, relation })
    const guide = build(
      {
        groups: [
          group([step('a', 'a.ts'), step('b', 'b.ts')], {
            links: [
              link('a', 'b'),
              link('a', 'b', 'supplies'),
              link('a', 'b'),
              link('a', 'a'),
              link('a', 'other'),
              link('a', 'missing'),
              link('a', 'b', 'follows'),
              null,
            ],
          }),
          group([step('other', 'c.ts')]),
        ],
      },
      paths,
    )
    expect(guide.groups[0]?.links).toEqual([
      { from: 'g0s0', to: 'g0s1', relation: 'calls' },
      { from: 'g0s0', to: 'g0s1', relation: 'supplies' },
    ])
    // Step order alone never connects anything.
    expect(guide.groups[1]?.links).toEqual([])
    expect(guide.discarded).toBe(6)
  })

  test('an id used twice names no step: its links and findings go, the steps stay', () => {
    const guide = build(
      {
        groups: [
          group([step('a', 'a.ts'), step('a', 'b.ts'), step('c', 'c.ts')], {
            links: [
              { from: 'a', to: 'c', relation: 'calls' },
              { from: 'c', to: 'a', relation: 'calls' },
            ],
            findings: [finding('a', 'a.ts'), finding('c', 'c.ts')],
          }),
        ],
      },
      paths,
    )
    expect(guide.groups[0]?.steps).toHaveLength(3)
    expect(guide.groups[0]?.links).toEqual([])
    expect(guide.findings.map((entry) => entry.path)).toEqual(['c.ts'])
    expect(guide.unverified).toBe(1)
    expect(guide.discarded).toBe(3)
  })

  test('links that are not a list are one dropped item, not "none"', () => {
    const guide = build(
      { groups: [group([step('a', 'a.ts')], { links: 'a calls b', findings: { bug: true } })] },
      paths,
    )
    expect(guide.discarded).toBe(2)
    expect(guide.unverified).toBe(1)
  })
})

describe('buildGuide: findings', () => {
  const paths = ['a.ts', 'b.ts', 'c.ts']
  const withFindings = (findings: unknown[]) =>
    build({ groups: [group([step('a', 'a.ts'), step('b', 'b.ts')], { findings })] }, paths)

  test('the evidence must be that exact changed line of the step’s own file', () => {
    const evidence = (side: string, line: unknown, quote: unknown) =>
      finding('a', 'a.ts', { evidence: { side, line, quote } })
    const accepted = withFindings([
      evidence('additions', 2, '  changed(a.ts)\r\n'),
      evidence('additions', 3, 'added(a.ts)'),
      evidence('deletions', 2, 'old(a.ts)'),
    ])
    expect(accepted.findings.map(({ side, line, quote }) => [side, line, quote])).toEqual([
      ['additions', 2, '  changed(a.ts)'],
      ['additions', 3, '  added(a.ts)'],
      ['deletions', 2, '  old(a.ts)'],
    ])
    expect(accepted.unverified).toBe(0)

    const refused = [
      // Another line, another side, context, another file's line, a near match.
      evidence('additions', 3, 'changed(a.ts)'),
      evidence('deletions', 2, 'changed(a.ts)'),
      evidence('additions', 1, 'first'),
      evidence('additions', 2, 'changed(b.ts)'),
      evidence('additions', 2, 'changed( a.ts )'),
      evidence('additions', 2, 'CHANGED(a.ts)'),
      evidence('additions', 2, ''),
      evidence('additions', 2, 'x'.repeat(513)),
      evidence('right', 2, 'changed(a.ts)'),
      evidence('additions', 0, 'changed(a.ts)'),
      evidence('additions', -2, 'changed(a.ts)'),
      evidence('additions', 2.5, 'changed(a.ts)'),
      evidence('additions', '2', 'changed(a.ts)'),
      evidence('additions', Number.MAX_SAFE_INTEGER + 1, 'changed(a.ts)'),
      finding('missing', 'a.ts'),
      finding('a', 'a.ts', { category: 'risk' }),
      finding('a', 'a.ts', { impact: 'low' }),
      finding('a', 'a.ts', { fix: '' }),
      finding('a', 'a.ts', { example: 'x'.repeat(221) }),
      // An example with a hole, or without a wrong result, explains nothing.
      finding('a', 'a.ts', { trace: [{ text: 'Only one moment' }] }),
      finding('a', 'a.ts', { trace: [{ text: 'One' }, { text: ' ' }] }),
      finding('a', 'a.ts', { trace: 'One, then two' }),
      finding('a', 'a.ts', { expected: 'Refused', actual: 'refused' }),
      // Shown without its condition, a question would look like a problem.
      finding('a', 'a.ts', { assumes: 'x'.repeat(201) }),
    ]
    const none = withFindings(refused)
    expect(none.findings).toEqual([])
    expect(none.unverified).toBe(refused.length)
    // The map itself survives.
    expect(none.groups).toHaveLength(1)
  })

  test('every category is accepted', () => {
    const paths = ['a.ts', 'b.ts', 'c.ts']
    const guide = build(
      {
        groups: [
          group(
            paths.map((path, index) => step(`s${index}`, path)),
            {
              findings: CATEGORIES.map((category, index) =>
                finding(`s${index}`, paths[index] as string, { category }),
              ),
            },
          ),
        ],
      },
      paths,
    )
    expect(guide.findings.map((entry) => entry.category)).toEqual([...CATEGORIES])
  })

  test('order: problems before questions, then impact, group, step; one per line', () => {
    const guide = build(
      {
        groups: [
          group([step('a', 'a.ts'), step('b', 'b.ts')], {
            findings: [
              finding('b', 'b.ts', { title: 'b medium' }),
              finding('b', 'b.ts', { impact: 'high', title: 'b high', category: 'security' }),
              finding('a', 'a.ts', { title: 'a medium' }),
              finding('a', 'a.ts', {
                impact: 'high',
                title: 'a open',
                assumes: 'The server answers out of order.',
                evidence: { side: 'additions', line: 3, quote: 'added(a.ts)' },
              }),
            ],
          }),
          group([step('c', 'c.ts')], {
            findings: [finding('c', 'c.ts', { impact: 'high', title: 'c high' })],
          }),
        ],
      },
      paths,
    )
    expect(guide.findings.map((entry) => entry.title)).toEqual([
      'b high',
      'c high',
      'a medium',
      'a open',
    ])
    expect(guide.findings.map((entry) => entry.assumes)).toEqual([
      null,
      null,
      null,
      'The server answers out of order.',
    ])
    expect(new Set(guide.findings.map((entry) => entry.id)).size).toBe(4)
    // The less serious one on b's line matches the changes: it is left out, not wrong.
    expect(guide).toMatchObject({ truncated: 1, discarded: 0, unverified: 0 })
  })

  test('a moment may have no value; a replacement needs a line of the new version', () => {
    const replacement = '  changed(a.ts, signal)\r\n  // done\n'
    const [first] = withFindings([finding('a', 'a.ts', { replacement })]).findings
    expect(first?.trace.map((moment) => moment.value)).toEqual(['4 results', null])
    expect(first?.replacement).toBe('  changed(a.ts, signal)\n  // done')
    for (const extra of [
      { replacement: 'changed(a.ts)' },
      { replacement: 'x\u202ey' },
      { replacement, evidence: { side: 'deletions', line: 2, quote: 'old(a.ts)' } },
    ]) {
      const [only] = withFindings([finding('a', 'a.ts', extra)]).findings
      expect(only?.replacement).toBeNull()
    }
  })

  test('more than 5 valid findings: the most serious 5, the rest counted apart', () => {
    const many = Array.from({ length: 15 }, (_, index) => `many-${index}.ts`)
    const guide = build(
      {
        groups: [
          group(
            many.map((path, index) => step(`s${index}`, path)),
            {
              findings: [
                ...many.map((path, index) =>
                  finding(`s${index}`, path, { impact: IMPACTS[index % 2] }),
                ),
                finding('s0', many[0] as string, { evidence: null }),
              ],
            },
          ),
        ],
      },
      many,
    )
    expect(guide.findings).toHaveLength(MAX_FINDINGS)
    expect(guide.findings.every((entry) => entry.impact === 'high')).toBe(true)
    expect(guide.truncated).toBe(10)
    expect(guide.unverified).toBe(1)
    expect(guide.discarded).toBe(1)
  })

  test('a finding keeps the comment for the author; without a usable one it stays', () => {
    const guide = withFindings([
      finding('a', 'a.ts', { comment: 'Can the old\nresponse be dropped?' }),
      finding('b', 'b.ts', { comment: 'x'.repeat(601) }),
    ])
    expect(guide.findings.map((entry) => entry.comment)).toEqual([
      'Can the old response be dropped?',
      null,
    ])
    expect(guide.discarded).toBe(0)
  })

  test('behaviors come in the order of their most serious finding', () => {
    const guide = build(
      {
        groups: [
          group([step('x', 'x.ts')], { title: 'calm' }),
          group([step('a', 'a.ts')], { title: 'medium', findings: [finding('a', 'a.ts')] }),
          group([step('b', 'b.ts')], {
            title: 'high',
            findings: [finding('b', 'b.ts', { impact: 'high' })],
          }),
          group([step('y', 'y.ts')], { title: 'calm too' }),
        ],
      },
      [...paths, 'x.ts', 'y.ts'],
    )
    expect(guide.groups.map((entry) => entry.title)).toEqual(['high', 'medium', 'calm', 'calm too'])
    // What belongs to a behavior still finds it.
    expect(guide.findings[0]?.groupId).toBe(guide.groups[0]?.id as string)
  })
})

describe('buildGuide: situations', () => {
  const read = (extra: object) => {
    const guide = build({ groups: [group([step('a', 'a.ts')], extra)] }, ['a.ts'])
    return { ...(guide.groups[0] as ReviewGuide['groups'][number]), discarded: guide.discarded }
  }
  const situation = (extra: object = {}) => ({
    when: 'Empty search',
    before: 'Dead end',
    after: 'Offers a reset',
    change: 'better',
    ...extra,
  })
  const evidence = { step: 'a', side: 'additions', line: 2, quote: 'changed(a.ts)' }

  test('are kept with the line that shows them, or as inferred', () => {
    const { cases, discarded } = read({
      cases: [situation({ evidence }), situation({ change: 'same' })],
    })
    expect(cases.map((entry) => entry.cited?.line ?? null)).toEqual([2, null])
    expect(discarded).toBe(0)
  })

  test('a wrong line goes alone; a situation that cannot be read, and a fifth one, go whole', () => {
    const { cases, discarded } = read({
      cases: [
        situation({ evidence: { ...evidence, line: 3 } }),
        situation({ when: ' ' }),
        situation({ after: 'x'.repeat(81) }),
        situation({ change: 'great' }),
        'Empty search',
        ...Array.from({ length: 4 }, () => situation()),
      ],
    })
    expect(cases).toHaveLength(4)
    expect(cases[0]?.cited).toBeNull()
    expect(discarded).toBe(6)
  })

  test('how to test it is optional', () => {
    expect(read({})).toMatchObject({ cases: [], tryIt: null, discarded: 0 })
    expect(read({ tryIt: 'Search for a word.' }).tryIt).toBe('Search for a word.')
    expect(read({ tryIt: 'x'.repeat(321) })).toMatchObject({ tryIt: null, discarded: 1 })
  })
})

describe('nextUnviewed', () => {
  const paths = ['c', 'a', 'b', 'lock']

  test('walks guide order from the current file and wraps once', () => {
    expect(nextUnviewed(paths, new Set(), null)).toBe('c')
    expect(nextUnviewed(paths, new Set(['a']), 'c')).toBe('b')
    expect(nextUnviewed(paths, new Set(['lock', 'a']), 'b')).toBe('c')
    // Only the current one is left: it is the next.
    expect(nextUnviewed(paths, new Set(['c', 'b', 'lock']), 'a')).toBe('a')
  })

  test('is null once everything is viewed', () => {
    expect(nextUnviewed(paths, new Set(paths), 'a')).toBeNull()
    expect(nextUnviewed([], new Set(), null)).toBeNull()
  })
})
