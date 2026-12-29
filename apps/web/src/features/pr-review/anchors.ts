// What a new-thread composer is attached to, and the stable keys that name its draft.
import { messages } from '../../i18n/index.ts'
import type { DiffSide } from '../pr-files/thread-anchors.ts'

export type ComposerAnchor =
  | { kind: 'line'; path: string; side: DiffSide; startLine: number; endLine: number }
  | { kind: 'file'; path: string }

export interface ComposerEntry {
  /** The draft key: also identifies the composer. */
  key: string
  anchor: ComposerAnchor
}

/**
 * Line numbers depend on the comparison on screen (the old side of "since update k" is
 * update k), so line anchors carry it; a file anchor does not.
 */
export function newThreadKey(anchor: ComposerAnchor, since: number): string {
  if (anchor.kind === 'file') return `new|file|${anchor.path}`
  return `new|line|${since}|${anchor.side}|${anchor.startLine}|${anchor.endLine}|${anchor.path}`
}

/** The anchor a new-thread draft key names, for the comparison `since`; null otherwise. */
export function parseNewThreadKey(key: string, since: number): ComposerAnchor | null {
  const parts = key.split('|')
  if (parts[0] !== 'new') return null
  if (parts[1] === 'file' && parts.length >= 3)
    return { kind: 'file', path: parts.slice(2).join('|') }
  if (parts[1] !== 'line' || parts.length < 7) return null
  const [, , keySince, side, start, end] = parts
  if (Number(keySince) !== since || (side !== 'additions' && side !== 'deletions')) return null
  const startLine = Number(start)
  const endLine = Number(end)
  if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1) return null
  return { kind: 'line', path: parts.slice(6).join('|'), side, startLine, endLine }
}

/** The draft of a new pull-request-level comment (the Overview's composer). */
export const PULL_REQUEST_COMPOSER_KEY = 'new|pull-request'
/**
 * The unsaved pull request description (Plan 020). No `|`, so it cannot be read as a
 * thread, reply, edit or new-thread key.
 */
export const DESCRIPTION_DRAFT_KEY = 'description'
/** The description that draft was started from. Means nothing without the draft. */
export const DESCRIPTION_BASE_KEY = 'description-base'

export const replyKey = (threadId: number): string => `reply|${threadId}`
export const editKey = (threadId: number, commentId: number): string =>
  `edit|${threadId}|${commentId}`
/** Errors of status changes and deletes on a thread. */
export const threadKey = (threadId: number): string => `thread|${threadId}`

/** The new-thread composer's name: "Comment on line 30", "Comment on lines 30–32 (old version)". */
export function describeAnchor(anchor: ComposerAnchor): string {
  const words = messages().review.newThread
  if (anchor.kind === 'file') return words.commentOnFile
  return words.commentOnLines(anchor.startLine, anchor.endLine, anchor.side === 'deletions')
}
