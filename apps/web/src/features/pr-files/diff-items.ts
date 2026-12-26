// A changed file, its contents and its threads → one CodeView item (pure).
import type { CommentThread } from '@azdiffs/azure-devops'
import {
  type FileContents,
  type FileDiffMetadata,
  type Hunk,
  parseDiffFromFile,
} from '@pierre/diffs'
import type { CodeViewDiffItem, DiffLineAnnotation } from '@pierre/diffs/react'
import { highlightLanguage } from '../../lib/diffs/languages.ts'
import type { ComposerEntry } from '../pr-review/anchors.ts'
import type { ChangedFile } from './change-set.ts'
import type { FileContent } from './file-content.ts'
import {
  anchorThread,
  compareThreads,
  type DiffSide,
  isResolved,
  type ThreadAnchor,
} from './thread-anchors.ts'
import { whitespaceHiddenDiff } from './whitespace.ts'

/** Must match the CodeView option of the same name: gaps this small are shown inline. */
export const COLLAPSED_CONTEXT_THRESHOLD = 1

/** One side of a file as loading progresses. */
export type SideContent =
  | { state: 'absent' }
  /** Not requested yet: large pull requests load files on demand. */
  | { state: 'idle' }
  | { state: 'pending' }
  | { state: 'loaded'; content: FileContent }
  | { state: 'error'; message: string }

/** Why a file's body shows a note instead of (or before) its diff. */
export type FileNotice =
  | { kind: 'loading' }
  /** Large pull requests load the rest on demand. */
  | { kind: 'not-loaded' }
  | { kind: 'binary' }
  | { kind: 'too-large'; reason: 'size' | 'long-line'; bytes: number }
  | { kind: 'error'; message: string }
  /** Whitespace is hidden and every change in this text file is whitespace. */
  | { kind: 'whitespace-only' }

/** A line thread whose line is not in the rendered diff: listed at the top of the file. */
export interface OffDiffThreads {
  side: DiffSide
  lineNumber: number
  threads: CommentThread[]
}

/**
 * What an annotation carries. Renderers switch on `kind` and ignore kinds they do not know.
 */
export type DiffAnnotation =
  | { kind: 'threads'; threads: CommentThread[] }
  /** A new thread being written (its text lives in the draft store, not here). */
  | { kind: 'composer'; entry: ComposerEntry }
  | {
      kind: 'file'
      notice: FileNotice | null
      threads: CommentThread[]
      offDiff: OffDiffThreads[]
    }

export type DiffItem = CodeViewDiffItem<DiffAnnotation>

export type CommentFilter = 'all' | 'active' | 'hidden'

export function filterThreads(
  threads: readonly CommentThread[],
  filter: CommentFilter,
): CommentThread[] {
  if (filter === 'hidden') return []
  if (filter === 'active') return threads.filter((thread) => !isResolved(thread.status))
  return [...threads]
}

/** Threads that belong in the diff, grouped by file path (system, PR-level and deleted dropped). */
export function threadsByPath(
  threads: readonly CommentThread[],
): Map<string, { thread: CommentThread; anchor: ThreadAnchor & { path: string } }[]> {
  const byPath = new Map<
    string,
    { thread: CommentThread; anchor: ThreadAnchor & { path: string } }[]
  >()
  for (const thread of [...threads].sort(compareThreads)) {
    const anchor = anchorThread(thread)
    if (anchor.kind !== 'line' && anchor.kind !== 'file') continue
    const list = byPath.get(anchor.path) ?? []
    list.push({ thread, anchor })
    byPath.set(anchor.path, list)
  }
  return byPath
}

/** Both sides' state → the file's overall state. */
export function fileNotice(oldSide: SideContent, newSide: SideContent): FileNotice | null {
  const sides = [oldSide, newSide]
  for (const side of sides)
    if (side.state === 'error') return { kind: 'error', message: side.message }
  if (sides.some((side) => side.state === 'pending')) return { kind: 'loading' }
  if (sides.some((side) => side.state === 'idle')) return { kind: 'not-loaded' }
  for (const side of sides) {
    if (side.state === 'loaded' && side.content.kind === 'binary') return { kind: 'binary' }
  }
  for (const side of sides) {
    if (side.state === 'loaded' && side.content.kind === 'too-large') {
      return { kind: 'too-large', reason: side.content.reason, bytes: side.content.bytes }
    }
  }
  return null
}

