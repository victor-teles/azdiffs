import { describe, expect, test } from 'bun:test'
import { EMPTY_CHOICES, fileResult, initialChoices, reduce } from './choices.ts'
import { fromDraft, toDraft } from './drafts.ts'
import { type ConflictRegion, conflictRegions, merge2, merge3 } from './merge3.ts'
import { safeChoice, safeFills } from './safe.ts'

const only = (regions: ReturnType<typeof merge3>): ConflictRegion => {
  const region = conflictRegions(regions)[0]
  if (region === undefined) throw new Error('no conflict')
  return region
}

describe('safeChoice', () => {
  test('edits on different lines combine', () => {
    const region = only(merge3(['a=1', 'b=1'], ['a=2', 'b=1'], ['a=1', 'b=2']))
    expect(safeChoice(region)).toEqual({
      decision: { kind: 'combine' },
      reason: 'different-lines',
      dropped: null,
    })
  })

  test('the same line changed differently is left to the user', () => {
    const region = only(merge3(['url=1'], ['url=2'], ['url=3']))
    expect(safeChoice(region)).toBeNull()
  })

  test('one side only reformatted: keep the other side, and say which was dropped', () => {
    const base = ['if (x) {', '  run()', '}']
    const reindented = ['if (x) {', '    run()', '}']
    const changed = ['if (x) {', '  run(fast)', '}']
    expect(safeChoice(only(merge3(base, reindented, changed)))).toEqual({
      decision: { kind: 'target' },
      reason: 'formatting-only',
      dropped: 'source',
    })
    expect(safeChoice(only(merge3(base, changed, reindented)))).toEqual({
      decision: { kind: 'source' },
      reason: 'formatting-only',
      dropped: 'target',
    })
  })

  test('the same change with different whitespace keeps the target', () => {
    const region = only(merge3(['x = 1'], ['x = 2 '], ['x=2']))
    expect(safeChoice(region)).toMatchObject({
      decision: { kind: 'target' },
      reason: 'same-change',
    })
  })

  test('both sides only reformatted, differently: the target', () => {
    const region = only(merge3(['x = 1'], ['x  =  1'], ['x=1']))
    expect(safeChoice(region)).toMatchObject({ reason: 'same-change' })
  })

  test('files added on both sides: only whitespace-equal versions are safe', () => {
    expect(safeChoice(only(merge2(['- a'], ['- b'])))).toBeNull()
    expect(safeChoice(only(merge2(['-  a'], ['- a'])))).toMatchObject({ reason: 'same-change' })
  })
})

describe('fill', () => {
  // Lines 2–3 combine; line 5 is the user's.
  const base = ['h', 'name=x', 'level=info', 'b', 'url=1', 'c']
  const source = ['h', 'name=y', 'level=info', 'b', 'url=2', 'c']
  const target = ['h', 'name=x', 'level=debug', 'b', 'url=3', 'c']
  const regions = merge3(base, source, target)
  const conflicts = conflictRegions(regions)

  test('fills the safe regions only, marks them, and one undo reverts the batch', () => {
    const fills = safeFills(conflicts, EMPTY_CHOICES)
    expect(fills.map((fill) => fill.region)).toEqual([0])
    let state = reduce(initialChoices(), { type: 'fill', fills })
    expect(state.current.decisions).toEqual({ 0: { kind: 'combine' } })
    expect(state.current.auto).toEqual({ 0: { reason: 'different-lines', dropped: null } })
    expect(
      fileResult(regions, state.current, { source, target, labels: { source: 's', target: 't' } })
        .undecided,
    ).toEqual([1])
    state = reduce(state, { type: 'undo' })
    expect(state.current).toEqual(EMPTY_CHOICES)
  })

  test('a decided region is never overwritten; changing a filled one clears its mark', () => {
    let state = reduce(initialChoices(), {
      type: 'decide',
      region: 0,
      decision: { kind: 'source' },
    })
    expect(safeFills(conflicts, state.current)).toEqual([])
    state = reduce(initialChoices(), { type: 'fill', fills: safeFills(conflicts, EMPTY_CHOICES) })
    state = reduce(state, { type: 'decide', region: 0, decision: { kind: 'target' } })
    expect(state.current.auto).toBeUndefined()
  })

  test('marks survive the draft', () => {
    const state = reduce(initialChoices(), {
      type: 'fill',
      fills: safeFills(conflicts, EMPTY_CHOICES),
    })
    const draft = toDraft('k', conflicts, state.current)
    expect(draft).not.toBeNull()
    if (draft === null) return
    expect(fromDraft(JSON.parse(JSON.stringify(draft)), 'k', conflicts).choices).toEqual(
      state.current,
    )
  })
})

describe('fillAll', () => {
  test('fills drafts of unresolved content conflicts and counts what is left', async () => {
    const { fillAll } = await import('./fill-all.ts')
    const { createConflictDraftStore } = await import('./drafts.ts')
    const text = (lines: string[]) => ({
      kind: 'text' as const,
      file: { lines, bom: false, eol: '\n' as const, finalNewline: true },
      bytes: new Uint8Array(),
    })
    const blobs: Record<string, ReturnType<typeof text>> = {
      a: text(['h', 'name=x', 'level=info', 'b', 'url=1', 'c']),
      b: text(['h', 'name=y', 'level=info', 'b', 'url=2', 'c']),
      c: text(['h', 'name=x', 'level=debug', 'b', 'url=3', 'c']),
    }
    const common = {
      path: '/settings.conf',
      mergeBaseCommit: null,
      mergeSourceCommit: null,
      mergeTargetCommit: null,
      resolutionStatus: 'unresolved' as const,
      resolutionError: 'none' as const,
      resolvedBy: null,
      resolvedDate: null,
    }
    const store = createConflictDraftStore(null, {
      organization: 'o',
      repositoryId: 'r',
      pullRequestId: 1,
    })
    const result = await fillAll(
      [
        {
          ...common,
          conflictId: 1,
          kind: 'content',
          type: 'editEdit',
          baseBlob: 'a',
          sourceBlob: 'b',
          targetBlob: 'c',
          mergeType: 'undecided',
        },
        {
          ...common,
          conflictId: 2,
          path: '/gone.txt',
          kind: 'pickOne',
          type: 'editDelete',
          baseBlob: 'a',
          sourceBlob: 'b',
          targetBlob: null,
          action: 'undecided',
        },
      ],
      async (id) => {
        const blob = blobs[id]
        if (blob === undefined) throw new Error('missing')
        return blob
      },
      store,
    )
    expect(result).toEqual({ filled: 1, files: 1, left: 1 })
    expect(Object.values(store.read('/settings.conf')?.regions ?? {})).toEqual([
      { kind: 'combine' },
    ])
    expect(store.read('/gone.txt')).toBeNull()
  })
})
