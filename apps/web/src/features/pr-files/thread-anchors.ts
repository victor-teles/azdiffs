// Comment threads ↔ where they belong in the diff (pure). `anchorThread` reads a thread's
// position; `toThreadContext` is its inverse for new threads, the one owner of how a
// selection becomes a request's thread context. The two must round-trip.
import {
  type CommentThread,
  fileThreadContext,
  type NewThreadPullRequestContext,
  type ThreadComment,
  type ThreadFileContext,
  type ThreadStatus,
} from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'
import { type ChangedFile, toDisplayPath, toRepositoryPath } from './change-set.ts'

/** The diff engine's sides: additions = the new version (right), deletions = the old one (left). */
export type DiffSide = 'additions' | 'deletions'

export type ThreadAnchor =
  /** Under `lineNumber` (the thread's end line) on one side; `startLineNumber` for ranges. */
  | { kind: 'line'; path: string; side: DiffSide; lineNumber: number; startLineNumber: number }
  /** A comment on the file as a whole: above the first hunk. */
  | { kind: 'file'; path: string }
  /** Discussion on the pull request itself (Plan 007), not shown in the diff. */
  | { kind: 'pull-request' }
  /** An activity record (votes, pushes, policies), never shown inline. */
  | { kind: 'system' }
  /** Deleted, or every comment in it deleted. */
  | { kind: 'deleted' }

export function anchorThread(thread: CommentThread): ThreadAnchor {
  if (thread.isDeleted || visibleComments(thread).length === 0) return { kind: 'deleted' }
  if (thread.comments[0]?.commentType === 'system') return { kind: 'system' }
  const context = thread.threadContext
  if (context === null) return { kind: 'pull-request' }
  const path = toDisplayPath(context.filePath)
  if (path.length === 0) return { kind: 'pull-request' }

  const rightEnd = context.rightFileEnd ?? context.rightFileStart
  if (rightEnd !== null && rightEnd.line > 0) {
    const start = context.rightFileStart?.line ?? rightEnd.line
    return {
      kind: 'line',
      path,
      side: 'additions',
      lineNumber: rightEnd.line,
      startLineNumber: Math.min(start, rightEnd.line),
    }
  }
  const leftEnd = context.leftFileEnd ?? context.leftFileStart
  if (leftEnd !== null && leftEnd.line > 0) {
    const start = context.leftFileStart?.line ?? leftEnd.line
    return {
      kind: 'line',
      path,
      side: 'deletions',
      lineNumber: leftEnd.line,
      startLineNumber: Math.min(start, leftEnd.line),
    }
  }
  return { kind: 'file', path }
}

/** Comments that are not deleted, oldest first. */
export function visibleComments(thread: CommentThread): ThreadComment[] {
  return thread.comments.filter((comment) => !comment.isDeleted)
}

const RESOLVED: ReadonlySet<ThreadStatus> = new Set(['fixed', 'closed', 'wontFix', 'byDesign'])

/** Resolved threads start collapsed to one line. */
export function isResolved(status: ThreadStatus | null): boolean {
  return status !== null && RESOLVED.has(status)
}

/** When the thread was started: its own date, else its first comment's. */
export function threadTime(thread: CommentThread): number {
  const value = thread.publishedDate ?? thread.comments[0]?.publishedDate ?? null
  const time = value === null ? Number.NaN : Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

/** Oldest first; ties by id, so the order is stable. */
export function compareThreads(a: CommentThread, b: CommentThread): number {
  return threadTime(a) - threadTime(b) || a.id - b.id
}

/** A thread's status in words, looked up when read (in the page's language). */
export const THREAD_STATUS_LABELS: Readonly<Record<ThreadStatus, string>> = {
  get active() {
    return messages().files.threadStatus.active
  },
  get pending() {
    return messages().files.threadStatus.pending
  },
  get fixed() {
    return messages().files.threadStatus.fixed
  },
  get wontFix() {
    return messages().files.threadStatus.wontFix
  },
  get closed() {
    return messages().files.threadStatus.closed
  },
  get byDesign() {
    return messages().files.threadStatus.byDesign
  },
  get unknown() {
    return messages().files.threadStatus.unknown
  },
}

/** A selection in the diff engine's terms (its `SelectedLineRange`). */
export interface LineSelection {
  start: number
  end: number
  side?: DiffSide
  endSide?: DiffSide
}

export interface SelectedLines {
  side: DiffSide
  startLine: number
  endLine: number
}

/**
 * A thread covers lines of one side. A selection across both sides anchors to the side
 * and line where it ended; otherwise it covers its lines in order, whichever way it was dragged.
 */
export function normalizeSelection(selection: LineSelection): SelectedLines {
  const side = selection.side ?? 'additions'
  const endSide = selection.endSide ?? side
  if (endSide !== side) return { side: endSide, startLine: selection.end, endLine: selection.end }
  return {
    side,
    startLine: Math.min(selection.start, selection.end),
    endLine: Math.max(selection.start, selection.end),
  }
}

/** The comparison a thread is written against: iteration N, against the base or update k. */
export interface ThreadComparison {
  iteration: number
  /** "Since update k": k. Omitted for all changes. */
  baseIteration?: number
}

interface ThreadContextBase {
  file: ChangedFile
  comparison: ThreadComparison
}

export interface LineThreadInput extends ThreadContextBase {
  side: DiffSide
  startLine: number
  endLine: number
  /** Characters on `endLine` without the line break. */
  endLineLength: number
}

export type ThreadContextInput = LineThreadInput | ThreadContextBase

export interface NewThreadContext {
  threadContext: ThreadFileContext
  pullRequestThreadContext: NewThreadPullRequestContext
}

/**
 * The thread context of a new comment on a file or on lines of it. Added files only have
 * a new version and deleted files only an old one, so their side is forced. The iteration
 * context matches what the Azure DevOps web UI writes: `{ N, N }` for all changes (checked
 * live), `{ k, N }` for "since update k".
 */
export function toThreadContext(input: ThreadContextInput): NewThreadContext {
  const { file, comparison } = input
  const filePath = toRepositoryPath(file.path)
  let threadContext: ThreadFileContext
  if ('side' in input) {
    const side: DiffSide =
      file.change === 'added' ? 'additions' : file.change === 'deleted' ? 'deletions' : input.side
    const startLine = Math.max(1, Math.min(input.startLine, input.endLine))
    const endLine = Math.max(1, input.startLine, input.endLine)
    threadContext = fileThreadContext(filePath, {
      side: side === 'additions' ? 'right' : 'left',
      startLine,
      endLine,
      endLineLength: Math.max(0, input.endLineLength),
    })
  } else {
    threadContext = fileThreadContext(filePath, null)
  }
  return {
    threadContext,
    pullRequestThreadContext: {
      changeTrackingId: file.changeTrackingId,
      iterationContext: {
        firstComparingIteration: comparison.baseIteration ?? comparison.iteration,
        secondComparingIteration: comparison.iteration,
      },
    },
  }
}
