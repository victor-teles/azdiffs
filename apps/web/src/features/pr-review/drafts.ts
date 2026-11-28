// Unsent comment text, kept per anchor for the browser session (sessionStorage), so a
// reload or a navigation does not lose it. One entry per pull request.
import type { KeyValueStorage } from '../pr-files/viewed-store.ts'

export interface DraftScope {
  organization: string
  /** The repository id (a GUID), not its name. */
  repositoryId: string
  pullRequestId: number
}

export interface DraftStore {
  /** The unsent text for an anchor, or '' . */
  read(key: string): string
  /** Empty or whitespace-only text removes the draft. */
  write(key: string, text: string): void
  clear(key: string): void
  /** Anchors with unsent text, in the order they were first written. */
  keys(): string[]
}

export function draftStorageKey(scope: DraftScope): string {
  return `azdiffs:drafts:${scope.organization.toLowerCase()}:${scope.repositoryId.toLowerCase()}:${scope.pullRequestId}`
}

/** Never throws: storage that cannot be read or written behaves as an in-memory store. */
export function createDraftStore(storage: KeyValueStorage | null, scope: DraftScope): DraftStore {
  const storageKey = draftStorageKey(scope)
  let memory: Record<string, string> | null = null

  const load = (): Record<string, string> => {
    if (memory !== null) return memory
    memory = {}
    try {
      const raw = storage?.getItem(storageKey) ?? null
      const parsed: unknown = raw === null ? null : JSON.parse(raw)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === 'string' && value.trim().length > 0) memory[key] = value
        }
      }
    } catch {
      // Unreadable or corrupt: start empty.
    }
    return memory
  }

  const save = (): void => {
    const drafts = load()
    try {
      if (Object.keys(drafts).length === 0) storage?.removeItem(storageKey)
      else storage?.setItem(storageKey, JSON.stringify(drafts))
    } catch {
      // Full or blocked storage: the draft lives in memory for this page only.
    }
  }

  return {
    read: (key) => load()[key] ?? '',
    write(key, text) {
      const drafts = load()
      if (text.trim().length === 0) {
        if (!(key in drafts)) return
        delete drafts[key]
      } else {
        if (drafts[key] === text) return
        drafts[key] = text
      }
      save()
    },
    clear(key) {
      const drafts = load()
      if (!(key in drafts)) return
      delete drafts[key]
      save()
    },
    keys: () => Object.keys(load()),
  }
}

export function sessionStorageOrNull(): KeyValueStorage | null {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}
