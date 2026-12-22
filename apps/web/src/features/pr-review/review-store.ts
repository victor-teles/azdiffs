// The review UI's own state (which composers and reply boxes are open, which writes are
// in flight, what failed), outside React so it survives the diff remounting annotations.
// Server state stays in the TanStack Query cache.
import { useSyncExternalStore } from 'react'
import type { ComposerEntry } from './anchors.ts'

export interface ReviewUiState {
  /** Open new-thread composers, oldest first. */
  composers: readonly ComposerEntry[]
  /** Threads whose reply box is open. */
  replies: ReadonlySet<number>
  /** Comments being edited (`editKey`). */
  editing: ReadonlySet<string>
  /** Keys (draft or thread keys) with a write in flight: their controls are disabled. */
  busy: ReadonlySet<string>
  /** The last failure per key, shown next to the control. */
  errors: ReadonlyMap<string, unknown>
  /** A composer or reply box that should take focus when it mounts. */
  focus: string | null
  /** Goes up when text was put in the pull request's draft from outside its composer. */
  prefilled: number
}

export interface ReviewStore {
  get(): ReviewUiState
  update(change: (state: ReviewUiState) => Partial<ReviewUiState>): void
  subscribe(listener: () => void): () => void
}

const EMPTY: ReviewUiState = {
  composers: [],
  replies: new Set(),
  editing: new Set(),
  busy: new Set(),
  errors: new Map(),
  focus: null,
  prefilled: 0,
}

export function createReviewStore(initial: Partial<ReviewUiState> = {}): ReviewStore {
  let state: ReviewUiState = { ...EMPTY, ...initial }
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    update(change) {
      state = { ...state, ...change(state) }
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function withItem<T>(set: ReadonlySet<T>, item: T, present: boolean): ReadonlySet<T> {
  if (set.has(item) === present) return set
  const next = new Set(set)
  if (present) next.add(item)
  else next.delete(item)
  return next
}

export function withError(
  errors: ReadonlyMap<string, unknown>,
  key: string,
  error: unknown | null,
): ReadonlyMap<string, unknown> {
  if (error === null && !errors.has(key)) return errors
  const next = new Map(errors)
  if (error === null) next.delete(key)
  else next.set(key, error)
  return next
}

/** Subscribes to one slice; the selector must return a stable value (a primitive or a stored object). */
export function useReviewUi<T>(store: ReviewStore, select: (state: ReviewUiState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()))
}
