import { describe, expect, test } from 'bun:test'
import type { Iteration } from '@azdiffs/azure-devops'
import {
  createReviewPointStore,
  parseReviewPoint,
  type ReviewPoint,
  reviewPointKey,
  reviewPointState,
} from './review-point.ts'
import { type KeyValueStorage, viewedStorageKey } from './viewed-store.ts'

// Hand-written fixtures only: no real organization, person, or code.
const REPOSITORY = '00000000-0000-4000-8000-0000000000C1'
const scope = {
  organization: 'Contoso',
  repositoryId: REPOSITORY,
  pullRequestId: 7,
  viewer: '00000000-0000-4000-8000-0000000000A1',
}
const commit = (digit: string) => digit.repeat(40)
const point: ReviewPoint = { iterationId: 3, sourceCommit: commit('3') }

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}
const blocked: KeyValueStorage = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
  removeItem: () => {
    throw new Error('blocked')
  },
}

describe('reviewPointKey', () => {
  test('is one key per organization (any case), repository, pull request and user', () => {
    const key = reviewPointKey(scope)
    expect(reviewPointKey({ ...scope, organization: 'CONTOSO' })).toBe(key)
    const others = [
      { ...scope, organization: 'fabrikam' },
      { ...scope, repositoryId: REPOSITORY.replace('C1', 'C2') },
      { ...scope, pullRequestId: 8 },
      { ...scope, viewer: scope.viewer.replace('A1', 'A2') },
    ].map(reviewPointKey)
    expect(new Set([key, ...others]).size).toBe(5)
    expect(key).not.toBe(viewedStorageKey(scope))
  })
})

describe('parseReviewPoint', () => {
  test('only an exact record counts', () => {
    const record = { version: 1, ...point }
    expect(parseReviewPoint(JSON.stringify(record))).toEqual(point)
    for (const raw of [
      null,
      '',
      'not json',
      'null',
      '[]',
      '3',
      JSON.stringify({ ...record, version: 2 }),
      JSON.stringify({ ...record, iterationId: '3' }),
      JSON.stringify({ ...record, iterationId: 0 }),
      JSON.stringify({ ...record, iterationId: 1.5 }),
      JSON.stringify({ ...record, sourceCommit: 'main' }),
      JSON.stringify({ ...record, sourceCommit: null }),
    ]) {
      expect(parseReviewPoint(raw)).toBeNull()
    }
  })
})

describe('the store', () => {
  const key = reviewPointKey(scope)

  test('saves the update and its commit only, and clears them', () => {
    const storage = memoryStorage()
    const store = createReviewPointStore(storage)
    expect(store.read(key)).toEqual({ point: null, tabOnly: false })
    store.save(key, point)
    expect(store.read(key)).toEqual({ point, tabOnly: false })
    expect(JSON.parse(storage.data.get(key) as string)).toEqual({ version: 1, ...point })
    expect(createReviewPointStore(storage).read(key).point).toEqual(point)
    store.clear(key)
    expect(store.read(key)).toEqual({ point: null, tabOnly: false })
    expect(storage.data.size).toBe(0)
  })

  test('another user or pull request does not see it', () => {
    const store = createReviewPointStore(memoryStorage())
    store.save(key, point)
    expect(store.read(reviewPointKey({ ...scope, viewer: 'b' })).point).toBeNull()
    expect(store.read(reviewPointKey({ ...scope, pullRequestId: 8 })).point).toBeNull()
  })

  test.each([
    ['missing', null],
    ['blocked', blocked],
  ])('with %s storage it holds for this tab and says so', (_, storage) => {
    const store = createReviewPointStore(storage)
    expect(store.read(key)).toEqual({ point: null, tabOnly: false })
    store.save(key, point)
    expect(store.read(key)).toEqual({ point, tabOnly: true })
    store.clear(key)
    expect(store.read(key)).toEqual({ point: null, tabOnly: false })
  })

  test('follows other tabs and gives the same object until something changes', () => {
    const storage = memoryStorage()
    const store = createReviewPointStore(storage)
    const seen: (number | null)[] = []
    const stop = store.subscribe(() => seen.push(store.read(key).point?.iterationId ?? null))
    const before = store.read(key)
    expect(store.read(key)).toBe(before)
    storage.setItem(key, JSON.stringify({ version: 1, ...point, iterationId: 4 }))
    store.changedElsewhere(key)
    storage.data.clear()
    store.changedElsewhere(null)
    stop()
    store.save(key, point)
    expect(seen).toEqual([4, null])
  })
})

describe('reviewPointState', () => {
  const update = (id: number, change: Partial<Iteration> = {}): Iteration => ({
    id,
    createdDate: null,
    author: null,
    description: '',
    reason: 'push',
    sourceCommit: commit(String(id)),
    targetCommit: commit('e'),
    commonCommit: commit('f'),
    ...change,
  })
  const updates = [1, 2, 3].map((id) => update(id))

  test('nothing is claimed before the updates are known', () => {
    expect(reviewPointState(point, undefined)).toEqual({ kind: 'unknown' })
    expect(reviewPointState(point, [])).toEqual({ kind: 'unknown' })
    expect(reviewPointState(null, updates)).toEqual({ kind: 'none' })
  })

  test('the latest update has no comparison; a later push does', () => {
    expect(reviewPointState(point, updates)).toEqual({ kind: 'current', update: 3 })
    expect(reviewPointState(point, [...updates, update(4), update(5)])).toEqual({
      kind: 'behind',
      update: 3,
      latest: 5,
      baseChanged: false,
    })
  })

  test('a lost update or another commit under its number breaks it', () => {
    const broken = { kind: 'broken', update: 3 } as const
    expect(reviewPointState(point, [update(1), update(4)])).toEqual(broken)
    expect(reviewPointState(point, [update(1), update(2)])).toEqual(broken)
    expect(
      reviewPointState(point, [...updates.slice(0, 2), update(3, { sourceCommit: commit('9') })]),
    ).toEqual(broken)
    expect(reviewPointState(point, [update(3, { sourceCommit: null }), update(4)])).toEqual(broken)
  })

  test.each([
    ['a moved merge base', update(4, { commonCommit: commit('0') })],
    ['a rebase', update(4, { reason: 'rebase' })],
    ['a retarget', update(4, { reason: 'retarget' })],
    ['a force-push', update(4, { reason: 'forcePush' })],
  ])('%s after the point is told, also when a plain push follows', (_, changed) => {
    const state = reviewPointState(point, [...updates, changed, update(5)])
    expect(state).toEqual({ kind: 'behind', update: 3, latest: 5, baseChanged: true })
  })

  test('what happened before the point does not matter', () => {
    const state = reviewPointState(point, [
      update(1, { commonCommit: commit('0') }),
      update(2, { reason: 'rebase' }),
      update(3),
      update(4),
    ])
    expect(state).toMatchObject({ kind: 'behind', baseChanged: false })
  })
})
