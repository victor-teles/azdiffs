// Single-key shortcuts for the Files view. `@tanstack/react-hotkeys` was 0.x when this
// was written, so this is one small keydown module instead.
import { useEffect, useRef } from 'react'
import type { Messages } from '../../i18n/index.ts'

export interface Shortcut {
  keys: string
  /** Read while rendering, in the page's language. */
  description(t: Messages): string
}

/** Shown by `?`; keep in step with the handlers in files-view.tsx. */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: 'j / k', description: (t) => t.files.shortcuts.nextFile },
  { keys: 'n / p', description: (t) => t.files.shortcuts.nextThread },
  { keys: 'c', description: (t) => t.files.shortcuts.comment },
  { keys: 'v', description: (t) => t.files.shortcuts.viewed },
  { keys: 'x', description: (t) => t.files.shortcuts.collapse },
  { keys: 's', description: (t) => t.files.shortcuts.layout },
  { keys: 'w', description: (t) => t.files.shortcuts.wrap },
  { keys: 'i', description: (t) => t.files.shortcuts.whitespace },
  { keys: 't', description: (t) => t.files.shortcuts.filter },
  { keys: '⌘F / Ctrl+F', description: (t) => t.files.shortcuts.search },
  { keys: '⌘K / Ctrl+K', description: (t) => t.files.shortcuts.goToPullRequest },
  { keys: 'g o / g f / g c', description: (t) => t.files.shortcuts.goToTabs },
  { keys: 'g x', description: (t) => t.files.shortcuts.goToConflicts },
  { keys: '?', description: (t) => t.files.shortcuts.help },
]

/** Shown by `?` in the Conflicts tab; keep in step with conflicts-view.tsx. */
export const CONFLICT_SHORTCUTS: readonly Shortcut[] = [
  { keys: 'j / k', description: (t) => t.files.shortcuts.nextFile },
  { keys: 'n / p', description: (t) => t.files.shortcuts.conflicts.nextConflict },
  { keys: 'c', description: (t) => t.files.shortcuts.conflicts.combine },
  { keys: '1 / 2 / 3', description: (t) => t.files.shortcuts.conflicts.pick },
  { keys: 'space', description: (t) => t.files.shortcuts.conflicts.pickLine },
  { keys: 'e', description: (t) => t.files.shortcuts.conflicts.edit },
  { keys: 'o', description: (t) => t.files.shortcuts.conflicts.original },
  { keys: '⌘↵ / Ctrl+↵', description: (t) => t.files.shortcuts.conflicts.resolve },
  { keys: '⌘Z / Ctrl+Z', description: (t) => t.files.shortcuts.conflicts.undo },
  { keys: 'g o / g f / g x', description: (t) => t.files.shortcuts.conflicts.goToTabs },
  { keys: '?', description: (t) => t.files.shortcuts.help },
]

/** Whether a key event comes from somewhere the user types (inputs, editors, shadow DOM inputs). */
export function isTypingTarget(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0] ?? event.target
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag !== 'INPUT') return false
  const type = (target as HTMLInputElement).type
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes(type)
}

/**
 * Calls `handlers[key]` for plain key presses (no Ctrl, Cmd or Alt) outside inputs. The
 * handlers object may change on every render.
 */
export function useShortcuts(handlers: Readonly<Record<string, () => void>>, enabled = true): void {
  const current = useRef(handlers)
  current.current = handlers
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.repeat && event.key === '?')) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (isTypingTarget(event)) return
      const handler = current.current[event.key]
      if (handler === undefined) return
      event.preventDefault()
      handler()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
