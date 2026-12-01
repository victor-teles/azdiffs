import { describe, expect, test } from 'bun:test'
import type { Conflict } from '@azdiffs/azure-devops'
import {
  type ChoicesState,
  changedRegion,
  EMPTY_CHOICES,
  fileResult,
  firstMarkerLine,
  initialChoices,
  isComplete,
  nextUndecided,
  reduce,
} from './choices.ts'
import { createConflictDraftStore, fromDraft, toDraft } from './drafts.ts'
import { conflictRegions, merge3 } from './merge3.ts'
import { branchNames, conflictTypeText, resolutionText } from './wording.ts'

const BASE = ['a', 'name=x', 'level=info', 'b', 'url=1', 'retries=3', 'c']
const SOURCE = ['a', 'name=y', 'level=info', 'b', 'url=2', 'retries=5', 'c']
const TARGET = ['a', 'name=x', 'level=debug', 'b', 'url=3', 'retries=3', 'c']
const regions = merge3(BASE, SOURCE, TARGET)
const conflicts = conflictRegions(regions)
const SIDES = {
  source: SOURCE,
  target: TARGET,
  labels: { source: 'scratch/feature', target: 'scratch/dev' },
}

const run = (...actions: Parameters<typeof reduce>[1][]): ChoicesState =>
  actions.reduce(reduce, initialChoices())

describe('choices', () => {
  test('undecided regions become markers and block completion', () => {
    const result = fileResult(regions, EMPTY_CHOICES, SIDES)
    expect(result.undecided).toEqual([0, 1])
    expect(firstMarkerLine(result.lines.map((line) => line.text))).toBe(2)
    expect(isComplete(conflicts, EMPTY_CHOICES)).toBe(false)
  })

  test('one side for every conflict left: one step, undone at once, earlier choices kept', () => {
    const first = run({ type: 'decide', region: 0, decision: { kind: 'target' } })
    const all = reduce(first, {
      type: 'decide-many',
      regions: fileResult(regions, first.current, SIDES).undecided,
      decision: { kind: 'source' },
    })
    expect(all.current.decisions).toEqual({ 0: { kind: 'target' }, 1: { kind: 'source' } })
    expect(isComplete(conflicts, all.current)).toBe(true)
    expect(all.history).toHaveLength(2)
    expect(reduce(all, { type: 'undo' }).current).toEqual(first.current)
    // Nothing left: nothing changes, and no undo step is added.
    expect(reduce(all, { type: 'decide-many', regions: [], decision: { kind: 'target' } })).toBe(
      all,
    )
  })

  test('deciding every region completes the file, with each line keeping its origin', () => {
    const state = run(
      { type: 'decide', region: 0, decision: { kind: 'combine' } },
      { type: 'toggle-line', region: 1, side: 'target', index: 0 },
      { type: 'toggle-line', region: 1, side: 'source', index: 1 },
    )
    const result = fileResult(regions, state.current, SIDES)
    expect(result.undecided).toEqual([])
    expect(result.lines).toEqual([
      { text: 'a', origin: 'base' },
      { text: 'name=y', origin: 'source' },
      { text: 'level=debug', origin: 'target' },
      { text: 'b', origin: 'base' },
      { text: 'url=3', origin: 'target' },
      { text: 'retries=5', origin: 'source' },
      { text: 'c', origin: 'base' },
    ])
    expect(isComplete(conflicts, state.current)).toBe(true)
  })

  test('combine that cannot apply stays undecided', () => {
    const state = run({ type: 'decide', region: 1, decision: { kind: 'combine' } })
    expect(nextUndecided(conflicts, state.current, -1)).toBe(0)
    expect(nextUndecided(conflicts, state.current, 0)).toBe(1)
  })

  test('unticking the last picked line removes the decision', () => {
    const state = run(
      { type: 'toggle-line', region: 1, side: 'source', index: 1 },
      { type: 'toggle-line', region: 1, side: 'source', index: 1 },
    )
    expect(state.current.decisions[1]).toBeUndefined()
  })

  test('undo walks back one change at a time', () => {
    let state = run(
      { type: 'decide', region: 0, decision: { kind: 'source' } },
      { type: 'decide', region: 0, decision: { kind: 'target' } },
    )
    state = reduce(state, { type: 'undo' })
    expect(state.current.decisions[0]).toEqual({ kind: 'source' })
    state = reduce(state, { type: 'undo' })
    expect(state.current).toEqual(EMPTY_CHOICES)
    expect(reduce(state, { type: 'undo' })).toBe(state)
  })

  test('changedRegion names what an undo touches', () => {
    const before = run({ type: 'decide', region: 0, decision: { kind: 'source' } }).current
    const after = reduce(initialChoices(before), {
      type: 'decide',
      region: 1,
      decision: { kind: 'target' },
    }).current
    expect(changedRegion(before, after)).toBe(1)
    expect(changedRegion(before, before)).toBeNull()
  })

  test('a whole-file choice is the side file; deciding a region clears it', () => {
    let state = run({ type: 'whole-file', side: 'target' })
    expect(fileResult(regions, state.current, SIDES).lines.map((line) => line.text)).toEqual(TARGET)
    expect(isComplete(conflicts, state.current)).toBe(true)
    state = reduce(state, { type: 'decide', region: 0, decision: { kind: 'source' } })
    expect(state.current.wholeFile).toBeNull()
  })

  test('an edited file replaces everything; markers are found', () => {
    const state = run({ type: 'edit-file', lines: ['a', '<<<<<<< x', 'b'] })
    const result = fileResult(regions, state.current, SIDES)
    expect(result.lines.every((line) => line.origin === 'edited')).toBe(true)
    expect(firstMarkerLine(result.lines.map((line) => line.text))).toBe(2)
    expect(firstMarkerLine(['=======x', '>>>>>>>no'])).toBeNull()
  })
})