function sideText(side: SideContent): string | null {
  return side.state === 'loaded' && side.content.kind === 'text' ? side.content.text : null
}

/** The cache key of the old version: its blob id, or the path at the base commit. */
export function oldVersionKey(file: ChangedFile, baseCommit: string | null): string {
  return file.originalObjectId ?? `${baseCommit ?? 'base'}:${file.originalPath ?? file.path}`
}

function contents(name: string, text: string, cacheKey: string): FileContents {
  return { name, contents: text, cacheKey, lang: highlightLanguage(name) }
}

/**
 * The file's diff from both versions (the expensive step). Null when a side is not
 * text yet; the caller then shows a placeholder. `hideWhitespace` leaves whitespace-only
 * line changes out of the hunks of a file that has both versions.
 */
export function buildFileDiff(
  file: ChangedFile,
  oldSide: SideContent,
  newSide: SideContent,
  baseCommit: string | null,
  options: { hideWhitespace?: boolean } = {},
): FileDiffMetadata | null {
  const oldText = file.change === 'added' ? null : sideText(oldSide)
  const newText = file.change === 'deleted' ? null : sideText(newSide)
  if (
    (file.change !== 'added' && oldText === null) ||
    (file.change !== 'deleted' && newText === null)
  ) {
    return null
  }
  const oldName = file.originalPath ?? file.path
  const oldFile =
    oldText === null ? null : contents(oldName, oldText, oldVersionKey(file, baseCommit))
  const newFile =
    newText === null ? null : contents(file.path, newText, file.objectId ?? `new:${file.path}`)
  if (options.hideWhitespace === true && oldFile !== null && newFile !== null) {
    return whitespaceHiddenDiff(oldFile, newFile)
  }
  return parseDiffFromFile(oldFile, newFile)
}

/** A header-only diff for a file whose contents are not shown (yet), with the right shape. */
export function placeholderFileDiff(file: ChangedFile): FileDiffMetadata {
  const oldName = file.originalPath ?? file.path
  const empty = (name: string) => ({ name, contents: '', cacheKey: `placeholder:${name}` })
  const oldFile = file.change === 'added' ? null : empty(oldName)
  const newFile = file.change === 'deleted' ? null : empty(file.path)
  const fileDiff = parseDiffFromFile(oldFile, newFile)
  // Keep the header honest: a placeholder never claims to be a pure rename or unchanged.
  if (file.change === 'renamed') fileDiff.prevName = oldName
  return fileDiff
}

export function diffStats(fileDiff: FileDiffMetadata): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const hunk of fileDiff.hunks) {
    additions += hunk.additionLines
    deletions += hunk.deletionLines
  }
  return { additions, deletions }
}

/**
 * Whether a line of one side is rendered without expanding context: inside a hunk, or in
 * a gap no larger than `COLLAPSED_CONTEXT_THRESHOLD`.
 */
export function isLineRendered(
  fileDiff: FileDiffMetadata,
  side: DiffSide,
  lineNumber: number,
  threshold = COLLAPSED_CONTEXT_THRESHOLD,
): boolean {
  const total = side === 'additions' ? fileDiff.additionLines.length : fileDiff.deletionLines.length
  if (lineNumber < 1 || lineNumber > total) return false
  let previousEnd = 0
  for (const hunk of fileDiff.hunks) {
    const [start, count] = hunkRange(hunk, side)
    if (lineNumber < start) return start - 1 - previousEnd <= threshold
    if (lineNumber < start + count) return true
    previousEnd = start + count - 1
  }
  return total - previousEnd <= threshold
}

/** The uninterrupted run of additions or deletions containing this line, in file coordinates. */
export function changeAtLine(fileDiff: FileDiffMetadata, side: DiffSide, lineNumber: number) {
  for (const hunk of fileDiff.hunks) {
    for (const content of hunk.hunkContent) {
      if (content.type !== 'change') continue
      const [start, count] =
        side === 'additions'
          ? [content.additionLineIndex, content.additions]
          : [content.deletionLineIndex, content.deletions]
      if (lineNumber > start && lineNumber <= start + count) {
        return { startLine: start + 1, endLine: start + count, hunk }
      }
    }
  }
  return null
}

