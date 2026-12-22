// The review point: the update a reviewer chose to compare future pushes with, kept in
// this browser only. It records an update's number and commit, never a verdict and no
// content, per Azure user, so another account starts without one. Only an explicit save
// or clear changes it. Where the browser stores nothing, it holds for this tab.
import type { Iteration } from '@azdiffs/azure-devops'
import { type KeyValueStorage, type ViewedScope, viewedStorageKey } from './viewed-store.ts'

export interface ReviewPoint {
  iterationId: number
  sourceCommit: string
}

export interface ReviewPointScope extends ViewedScope {
  /** The signed-in user's id in the organization. */
  viewer: string
}

const VERSION = 1

export function reviewPointKey({ viewer, ...scope }: ReviewPointScope): string {
  return `${viewedStorageKey(scope).replace(':viewed:', ':review-point:')}:${viewer.toLowerCase()}`
}

/** A stored record, or null for anything that is not exactly one. */
export function parseReviewPoint(raw: string | null): ReviewPoint | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { version, iterationId, sourceCommit } = Object.fromEntries(Object.entries(value))
    if (version !== VERSION || typeof iterationId !== 'number') return null
    if (!Number.isSafeInteger(iterationId) || iterationId < 1) return null
    if (typeof sourceCommit !== 'string' || !/^[0-9a-f]{40}$/i.test(sourceCommit)) return null
    return { iterationId, sourceCommit }
  } catch {
    return null
  }
}

export interface SavedPoint {
  point: ReviewPoint | null
  /** The browser did not store the last change: it holds for this tab only. */
  tabOnly: boolean
}

export interface ReviewPointStore {
  /** The same object until something changed; for `useSyncExternalStore`. */
  read(key: string): SavedPoint
  save(key: string, point: ReviewPoint): void
  clear(key: string): void
  /** Another tab changed `key` (null: everything). */
  changedElsewhere(key: string | null): void
  subscribe(listener: () => void): () => void
}

export function createReviewPointStore(storage: KeyValueStorage | null): ReviewPointStore {
  /** What was read, or what could not be written. */
  const known = new Map<string, SavedPoint>()
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const stored = (key: string): ReviewPoint | null => {
    try {
      return parseReviewPoint(storage?.getItem(key) ?? null)
    } catch {
      return null
    }
  }
  const change = (key: string, point: ReviewPoint | null, write: (to: KeyValueStorage) => void) => {
    let tabOnly = storage === null
    try {
      if (storage !== null) write(storage)
    } catch {
      // Storage full or blocked.
      tabOnly = true
    }
    known.set(key, { point, tabOnly: tabOnly && point !== null })
    notify()
  }
  return {
    read(key) {
      const current = known.get(key)
      if (current !== undefined) return current
      const read = { point: stored(key), tabOnly: false }
      known.set(key, read)
      return read
    },
    save(key, point) {
      change(key, point, (to) => to.setItem(key, JSON.stringify({ version: VERSION, ...point })))
    },
    clear(key) {
      change(key, null, (to) => to.removeItem(key))
    },
    changedElsewhere(key) {
      if (key === null) known.clear()
      else known.delete(key)
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type ReviewPointState =
  /** The user or the updates are not known (yet). */
  | { kind: 'unknown' }
  | { kind: 'none' }
  /** The point is the latest update: nothing to compare. */
  | { kind: 'current'; update: number }
  | {
      kind: 'behind'
      update: number
      latest: number
      /** The base moved after the point: the comparison may hold changes of other work. */
      baseChanged: boolean
    }
  /** That update is gone or has another commit now: it must not be compared with. */
  | { kind: 'broken'; update: number }

const REWRITES: ReadonlySet<Iteration['reason']> = new Set(['forcePush', 'rebase', 'retarget'])

/** What a saved point means for the pull request's updates as they are now. */
export function reviewPointState(
  point: ReviewPoint | null,
  iterations: readonly Iteration[] | undefined,
): ReviewPointState {
  const latest = iterations?.at(-1)
  if (iterations === undefined || latest === undefined) return { kind: 'unknown' }
  if (point === null) return { kind: 'none' }
  const update = point.iterationId
  const saved = iterations.find((iteration) => iteration.id === update)
  if (saved === undefined || saved.sourceCommit !== point.sourceCommit) {
    return { kind: 'broken', update }
  }
  if (saved.id === latest.id) return { kind: 'current', update }
  const later = iterations.filter((iteration) => iteration.id > saved.id)
  return {
    kind: 'behind',
    update,
    latest: latest.id,
    baseChanged: later.some(
      (iteration) =>
        REWRITES.has(iteration.reason) || iteration.commonCommit !== saved.commonCommit,
    ),
  }
}
