// Single-key shortcuts for the Files view. `@tanstack/react-hotkeys` was 0.x when this
// was written, so this is one small keydown module instead.
import { useEffect, useRef } from 'react'

export interface Shortcut {
  keys: string
  description: string
}

/** Shown by `?`; keep in step with the handlers in files-view.tsx. */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: 'j / k', description: 'Next / previous file' },
  { keys: 'n / p', description: 'Next / previous comment thread' },
  {
    keys: 'c',
    description: 'Comment on the selected lines (or the first change of the current file)',
  },
  { keys: 'v', description: 'Mark the current file viewed (collapses it), or not' },
  { keys: 'x', description: 'Collapse / expand the current file' },
  { keys: 's', description: 'Split / unified layout' },
  { keys: 'w', description: 'Wrap / scroll long lines' },
  { keys: 't', description: 'Filter files' },
  { keys: '⌘F / Ctrl+F', description: 'Search in the diff' },
  { keys: '⌘K / Ctrl+K', description: 'Go to another pull request' },
  { keys: 'g o / g f / g c', description: 'Overview / review changes / commits' },
  { keys: 'g x', description: 'Conflicts (when the pull request has any)' },
  { keys: '?', description: 'Show these shortcuts' },
]

/** Shown by `?` in the Conflicts tab; keep in step with conflicts-view.tsx. */
export const CONFLICT_SHORTCUTS: readonly Shortcut[] = [
  { keys: 'j / k', description: 'Next / previous file' },
  { keys: 'n / p', description: 'Next / previous conflict' },
  { keys: 'c', description: 'Combine both changes (when they touch different lines)' },
  { keys: '1 / 2 / 3', description: 'Use this pull request / the target / both' },
  { keys: 'space', description: 'Pick the focused line' },
  { keys: 'e', description: 'Edit the result of the conflict' },
  { keys: 'o', description: 'Show / hide the original lines' },
  { keys: '⌘↵ / Ctrl+↵', description: 'Mark the file resolved' },
  { keys: '⌘Z / Ctrl+Z', description: 'Undo the last choice' },
  { keys: 'g o / g f / g x', description: 'Overview / review changes / conflicts' },
  { keys: '?', description: 'Show these shortcuts' },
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
