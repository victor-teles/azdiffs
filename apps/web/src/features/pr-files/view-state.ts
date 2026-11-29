// How the reviewer likes the Files view laid out, remembered by this browser.
import { useSyncExternalStore } from 'react'
import type { CommentFilter } from './diff-items.ts'

export type DiffStyle = 'split' | 'unified'
export type Overflow = 'scroll' | 'wrap'
/** Whether changes that are only whitespace are shown. */
export type Whitespace = 'show' | 'hide'

export interface FilesViewState {
  diffStyle: DiffStyle
  overflow: Overflow
  /** File tree width in CSS pixels. */
  panelWidth: number
  panelCollapsed: boolean
  commentFilter: CommentFilter
  whitespace: Whitespace
}

export const PANEL_MIN_WIDTH = 180
export const PANEL_MAX_WIDTH = 640

const DEFAULTS: FilesViewState = {
  diffStyle: 'split',
  overflow: 'scroll',
  panelWidth: 280,
  panelCollapsed: false,
  commentFilter: 'all',
  whitespace: 'show',
}

const STORAGE_KEY = 'azdiffs:files-view'

function clampWidth(width: number): number {
  return Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width)))
}

/** Reads stored state, keeping only well-formed values. */
export function parseViewState(raw: string | null): FilesViewState {
  if (raw === null) return DEFAULTS
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return DEFAULTS
    const record = Object.fromEntries(Object.entries(value))
    return {
      diffStyle: record.diffStyle === 'unified' ? 'unified' : 'split',
      overflow: record.overflow === 'wrap' ? 'wrap' : 'scroll',
      panelWidth:
        typeof record.panelWidth === 'number' && Number.isFinite(record.panelWidth)
          ? clampWidth(record.panelWidth)
          : DEFAULTS.panelWidth,
      panelCollapsed: record.panelCollapsed === true,
      commentFilter:
        record.commentFilter === 'active' || record.commentFilter === 'hidden'
          ? record.commentFilter
          : 'all',
      whitespace: record.whitespace === 'hide' ? 'hide' : 'show',
    }
  } catch {
    return DEFAULTS
  }
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

let state: FilesViewState = parseViewState(storage()?.getItem(STORAGE_KEY) ?? null)
const listeners = new Set<() => void>()

export function updateViewState(patch: Partial<FilesViewState>): void {
  const next = { ...state, ...patch }
  next.panelWidth = clampWidth(next.panelWidth)
  state = next
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage blocked: the choice holds for this page.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useViewState(): FilesViewState {
  return useSyncExternalStore(subscribe, () => state)
}
