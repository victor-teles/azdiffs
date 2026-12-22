// The AI tool the reviewer picked and, for each tool, the model: shared by the Summary card,
// the review and the Files guide, and remembered by this browser. Without storage a choice
// holds while the page lives.
import { useSyncExternalStore } from 'react'
import type { AiTool, AiToolId } from './api.ts'

const TOOL_KEY = 'azdiffs.summaryTool'
const modelKey = (tool: AiToolId) => `azdiffs.aiModel.${tool}`

const listeners = new Set<() => void>()
const choices = new Map<string, string | null>()

function read(key: string): string | null {
  const known = choices.get(key)
  if (known !== undefined) return known
  let stored: string | null = null
  try {
    stored = window.localStorage.getItem(key)
  } catch {
    // Storage disabled: nothing was chosen before.
  }
  choices.set(key, stored)
  return stored
}

/** Keeps a choice for the page, and for the next one when the browser allows it. */
function choose(key: string, value: string | null): void {
  choices.set(key, value)
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Storage disabled: the default is back next time.
  }
  for (const listener of listeners) listener()
}

function useChoice(key: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => read(key),
  )
}

export function chooseTool(id: AiToolId): void {
  choose(TOOL_KEY, id)
}

/** The chosen tool's id, which may no longer be installed; null before any choice. */
export function useChosenTool(): string | null {
  return useChoice(TOOL_KEY)
}

/** `null` goes back to the tool's own default. */
export function chooseModel(tool: AiToolId, model: string | null): void {
  choose(modelKey(tool), model)
}

/** The model to ask the tool for; null for its default, also when it no longer offers the choice. */
export function useChosenModel(tool: AiTool): AiTool['models'][number] | null {
  const chosen = useChoice(modelKey(tool.id))
  return tool.models.find((model) => model.id === chosen) ?? null
}