describe('drafts', () => {
  test('decisions come back by region content, even with other merge commits', () => {
    const choices = run(
      { type: 'decide', region: 0, decision: { kind: 'combine' } },
      { type: 'decide', region: 1, decision: { kind: 'target' } },
    ).current
    const draft = toDraft('k1', conflicts, choices)
    expect(draft).not.toBeNull()
    if (draft === null) return
    expect(fromDraft(draft, 'k1', conflicts)).toEqual({ choices, dropped: 0 })
    // The second region changed after a new push: its decision no longer fits.
    const moved = conflictRegions(
      merge3(
        BASE,
        SOURCE,
        TARGET.map((line) => (line === 'url=3' ? 'url=4' : line)),
      ),
    )
    expect(fromDraft(draft, 'k2', moved)).toEqual({
      choices: { decisions: { 0: { kind: 'combine' } }, wholeFile: null, fileEdit: null },
      dropped: 1,
    })
  })

  test('nothing decided, nothing stored', () => {
    expect(toDraft('k', conflicts, EMPTY_CHOICES)).toBeNull()
  })

  test('the store keeps drafts per path and survives bad storage', () => {
    const data = new Map<string, string>()
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    }
    const scope = { organization: 'Org', repositoryId: 'R', pullRequestId: 33 }
    const store = createConflictDraftStore(storage, scope)
    const draft = { fileKey: 'k', regions: {}, wholeFile: 'source' as const, fileEdit: null }
    store.write('/a.txt', draft)
    expect(createConflictDraftStore(storage, scope).read('/a.txt')).toEqual(draft)
    store.write('/a.txt', null)
    expect(data.size).toBe(0)
    data.set('azdiffs:conflicts:org:r:33', '{broken')
    expect(createConflictDraftStore(storage, scope).read('/a.txt')).toBeNull()
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {},
    }
    const memoryOnly = createConflictDraftStore(throwing, scope)
    memoryOnly.write('/a.txt', draft)
    expect(memoryOnly.read('/a.txt')).toEqual(draft)
  })
})

describe('wording', () => {
  test('branch letters and short names', () => {
    expect(branchNames('scratch/feature', 'scratch/dev')).toMatchObject({
      letters: { source: 'F', target: 'D' },
      short: { source: 'feature', target: 'dev' },
    })
    expect(branchNames('feature/dev-login', 'dev').letters).toEqual({ source: 'S', target: 'T' })
    expect(branchNames('a/main', 'b/main').short).toEqual({ source: 'main', target: 'b/main' })
  })

  const names = branchNames('scratch/feature', 'scratch/dev')
  const base = {
    conflictId: 1,
    path: '/x.txt',
    mergeBaseCommit: null,
    mergeSourceCommit: null,
    mergeTargetCommit: null,
    resolutionStatus: 'resolved' as const,
    resolutionError: 'none' as const,
    resolvedBy: null,
    resolvedDate: null,
    baseBlob: null,
  }

  test('types and resolutions read in branch names', () => {
    const editDelete: Conflict = {
      ...base,
      kind: 'pickOne',
      type: 'editDelete',
      sourceBlob: 'b',
      targetBlob: null,
      action: 'pickSourceAction',
    }
    expect(conflictTypeText(editDelete, names)).toBe('Changed in feature, deleted in dev')
    expect(resolutionText(editDelete, names)).toBe("Kept the file, feature's version")
    expect(resolutionText({ ...editDelete, action: 'pickTargetAction' }, names)).toBe(
      'Deleted the file',
    )
    const deleteEdit: Conflict = {
      ...editDelete,
      type: 'deleteEdit',
      sourceBlob: null,
      targetBlob: 't',
      action: 'pickTargetAction',
    }
    expect(resolutionText(deleteEdit, names)).toBe("Kept the file, dev's version")
    const content: Conflict = {
      ...base,
      kind: 'content',
      type: 'editEdit',
      sourceBlob: 's',
      targetBlob: 't',
      mergeType: 'takeTargetContent',
    }
    expect(resolutionText(content, names)).toBe("Used dev's file")
    expect(resolutionText({ ...content, mergeType: 'undecided' }, names)).toBeNull()
  })
})
