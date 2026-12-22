// The reviewer's own review point of a pull request, shared by the Overview and the Files
// tab and kept in step with other tabs.
import type { Iteration } from '@azdiffs/azure-devops'
import { useCallback, useSyncExternalStore } from 'react'
import { useCurrentUser } from '../session/queries.ts'
import type { FilesScope } from './queries.ts'
import {
  createReviewPointStore,
  type ReviewPointState,
  reviewPointKey,
  reviewPointState,
  type SavedPoint,
} from './review-point.ts'
import { localStorageOrNull } from './viewed-store.ts'

const store = createReviewPointStore(localStorageOrNull())
globalThis.window?.addEventListener('storage', (event) => store.changedElsewhere(event.key))

const NOTHING: SavedPoint = { point: null, tabOnly: false }

export interface ReviewPointHandle {
  state: ReviewPointState
  /** The browser did not store the point: it is gone with this tab. */
  tabOnly: boolean
  /** Null while nobody is known to be signed in, or for an update without a commit. */
  save: ((iteration: Iteration) => void) | null
  clear(): void
}

export function useReviewPoint(
  scope: FilesScope,
  iterations: readonly Iteration[] | undefined,
): ReviewPointHandle {
  const viewer = useCurrentUser(scope.organization).data?.id
  const key = viewer === undefined ? null : reviewPointKey({ ...scope, viewer })
  const saved = useSyncExternalStore(store.subscribe, () =>
    key === null ? NOTHING : store.read(key),
  )
  return {
    state: key === null ? { kind: 'unknown' } : reviewPointState(saved.point, iterations),
    tabOnly: saved.tabOnly,
    save:
      key === null
        ? null
        : ({ id, sourceCommit }) => {
            if (sourceCommit !== null) store.save(key, { iterationId: id, sourceCommit })
          },
    clear: useCallback(() => {
      if (key !== null) store.clear(key)
    }, [key]),
  }
}