/** The first changed line of a diff, where `c` opens a composer without a selection. */
export function firstChangedLine(
  fileDiff: FileDiffMetadata,
): { side: DiffSide; lineNumber: number } | null {
  for (const hunk of fileDiff.hunks) {
    for (const content of hunk.hunkContent) {
      if (content.type !== 'change') continue
      if (content.additions > 0)
        return { side: 'additions', lineNumber: content.additionLineIndex + 1 }
      if (content.deletions > 0)
        return { side: 'deletions', lineNumber: content.deletionLineIndex + 1 }
    }
  }
  return null
}

/** A line's text without its line break, or null when the side has no such line. */
export function lineTextOf(
  fileDiff: FileDiffMetadata,
  side: DiffSide,
  lineNumber: number,
): string | null {
  const lines = side === 'additions' ? fileDiff.additionLines : fileDiff.deletionLines
  const text = lines[lineNumber - 1]
  return text === undefined ? null : text.replace(/\r?\n$/, '')
}

function hunkRange(hunk: Hunk, side: DiffSide): [number, number] {
  return side === 'additions'
    ? [hunk.additionStart, hunk.additionCount]
    : [hunk.deletionStart, hunk.deletionCount]
}

export interface DiffItemInput {
  file: ChangedFile
  /** The parsed diff, or null to render a placeholder. */
  fileDiff: FileDiffMetadata | null
  notice: FileNotice | null
  /** This file's threads (from `threadsByPath`), already filtered. */
  threads: readonly { thread: CommentThread; anchor: ThreadAnchor }[]
  collapsed: boolean
  version: number
  /** Open new-thread composers on this file. */
  composers?: readonly ComposerEntry[]
}

export function buildDiffItem({
  file,
  fileDiff,
  notice,
  threads,
  collapsed,
  version,
  composers = [],
}: DiffItemInput): DiffItem {
  const diff = fileDiff ?? placeholderFileDiff(file)
  const rendered = fileDiff !== null
  const lineGroups = new Map<
    string,
    { side: DiffSide; lineNumber: number; threads: CommentThread[] }
  >()
  const fileThreads: CommentThread[] = []
  for (const { thread, anchor } of threads) {
    if (anchor.kind === 'file') {
      fileThreads.push(thread)
    } else if (anchor.kind === 'line') {
      const key = `${anchor.side}:${anchor.lineNumber}`
      const group = lineGroups.get(key) ?? {
        side: anchor.side,
        lineNumber: anchor.lineNumber,
        threads: [],
      }
      group.threads.push(thread)
      lineGroups.set(key, group)
    }
  }

  const annotations: DiffLineAnnotation<DiffAnnotation>[] = []
  const offDiff: OffDiffThreads[] = []
  for (const group of lineGroups.values()) {
    const threadsInOrder = group.threads.sort(compareThreads)
    if (rendered && isLineRendered(diff, group.side, group.lineNumber)) {
      annotations.push({
        side: group.side,
        lineNumber: group.lineNumber,
        metadata: { kind: 'threads', threads: threadsInOrder },
      })
    } else {
      offDiff.push({ side: group.side, lineNumber: group.lineNumber, threads: threadsInOrder })
    }
  }
  offDiff.sort((a, b) => a.lineNumber - b.lineNumber || a.side.localeCompare(b.side))
  if (notice !== null || fileThreads.length > 0 || offDiff.length > 0) {
    annotations.unshift({
      side: file.change === 'deleted' ? 'deletions' : 'additions',
      lineNumber: 0,
      metadata: { kind: 'file', notice, threads: fileThreads.sort(compareThreads), offDiff },
    })
  }
  // Composers go first: CodeView keys annotations by position, so threads arriving
  // while someone types never shift (and remount) a composer.
  const fileSide = file.change === 'deleted' ? 'deletions' : 'additions'
  const composerAnnotations: DiffLineAnnotation<DiffAnnotation>[] = composers.map((entry) => {
    const { anchor } = entry
    const onLine =
      anchor.kind === 'line' && rendered && isLineRendered(diff, anchor.side, anchor.endLine)
    return {
      side: onLine && anchor.kind === 'line' ? anchor.side : fileSide,
      lineNumber: onLine && anchor.kind === 'line' ? anchor.endLine : 0,
      metadata: { kind: 'composer', entry },
    }
  })
  annotations.unshift(...composerAnnotations)

  return {
    id: file.path,
    type: 'diff',
    fileDiff: diff,
    annotations,
    collapsed,
    version,
  }
}
