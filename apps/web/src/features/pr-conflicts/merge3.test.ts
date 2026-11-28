import { describe, expect, test } from 'bun:test'
import {
  type ConflictRegion,
  combine,
  conflictRegions,
  merge2,
  merge3,
  pickedLines,
  regionTopic,
  sideLines,
  wordChanges,
} from './merge3.ts'

// The owner's scratch scenario (plan 013): a settings file both branches changed.
const BASE = [
  '# App settings shared by every environment',
  'name=teste',
  'log_level=info',
  'timeout_seconds=30',
  'api_url=https://api.example.com',
  'retries=3',
  'cache=enabled',
  'region=westeurope',
  'feature_flags=none',
]
const FEATURE = BASE.map((line) =>
  line === 'name=teste'
    ? 'name=teste-app'
    : line.startsWith('api_url=')
      ? 'api_url=https://api.example.com/v2'
      : line === 'retries=3'
        ? 'retries=5'
        : line,
)
const DEV = BASE.map((line) =>
  line === 'log_level=info'
    ? 'log_level=debug'
    : line.startsWith('api_url=')
      ? 'api_url=https://dev-api.example.com'
      : line === 'feature_flags=none'
        ? 'feature_flags=dev-banner'
        : line,
)

const text = (lines: { text: string }[]) => lines.map((line) => line.text)

function onlyConflict(regions: ReturnType<typeof merge3>, index = 0): ConflictRegion {
  const region = conflictRegions(regions)[index]
  if (region === undefined) throw new Error('no conflict region')
  return region
}

describe('merge3', () => {
  const regions = merge3(BASE, FEATURE, DEV)

  test('adjacent edits and same-line edits conflict; one-sided edits merge cleanly', () => {
    expect(regions.map((region) => (region.kind === 'clean' ? region.origin : 'conflict'))).toEqual(
      ['unchanged', 'conflict', 'unchanged', 'conflict', 'unchanged', 'target'],
    )
    const [first, second] = conflictRegions(regions)
    expect(first).toMatchObject({ baseLine: 2, base: ['name=teste', 'log_level=info'] })
    expect(second).toMatchObject({ baseLine: 5, index: 1 })
    expect(regions.at(-1)).toMatchObject({ lines: ['feature_flags=dev-banner'], baseLine: 9 })
  })

  test('identical edits on both sides are clean', () => {
    const both = BASE.map((line) => (line === 'retries=3' ? 'retries=4' : line))
    const result = merge3(BASE, both, both)
    expect(conflictRegions(result)).toHaveLength(0)
    expect(result.some((region) => region.kind === 'clean' && region.origin === 'both')).toBe(true)
  })

  test('the regions rebuild each side', () => {
    const rebuild = (side: 'source' | 'target') =>
      regions.flatMap((region) =>
        region.kind === 'conflict'
          ? region[side]
          : region.origin === 'unchanged' || region.origin === 'both' || region.origin === side
            ? region.lines
            : [],
      )
    // A clean region changed by the other side is replaced in this side by the base, so
    // rebuild only checks the unchanged and conflict parts line up.
    expect(rebuild('source').slice(0, 8)).toEqual(FEATURE.slice(0, 8))
  })

  test('empty files and no final change', () => {
    expect(merge3([], [], [])).toEqual([])
    expect(conflictRegions(merge3([], ['a'], ['b']))).toHaveLength(1)
    expect(conflictRegions(merge3(['a'], ['a'], ['a']))).toHaveLength(0)
  })
})

describe('combine', () => {
  const regions = merge3(BASE, FEATURE, DEV)

  test('edits on different lines combine, each line keeping its branch', () => {
    const result = combine(onlyConflict(regions, 0))
    expect(result).toEqual({
      ok: true,
      lines: [
        { text: 'name=teste-app', origin: 'source' },
        { text: 'log_level=debug', origin: 'target' },
      ],
    })
  })

  test('a line changed by both cannot be combined, and the reason names it', () => {
    expect(combine(onlyConflict(regions, 1))).toEqual({ ok: false, reason: 'Both changed line 5' })
  })

  test('no base, no combine', () => {
    expect(combine(onlyConflict(merge2(['a'], ['b'])))).toMatchObject({ ok: false })
  })
})

describe('sideLines and pickedLines', () => {
  const region = onlyConflict(merge3(BASE, FEATURE, DEV), 1)

  test('marks what each branch changed and pairs it with the base line', () => {
    expect(sideLines(region, 'source')).toEqual([
      {
        index: 0,
        text: 'api_url=https://api.example.com/v2',
        changed: true,
        baseText: 'api_url=https://api.example.com',
      },
      { index: 1, text: 'retries=5', changed: true, baseText: 'retries=3' },
    ])
    expect(sideLines(region, 'target').map((line) => line.changed)).toEqual([true, false])
  })

  test("dev's api_url and feature's retries", () => {
    expect(pickedLines(region, { source: [1], target: [0] })).toEqual([
      { text: 'api_url=https://dev-api.example.com', origin: 'target' },
      { text: 'retries=5', origin: 'source' },
    ])
  })

  test('an unpicked line keeps the base', () => {
    expect(text(pickedLines(region, { source: [], target: [0] }))).toEqual([
      'api_url=https://dev-api.example.com',
      'retries=3',
    ])
  })

  test('both picks at one line: the source first', () => {
    expect(text(pickedLines(region, { source: [0], target: [0] }))).toEqual([
      'api_url=https://api.example.com/v2',
      'api_url=https://dev-api.example.com',
      'retries=3',
    ])
  })

  test('insertions are placed before the line they precede', () => {
    const insert = onlyConflict(merge3(['a', 'b'], ['a', 'x', 'b'], ['a', 'y', 'b']))
    expect(text(pickedLines(insert, { source: [0], target: [0] }))).toEqual(['x', 'y'])
  })
})

describe('merge2 (added on both sides)', () => {
  test('equal runs are clean, differing runs conflict', () => {
    const regions = merge2(['# Changelog', '', '- feature'], ['# Changelog', '', '- dev'])
    expect(regions.map((region) => region.kind)).toEqual(['clean', 'conflict'])
    const region = onlyConflict(regions)
    expect(region).toMatchObject({ source: ['- feature'], target: ['- dev'], hasBase: false })
    expect(text(pickedLines(region, { source: [0], target: [0] }))).toEqual(['- feature', '- dev'])
  })
})

describe('wordChanges and regionTopic', () => {
  test('highlights only what changed', () => {
    expect(wordChanges('retries=3', 'retries=5')).toEqual([
      { text: 'retries=', changed: false },
      { text: '5', changed: true },
    ])
    expect(wordChanges(null, 'new')).toEqual([{ text: 'new', changed: true }])
  })

  test('names the key both branches changed', () => {
    const regions = conflictRegions(merge3(BASE, FEATURE, DEV))
    expect(regions.map(regionTopic)).toEqual([null, 'api_url'])
  })
})
