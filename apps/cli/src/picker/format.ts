// One picker row per pull request: repository, !id, title, status word, author, age.
// Pure. Every piece of Azure DevOps text is sanitized before it is measured or printed.
import type { ReviewQueueEntry } from '@azdiffs/azure-devops'
import { sanitizeTerminalText } from '../prompts/sanitize.ts'
import {
  displayWidth,
  padEndToWidth,
  padStartToWidth,
  truncateToWidth,
} from '../prompts/text-width.ts'

/**
 * Where a pull request sits in a repository's list: from the checked-out branch, waiting
 * for the user's review, or any other active one.
 */
export type QueueSection = 'branch' | 'review' | 'other'

/** A queue entry and the organization it came from. */
export interface QueueItem {
  /** The saved (lower-cased) organization name. */
  organization: string
  entry: ReviewQueueEntry
  /** The pull request comes from the branch checked out in the current directory. */
  currentBranch?: boolean
  /** The signed-in user wrote it (only a pull request outside the review queue can be). */
  authoredByMe?: boolean
  /** Set only in a repository's list, which shows every active pull request in sections. */
  section?: QueueSection
}

export type StatusWord = 'this branch' | 'draft' | 'conflicts' | 'approved' | 'waiting' | 'rejected'

/**
 * The one word worth showing, if any: this branch, then draft, then conflicts, then the
 * user's own vote.
 */
export function statusWord(item: QueueItem): StatusWord | null {
  const { entry } = item
  if (item.currentBranch === true) return 'this branch'
  if (entry.pullRequest.isDraft) return 'draft'
  if (entry.pullRequest.mergeStatus === 'conflicts') return 'conflicts'
  if (entry.vote > 0) return 'approved'
  if (entry.vote === -10) return 'rejected'
  if (entry.vote < 0) return 'waiting'
  return null
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** `45m`, `3h`, `2d`, `1w`, `5mo`, `2y`. A date in the future reads as `0m`. */
export function formatAge(iso: string, now: number): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const elapsed = Math.max(0, now - then)
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  const days = Math.floor(elapsed / DAY)
  if (days < 7) return `${days}d`
  if (days < 30) return `${Math.floor(days / 7)}w`
  if (days < 365) return `${Math.floor(days / 30)}mo`
  return `${Math.floor(days / 365)}y`
}

/** Column widths shared by every row, so the columns line up. */
export interface RowLayout {
  showOrganization: boolean
  repository: number
  id: number
  /** 0 when no row has a status word. */
  status: number
  author: number
  age: number
  /** Epoch milliseconds the ages are measured from. */
  now: number
}

const MAX_REPOSITORY = 30
const MAX_AUTHOR = 18
const MIN_TITLE = 10
const GAP = '  '

export function repositoryLabel(item: QueueItem, showOrganization: boolean): string {
  const repository = sanitizeTerminalText(item.entry.pullRequest.repository.name)
  return showOrganization ? `${sanitizeTerminalText(item.organization)}/${repository}` : repository
}

function authorLabel(item: QueueItem): string {
  if (item.authoredByMe === true) return 'you'
  return sanitizeTerminalText(item.entry.pullRequest.author.displayName)
}

export function createLayout(
  items: readonly QueueItem[],
  options: { showOrganization: boolean; now: number },
): RowLayout {
  const widest = (values: string[], cap: number): number =>
    Math.min(cap, Math.max(0, ...values.map(displayWidth)))
  return {
    showOrganization: options.showOrganization,
    repository: widest(
      items.map((item) => repositoryLabel(item, options.showOrganization)),
      MAX_REPOSITORY,
    ),
    id: widest(
      items.map((item) => `!${item.entry.pullRequest.pullRequestId}`),
      Number.POSITIVE_INFINITY,
    ),
    status: widest(
      items.map((item) => statusWord(item) ?? ''),
      Number.POSITIVE_INFINITY,
    ),
    author: widest(items.map(authorLabel), MAX_AUTHOR),
    age: widest(
      items.map((item) => formatAge(item.entry.pullRequest.creationDate, options.now)),
      Number.POSITIVE_INFINITY,
    ),
    now: options.now,
  }
}

export interface RowStyle {
  /** Color the status word (never the only signal: the word is always there). */
  color: boolean
}

const STATUS_COLORS: Readonly<Record<StatusWord, string>> = {
  'this branch': '36',
  draft: '2',
  conflicts: '33',
  approved: '32',
  waiting: '33',
  rejected: '31',
}

function paint(text: string, sgr: string, style: RowStyle): string {
  return style.color && text.trim().length > 0 ? `\u001b[${sgr}m${text}\u001b[0m` : text
}

/** Fits a cell: cut with `…` past `width` columns, then padded to exactly `width`. */
function cell(text: string, width: number, align: 'start' | 'end' = 'start'): string {
  const fitted = truncateToWidth(text, width)
  return align === 'start' ? padEndToWidth(fitted, width) : padStartToWidth(fitted, width)
}

/**
 * One row, exactly `width` columns wide whenever the fixed columns leave the title at
 * least ten. The title is the only column that shrinks; below that the row is cut.
 */
export function formatRow(
  item: QueueItem,
  width: number,
  layout: RowLayout,
  style: RowStyle = { color: false },
): string {
  const pr = item.entry.pullRequest
  const word = statusWord(item) ?? ''
  const fixed =
    layout.repository +
    GAP.length +
    layout.id +
    GAP.length +
    GAP.length +
    (layout.status > 0 ? layout.status + GAP.length : 0) +
    layout.author +
    GAP.length +
    layout.age
  const titleWidth = Math.max(MIN_TITLE, width - fixed)

  const parts = [
    cell(repositoryLabel(item, layout.showOrganization), layout.repository),
    cell(`!${pr.pullRequestId}`, layout.id),
    cell(sanitizeTerminalText(pr.title), titleWidth),
    ...(layout.status > 0
      ? [paint(cell(word, layout.status, 'end'), STATUS_COLORS[word as StatusWord] ?? '0', style)]
      : []),
    cell(authorLabel(item), layout.author),
    cell(formatAge(pr.creationDate, layout.now), layout.age, 'end'),
  ]
  return truncateToWidth(parts.join(GAP), width)
}
