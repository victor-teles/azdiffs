// The reviewer's syntax theme, one per color mode, remembered by this browser (Plan 019).
// The diff worker pool reads it when it starts and follows every change.
import { useSyncExternalStore } from 'react'
import {
  findSyntaxTheme,
  parseSyntaxThemeChoice,
  type SyntaxThemeChoice,
  type ThemeMode,
} from './syntax-themes.ts'

const STORAGE_KEY = 'azdiffs:syntax-theme'

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function readStored(): string | null {
  try {
    return storage()?.getItem(STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

let choice: SyntaxThemeChoice = parseSyntaxThemeChoice(readStored())
/** The label of the theme that last failed to load; cleared by the next choice. */
let problem: string | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The choice now, for code outside React (the pool's starting options). */
export function currentSyntaxTheme(): SyntaxThemeChoice {
  return choice
}

/** Picks the theme for one mode. An unknown id, or one of the other mode, is ignored. */
export function setSyntaxTheme(mode: ThemeMode, id: string): void {
  if (findSyntaxTheme(id)?.mode !== mode) return
  if (choice[mode] === id && problem === null) return
  choice = { ...choice, [mode]: id }
  problem = null
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(choice))
  } catch {
    // Storage blocked: the choice holds for this page.
  }
  notify()
}

/** A theme failed to load: go back to `previous` and say which one failed. */
export function rejectSyntaxTheme(previous: SyntaxThemeChoice, failedLabel: string): void {
  choice = previous
  problem = failedLabel
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(choice))
  } catch {
    // Storage blocked: the choice holds for this page.
  }
  notify()
}

export function useSyntaxTheme(): SyntaxThemeChoice {
  return useSyncExternalStore(subscribe, () => choice)
}

/** The label of the theme that could not be loaded, or null. */
export function useSyntaxThemeProblem(): string | null {
  return useSyncExternalStore(subscribe, () => problem)
}
