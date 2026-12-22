import { describe, expect, test } from 'bun:test'
import type { ChangedFile } from '../pr-files/change-set.ts'
import { indexChangedLines } from './changed-lines.ts'
import { buildGuide, type ReviewGuide } from './guide.ts'
import { hasCitation, type Story, stepCount, stepOf } from './story.ts'

// Hand-written fixtures only: no real organization, person, or code.

const PATCH = ['@@ -1,2 +1,2 @@', ' first', '-old()', '+  fixed()', ''].join('\n')
const EVIDENCE = { step: 'a', side: 'additions', line: 2, quote: 'fixed()' }

const beat = (from: string, to: string, message: string, extra: object = {}) => ({
  from,
  to,
  message,
  explain: `${message}, in plain words.`,
  outcome: 'none',
  ...extra,
})

const story = (extra: object = {}) => ({
  example: 'Ana clears the filters of an empty search',
  actors: [
    { id: 'ana', name: 'Ana', role: 'Searches' },
    { id: 'page', name: 'Search page', role: 'Shows the results' },
  ],
  before: [beat('ana', 'page', 'Searches'), beat('page', 'ana', 'Nothing', { outcome: 'bad' })],
  after: [
    beat('ana', 'page', 'Searches'),
    beat('page', 'ana', 'Offers a reset', { outcome: 'good', evidence: EVIDENCE }),
    beat('ana', 'page', 'Clears'),
  ],
  takeaway: 'An empty search is no dead end.',
  tryIt: 'Search for a word that does not exist.',
  unsure: ['Whether the filters are saved.'],
  ...extra,
})

/** A guide with one behavior per story, each with a file of its own. */
function read(...stories: unknown[]): ReviewGuide {
  const paths = stories.map((_, index) => `f${index}.ts`)
  return buildGuide({
    text: JSON.stringify({
      groups: stories.map((entry, index) => ({
        title: 'A behavior',
        question: 'Does it work?',
        steps: [{ id: 'a', label: 'Step', path: paths[index], reason: 'Changes it.' }],
        links: [],
        findings: [],
        ...(entry === undefined ? {} : { story: entry }),
      })),
    }),
    files: paths.map(
      (path): ChangedFile => ({
        path,
        change: 'modified',
        changeTrackingId: 1,
        objectId: path,
      }),
    ),
    collected: {
      skipped: [],
      changedLines: new Map(paths.map((path) => [path, indexChangedLines(PATCH)])),
    },
  })
}

function tell(extra: object = {}): { story: Story | null; discarded: number } {
  const guide = read(story(extra))
  return { story: guide.groups[0]?.story ?? null, discarded: guide.discarded }
}

