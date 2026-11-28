import type { Key } from './keys.ts'
import { sanitizeTerminalText } from './sanitize.ts'
import { type Interaction, interact, type Outcome, type PromptIO } from './terminal.ts'

export interface SelectItem<T> {
  value: T
  /** Shown and matched by the filter. Sanitized before display (it may come from Azure DevOps). */
  label: string
  /** Dimmer text after the label; also matched by the filter. */
  hint?: string
  /** Shown whatever the filter, for entries such as "All projects". */
  pinned?: boolean
  /** Draw a horizontal rule above this entry (unless it is the first one shown). */
  separatorBefore?: boolean
  /**
   * A section name. A heading is drawn above the first entry of each run of entries with the
   * same group, and above the first row of the window, so it stays visible while scrolling.
   */
  group?: string
}

export interface RowContext {
  /** Whether the row is the highlighted one. */
  active: boolean
  /** Columns available for the row, marker excluded. */
  width: number
}

export interface SelectPromptOptions<T> {
  message: string
  items: readonly SelectItem<T>[]
  /** The preselected item: an index, or a predicate on values. Defaults to the first. */
  initial?: number | ((value: T) => boolean)
  /** Type-to-filter. Off: typed letters are ignored. */
  filter?: boolean
  /** Rows visible at once; the list scrolls past this. Default 10. */
  pageSize?: number
  /** Replaces the default `label  hint` row text. Return plain, already-safe text. */
  renderRow?(item: SelectItem<T>, context: RowContext): string
  /** Replaces the default group heading (the group name). Return plain, already-safe text. */
  renderGroup?(group: string, width: number): string
  /** Replaces the default case-insensitive match on label and hint. */
  matches?(item: SelectItem<T>, query: string): boolean
  /** The help line under the list. */
  footer?: string
  /** Lines under the help line, such as warnings. Plain, already-safe text. */
  notes?: readonly string[]
  /** What the answered prompt leaves on screen. Defaults to the label. */
  summary?(item: SelectItem<T>): string
}

export const DEFAULT_PAGE_SIZE = 10
const ACTIVE_MARKER = '❯ '
const INACTIVE_MARKER = '  '
const SEPARATOR = '─'

/**
 * A list with arrow-key movement (Up/Down, PageUp/PageDown, Home/End), optional
 * type-to-filter, and a scrolling window. Enter picks; Esc and Ctrl+C reject with
 * `PromptCancelledError`.
 */
export function promptSelect<T>(io: PromptIO, options: SelectPromptOptions<T>): Promise<T> {
  return interact(io, selectInteraction(options))
}

export function defaultMatches<T>(item: SelectItem<T>, query: string): boolean {
  const needle = query.toLowerCase()
  return (
    item.label.toLowerCase().includes(needle) ||
    (item.hint?.toLowerCase().includes(needle) ?? false)
  )
}

function defaultRow<T>(item: SelectItem<T>): string {
  const label = sanitizeTerminalText(item.label)
  return item.hint === undefined ? label : `${label}  ${sanitizeTerminalText(item.hint)}`
}

export function selectInteraction<T>(options: SelectPromptOptions<T>): Interaction<T> {
  const pageSize = Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE)
  const filtering = options.filter === true
  const matches = options.matches ?? defaultMatches
  const renderRow = options.renderRow ?? defaultRow
  const renderGroup = options.renderGroup ?? ((group: string) => sanitizeTerminalText(group))
  const footer =
    options.footer ??
    (filtering
      ? '↑↓ move · type to filter · enter select · esc cancel'
      : '↑↓ move · enter select · esc cancel')

  let query = ''
  let visible: readonly SelectItem<T>[] = options.items
  let active = initialIndex()
  let offset = 0

  function initialIndex(): number {
    const { initial } = options
    if (typeof initial === 'number') {
      return Math.min(Math.max(0, initial), Math.max(0, options.items.length - 1))
    }
    if (typeof initial === 'function') {
      const index = options.items.findIndex((item) => initial(item.value))
      return index === -1 ? 0 : index
    }
    return 0
  }

  function refilter(): void {
    visible =
      query.length === 0
        ? options.items
        : options.items.filter((item) => item.pinned === true || matches(item, query))
    const firstMatch = visible.findIndex((item) => item.pinned !== true)
    active = query.length === 0 || firstMatch === -1 ? 0 : firstMatch
  }

  function move(to: number): Outcome<T> {
    if (visible.length > 0) active = Math.min(Math.max(0, to), visible.length - 1)
    return { kind: 'update' }
  }

  return {
    hideCursor: true,
    render(width) {
      if (active < offset) offset = active
      if (active >= offset + pageSize) offset = active - pageSize + 1
      offset = Math.max(0, Math.min(offset, Math.max(0, visible.length - pageSize)))

      const header = filtering
        ? `? ${options.message}  ${query.length > 0 ? `filter: ${query}` : '(type to filter)'}`
        : `? ${options.message}`
      const rowWidth = Math.max(1, width - 1 - ACTIVE_MARKER.length)
      const rows: string[] = []
      visible.slice(offset, offset + pageSize).forEach((item, index) => {
        const position = offset + index
        if (item.separatorBefore === true && position > 0) {
          rows.push(`${INACTIVE_MARKER}${SEPARATOR.repeat(rowWidth)}`)
        }
        if (
          item.group !== undefined &&
          (index === 0 || visible[position - 1]?.group !== item.group)
        ) {
          rows.push(renderGroup(item.group, rowWidth + ACTIVE_MARKER.length))
        }
        const isActive = position === active
        const marker = isActive ? ACTIVE_MARKER : INACTIVE_MARKER
        rows.push(`${marker}${renderRow(item, { active: isActive, width: rowWidth })}`)
      })
      if (rows.length === 0) rows.push(`${INACTIVE_MARKER}No matches`)
      const position = visible.length > pageSize ? `  (${active + 1}/${visible.length})` : ''
      return { lines: [header, ...rows, `${footer}${position}`, ...(options.notes ?? [])] }
    },
    handle(key: Key): Outcome<T> {
      switch (key.name) {
        case 'up':
          return move(active - 1)
        case 'down':
          return move(active + 1)
        case 'page-up':
          return move(active - pageSize)
        case 'page-down':
          return move(active + pageSize)
        case 'home':
          return move(0)
        case 'end':
          return move(visible.length - 1)
        case 'enter': {
          const item = visible[active]
          return item === undefined ? { kind: 'update' } : { kind: 'done', value: item.value }
        }
        case 'escape':
          return { kind: 'cancel', reason: 'escape' }
        case 'ctrl-c':
          return { kind: 'cancel', reason: 'ctrl-c' }
        case 'char':
          if (filtering) {
            query += key.text
            refilter()
          }
          return { kind: 'update' }
        case 'backspace':
          if (filtering && query.length > 0) {
            query = Array.from(query).slice(0, -1).join('')
            refilter()
          }
          return { kind: 'update' }
        case 'ctrl-u':
          if (filtering) {
            query = ''
            refilter()
          }
          return { kind: 'update' }
        default:
          return { kind: 'update' }
      }
    },
    summary(value) {
      const item = options.items.find((candidate) => candidate.value === value)
      if (item === undefined) return [`? ${options.message}`]
      const text = options.summary?.(item) ?? sanitizeTerminalText(item.label)
      return [`? ${options.message} ${text}`]
    },
  }
}
