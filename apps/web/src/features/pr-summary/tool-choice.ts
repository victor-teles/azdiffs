// The AI tool the reviewer picked, shared by the Summary card, the review map and the Files
// guide, and remembered by this browser. Without storage it holds while the page lives.
import { useSyncExternalStore } from 'react'
import type { AiToolId } from './api.ts'

const STORAGE_KEY = 'azdiffs.summaryTool'

const listeners = new Set<() => void>()
let chosen: string | null | undefined

function read(): string | null {
  if (chosen === undefined) {
    try {
      chosen = window.localStorage.getItem(STORAGE_KEY)
    } catch {
      chosen = null
    }
  }
  return chosen
}

/** Keeps `id` for the page, and for the next one when the browser allows it. */
export function chooseTool(id: AiToolId): void {
  chosen = id
  try {
    window.localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // Storage disabled: the first tool is chosen next time.
  }
  for (const listener of listeners) listener()
}

/** The chosen tool's id, which may no longer be installed; null before any choice. */
export function useChosenTool(): string | null {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, read)
}
