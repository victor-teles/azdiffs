// "Viewed" marks, kept in this browser only: Azure DevOps has no public API for them.
// A mark stores the file version it was made on, so a file that changes in a later
// push becomes un-viewed by itself.
import type { ChangedFile } from './change-set.ts'

/** The part of `Storage` the store uses (injectable for tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Null where the browser blocks storage. */
export function localStorageOrNull(): KeyValueStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export interface ViewedScope {
  organization: string
  /** The repository id (a GUID), not its name: names can be reused. */
  repositoryId: string
  pullRequestId: number
}

export function viewedStorageKey(scope: ViewedScope): string {
  return `azdiffs:viewed:${scope.organization.toLowerCase()}:${scope.repositoryId.toLowerCase()}:${scope.pullRequestId}`
}

/** What identifies the version of a file a reviewer saw. */
export function fileVersion(file: ChangedFile): string {
  if (file.objectId !== undefined) return file.objectId
  return `deleted:${file.originalObjectId ?? file.originalPath ?? file.path}`
}

export interface ViewedStore {
  isViewed(file: ChangedFile): boolean
  setViewed(file: ChangedFile, viewed: boolean): void
  /** Increases on every change; for `useSyncExternalStore`. */
  revision(): number
  subscribe(listener: () => void): () => void
}

export function createViewedStore(
  storage: KeyValueStorage | null,
  scope: ViewedScope,
): ViewedStore {
  const key = viewedStorageKey(scope)
  const listeners = new Set<() => void>()
  let marks = read()
  let revision = 0

  function read(): Record<string, string> {
    try {
      const raw = storage?.getItem(key) ?? null
      if (raw === null) return {}
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
      const result: Record<string, string> = {}
      for (const [path, version] of Object.entries(parsed)) {
        if (typeof version === 'string') result[path] = version
      }
      return result
    } catch {
      return {}
    }
  }

  function write(): void {
    try {
      if (Object.keys(marks).length === 0) storage?.removeItem(key)
      else storage?.setItem(key, JSON.stringify(marks))
    } catch {
      // Storage full or blocked: the mark still holds for this page.
    }
  }

  return {
    isViewed(file) {
      return marks[file.path] === fileVersion(file)
    },
    setViewed(file, viewed) {
      const next = { ...marks }
      if (viewed) next[file.path] = fileVersion(file)
      else delete next[file.path]
      marks = next
      write()
      revision++
      for (const listener of listeners) listener()
    },
    revision: () => revision,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