describe('a story', () => {
  test('is kept with its actors, its cited line as the diff has it, and what is inferred', () => {
    const { story: told, discarded } = tell()
    expect(discarded).toBe(0)
    expect(told?.after[1]?.from.name).toBe('Search page')
    expect(told?.after[1]?.cited).toEqual({
      path: 'f0.ts',
      side: 'additions',
      line: 2,
      quote: '  fixed()',
    })
    expect(told?.before[1]?.cited).toBeNull()
    expect(told?.unsure).toEqual(['Whether the filters are saved.'])
  })

  test('is not needed: a behavior without one is complete', () => {
    for (const none of [undefined, null]) {
      const guide = read(none)
      expect(guide.groups[0]?.story).toBeNull()
      expect(guide.discarded).toBe(0)
    }
  })

  const one = beat('ana', 'page', 'Searches')
  const actor = (id: string, extra: object = {}) => ({ id, name: id, role: 'Acts', ...extra })
  for (const [what, extra] of [
    ['a missing text', { takeaway: undefined }],
    ['a blank text', { tryIt: '  ' }],
    ['a text that is too long', { example: 'x'.repeat(201) }],
    ['a text that reads as something else', { example: 'Ana \u202eopens it' }],
    ['one actor', { actors: [actor('ana')] }],
    ['five actors', { actors: ['ana', 'page', 'c', 'd', 'e'].map((id) => actor(id)) }],
    ['two actors with one id', { actors: [actor('ana'), actor('page'), actor('page')] }],
    ['an actor with an unsafe id', { actors: [actor('ana'), actor('page'), actor('A b')] }],
    ['one beat on a side', { before: [one] }],
    ['five beats on a side', { after: [one, one, one, one, one] }],
    ['a beat of an unknown actor', { after: [one, beat('page', 'ghost', 'Haunts')] }],
    ['a beat with a long message', { after: [one, beat('page', 'ana', 'x'.repeat(21))] }],
    ['an unknown outcome', { after: [one, beat('page', 'ana', 'Ends', { outcome: 'great' })] }],
    ['a side that is no list', { before: 'Nothing happened' }],
  ] as const) {
    test(`with ${what} is dropped alone and counted once`, () => {
      const guide = read(story(extra), story())
      expect(guide.groups.map((group) => group.story === null)).toEqual([true, false])
      expect(guide.groups[0]?.steps).toHaveLength(1)
      expect(guide.discarded).toBe(1)
    })
  }

  test('markup stays plain text', () => {
    const text = '<svg onload="x()"> **bold** [a](http://x.test)'
    expect(tell({ example: text }).story?.example).toBe(text)
  })

  test('something an actor does alone is part of it', () => {
    const after = [beat('ana', 'page', 'Searches'), beat('page', 'page', 'Sorts the list')]
    const { story: told, discarded } = tell({ after })
    expect(told?.after[1]?.from).toBe(told?.after[1]?.to as never)
    expect(discarded).toBe(0)
  })

  test('a citation that is not that line goes alone: its beat is inferred', () => {
    for (const evidence of [
      { ...EVIDENCE, quote: 'broken()' },
      { ...EVIDENCE, line: 1, quote: 'first' },
      { ...EVIDENCE, side: 'deletions' },
      { ...EVIDENCE, step: 'b' },
      'line 2',
    ]) {
      const after = [
        beat('ana', 'page', 'Searches'),
        beat('page', 'ana', 'Offers a reset', { evidence }),
      ]
      const { story: told, discarded } = tell({ after })
      expect(told?.after[1]?.cited).toBeNull()
      expect(discarded).toBe(1)
      expect(hasCitation(told as Story)).toBe(false)
    }
    expect(hasCitation(tell().story as Story)).toBe(true)
  })

  test('keeps three unknowns; a bad one and the rest are counted', () => {
    const { story: told, discarded } = tell({ unsure: ['One', '', 'Two', 'Three', 'Four'] })
    expect(told?.unsure).toEqual(['One', 'Two', 'Three'])
    expect(discarded).toBe(2)
  })

  test('at most six: the behaviors after them keep their steps', () => {
    const guide = read(...Array.from({ length: 8 }, () => story()))
    expect(guide.groups.map((group) => group.story !== null)).toEqual([
      ...Array(6).fill(true),
      false,
      false,
    ])
    expect(guide.discarded).toBe(2)
  })
})

describe('the walk through a story', () => {
  const walk = (told: Story) =>
    (['before', 'after'] as const).map((side) =>
      told[side].map((_, index) => stepOf(told, side, index)),
    )

  test('takes the shared opening once, then the rest of before, then after', () => {
    const told = tell().story as Story
    expect(told.shared).toBe(1)
    expect(walk(told)).toEqual([
      [1, 2],
      [1, 3, 4],
    ])
    expect(stepCount(told)).toBe(4)
  })

  test('with nothing or everything in common', () => {
    const apart = tell({
      before: [beat('page', 'ana', 'Waits'), beat('page', 'ana', 'Nothing')],
    }).story as Story
    expect(apart.shared).toBe(0)
    expect(walk(apart)).toEqual([
      [1, 2],
      [3, 4, 5],
    ])
    const both = [beat('ana', 'page', 'Searches'), beat('page', 'ana', 'Answers')]
    const same = tell({ before: both, after: both }).story as Story
    expect(same.shared).toBe(2)
    expect(stepCount(same)).toBe(2)
  })

  test('the same message explained in other words is not the same', () => {
    const after = [
      beat('ana', 'page', 'Searches', { explain: 'Ana searches with a new field.' }),
      beat('page', 'ana', 'Answers'),
    ]
    expect(tell({ after }).story?.shared).toBe(0)
  })
})
