// The review queue picker: promptSelect with pull request rows, a rule, and one last
// entry that opens the home page. Keys in, a choice out; nothing here starts a server.
import { sanitizeTerminalText } from '../prompts/sanitize.ts'
import { promptSelect, type SelectItem } from '../prompts/select.ts'
import { isPromptCancelled, type PromptInput, type PromptOutput } from '../prompts/terminal.ts'
import { truncateToWidth } from '../prompts/text-width.ts'
import {
  createLayout,
  formatRow,
  type QueueItem,
  type QueueSection,
  repositoryLabel,
} from './format.ts'

export type PickerChoice =
  | { kind: 'open'; item: QueueItem }
  | { kind: 'home' }
  /** Esc, Ctrl+C, or the input closed. */
  | { kind: 'quit' }

type Value = { kind: 'open'; item: QueueItem } | { kind: 'home' }

export interface RunPickerOptions {
  items: readonly QueueItem[]
  input: PromptInput
  output: PromptOutput
  /** Lines under the list, such as organizations that could not be loaded. Sanitized here. */
  notes?: readonly string[]
  /** The repository the list is limited to (the current clone's), or null for the review queue. */
  repository?: string | null
  /** Color the status words. Callers pass true only for a terminal without NO_COLOR. */
  color?: boolean
  now?: () => number
}

export const HOME_LABEL = 'Open azdiffs in the browser'

/** Section headings of a repository's list. */
export const SECTION_HEADINGS: Readonly<Record<QueueSection, string>> = {
  branch: 'This branch',
  review: 'Waiting for your review',
  other: 'Other pull requests',
}
export const PICKER_FOOTER = '↑↓ move · type to filter · enter open · esc quit'

export function pickerMessage(count: number, repository: string | null = null): string {
  return repository === null
    ? `Pull requests waiting for your review (${count})`
    : `Pull requests in ${sanitizeTerminalText(repository)} (${count})`
}

/** Typing matches the title, repository (with organization), author, or id (`!12` or `12`). */
export function matchesQuery(item: QueueItem, query: string, showOrganization: boolean): boolean {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return true
  const pr = item.entry.pullRequest
  const id = needle.startsWith('!') ? needle.slice(1) : needle
  return (
    sanitizeTerminalText(pr.title).toLowerCase().includes(needle) ||
    repositoryLabel(item, showOrganization).toLowerCase().includes(needle) ||
    sanitizeTerminalText(pr.author.displayName).toLowerCase().includes(needle) ||
    (id.length > 0 && /^[0-9]+$/.test(id) && String(pr.pullRequestId).includes(id))
  )
}

/**
 * Shows the queue and resolves with what the user chose. The terminal is restored
 * (raw mode off, cursor shown) on every path, including an error, by `interact()`.
 */
export async function runPicker(options: RunPickerOptions): Promise<PickerChoice> {
  const { items } = options
  const now = options.now ?? Date.now
  const style = { color: options.color === true }
  const showOrganization = new Set(items.map((item) => item.organization)).size > 1
  const layout = createLayout(items, { showOrganization, now: now() })

  const home: SelectItem<Value> = {
    value: { kind: 'home' },
    label: HOME_LABEL,
    pinned: true,
    separatorBefore: true,
  }
  const rows: SelectItem<Value>[] = items.map((item) => ({
    value: { kind: 'open', item },
    label: sanitizeTerminalText(item.entry.pullRequest.title),
    ...(item.section === undefined ? {} : { group: SECTION_HEADINGS[item.section] }),
  }))

  try {
    const value = await promptSelect<Value>(options, {
      message: pickerMessage(items.length, options.repository ?? null),
      items: [...rows, home],
      filter: true,
      footer: PICKER_FOOTER,
      notes: (options.notes ?? []).map(sanitizeTerminalText),
      renderGroup: (group, width) => {
        const heading = truncateToWidth(group, width)
        return style.color ? `\u001b[1m${heading}\u001b[0m` : heading
      },
      renderRow: (row, { width }) =>
        row.value.kind === 'home' ? HOME_LABEL : formatRow(row.value.item, width, layout, style),
      matches: (row, query) =>
        row.value.kind === 'open' && matchesQuery(row.value.item, query, showOrganization),
      summary: (row) => {
        if (row.value.kind === 'home') return HOME_LABEL
        const pr = row.value.item.entry.pullRequest
        return `${repositoryLabel(row.value.item, showOrganization)} !${pr.pullRequestId} ${sanitizeTerminalText(pr.title)}`
      },
    })
    return value
  } catch (error) {
    if (isPromptCancelled(error)) return { kind: 'quit' }
    throw error
  }
}
