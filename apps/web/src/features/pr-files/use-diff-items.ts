// Turns the change set, loaded contents and threads into CodeView items. Diffs are
// computed in time-boxed slices between frames so a burst of arrivals never freezes the
// page; until a file's diff is ready it keeps a placeholder in its final position.
import type { CommentThread } from '@azdiffs/azure-devops'
import type { FileDiffMetadata } from '@pierre/diffs'
import { useEffect, useMemo, useRef, useState } from 'react'
import { messages } from '../../i18n/index.ts'
import type { ComposerEntry } from '../pr-review/anchors.ts'
import type { ChangedFile, ChangeSet } from './change-set.ts'
import {
  buildDiffItem,
  buildFileDiff,
  type CommentFilter,
  type DiffItem,
  diffStats,
  type FileNotice,
  fileNotice,
  filterThreads,
  type SideContent,
  threadsByPath,
} from './diff-items.ts'
import type { FileSides } from './use-file-contents.ts'

/** Main-thread time one slice of diff computation may take. */
const SLICE_BUDGET_MS = 8

interface Parsed {
  id: number
  old: SideContent
  new: SideContent
  fileDiff: FileDiffMetadata | null
  error: string | null
}

export interface FileSummary {
  file: ChangedFile
  notice: FileNotice | null
  /** Null until the diff is computed. */
  stats: { additions: number; deletions: number } | null
  threadCount: number
}

export interface DiffItems {
  items: DiffItem[]
  summaries: ReadonlyMap<string, FileSummary>
  /** Files settled: diff computed, or shown without one (binary, large, failed). */
  ready: number
}

function isReady(side: SideContent): boolean {
  return side.state === 'absent' || side.state === 'loaded'
}

export function useDiffItems({
  changeSet,
  sides,
  threads,
  filter,
  collapsed,
  priority,
  composers = NO_COMPOSERS,
}: {
  changeSet: ChangeSet | null
  sides: ReadonlyMap<string, FileSides>
  threads: readonly CommentThread[] | undefined
  filter: CommentFilter
  collapsed: (file: ChangedFile) => boolean
  /** Paths to compute first (the ones on screen). */
  priority: readonly string[]
  /** Open new-thread composers. */
  composers?: readonly ComposerEntry[]
}): DiffItems {
  const parsed = useRef(new Map<string, Parsed>())
  const versions = useRef(new Map<string, { signature: string; item: DiffItem }>())
  const nextId = useRef(1)
  const [parseRevision, setParseRevision] = useState(0)

  // A new comparison starts from fresh items (same paths may now mean other versions).
  const changeSetRef = useRef<ChangeSet | null>(null)
  if (changeSetRef.current !== changeSet) {
    changeSetRef.current = changeSet
    parsed.current = new Map()
  }

  // Compute diffs whose two sides have arrived, a time-boxed slice at a time.
  useEffect(() => {
    if (changeSet === null) return
    const baseCommit = changeSet.baseCommit
    const order = new Map(changeSet.files.map((file, index) => [file.path, index]))
    const todo = changeSet.files
      .filter((file) => {
        const state = sides.get(file.path)
        if (state === undefined || !isReady(state.old) || !isReady(state.new)) return false
        const done = parsed.current.get(file.path)
        return done === undefined || done.old !== state.old || done.new !== state.new
      })
      .sort((a, b) => {
        const pa = priority.indexOf(a.path)
        const pb = priority.indexOf(b.path)
        if (pa !== pb) return (pa === -1 ? 1e9 : pa) - (pb === -1 ? 1e9 : pb)
        return (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0)
      })
    if (todo.length === 0) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const slice = () => {
      const deadline = performance.now() + SLICE_BUDGET_MS
      let changed = false
      while (todo.length > 0 && performance.now() < deadline) {
        const file = todo.shift() as ChangedFile
        const state = sides.get(file.path)
        if (state === undefined) continue
        let fileDiff: FileDiffMetadata | null = null
        let error: string | null = null
        if (fileNotice(state.old, state.new) === null) {
          try {
            fileDiff = buildFileDiff(file, state.old, state.new, baseCommit)
          } catch (cause) {
            error = cause instanceof Error ? cause.message : messages().files.errors.diffFailed
          }
        }
        parsed.current.set(file.path, {
          id: nextId.current++,
          old: state.old,
          new: state.new,
          fileDiff,
          error,
        })
        changed = true
      }
      if (changed && !cancelled) setParseRevision((revision) => revision + 1)
      if (todo.length > 0 && !cancelled) timer = setTimeout(slice, 0)
    }
    timer = setTimeout(slice, 0)
    return () => {
      cancelled = true
      if (timer !== null) clearTimeout(timer)
    }
  }, [changeSet, sides, priority])

  const grouped = useMemo(() => threadsByPath(threads ?? []), [threads])
  const composersByPath = useMemo(() => {
    const byPath = new Map<string, ComposerEntry[]>()
    for (const entry of composers) {
      const list = byPath.get(entry.anchor.path) ?? []
      list.push(entry)
      byPath.set(entry.anchor.path, list)
    }
    return byPath
  }, [composers])

  // biome-ignore lint/correctness/useExhaustiveDependencies: parseRevision signals new diffs in the ref.
  return useMemo(() => {
    const items: DiffItem[] = []
    const summaries = new Map<string, FileSummary>()
    let ready = 0
    for (const file of changeSet?.files ?? []) {
      const state = sides.get(file.path) ?? {
        old: { state: 'pending' } as SideContent,
        new: { state: 'pending' } as SideContent,
      }
      const done = parsed.current.get(file.path)
      const current = done !== undefined && done.old === state.old && done.new === state.new
      let notice = fileNotice(state.old, state.new)
      let fileDiff: FileDiffMetadata | null = null
      let parsedId = 0
      if (current) {
        parsedId = done.id
        if (done.error !== null) notice = { kind: 'error', message: done.error }
        else fileDiff = done.fileDiff
      } else if (notice === null) {
        notice = { kind: 'loading' }
      }
      // Counted: a computed diff, or a file that will not have one (binary, large, failed).
      if (
        fileDiff !== null ||
        (notice !== null && notice.kind !== 'loading' && notice.kind !== 'not-loaded')
      ) {
        ready++
      }
      const fileThreads = grouped.get(file.path) ?? []
      const shown = new Set(
        filterThreads(
          fileThreads.map((entry) => entry.thread),
          filter,
        ),
      )
      const visible = fileThreads.filter((entry) => shown.has(entry.thread))
      const isCollapsed = collapsed(file)
      const fileComposers = composersByPath.get(file.path) ?? NO_COMPOSERS
      const signature = [
        parsedId,
        JSON.stringify(notice),
        isCollapsed,
        visible.map((entry) => threadSignature(entry.thread)).join(','),
        fileComposers.map((entry) => entry.key).join(','),
      ].join('|')
      const previous = versions.current.get(file.path)
      let item: DiffItem
      if (previous !== undefined && previous.signature === signature) {
        item = previous.item
      } else {
        item = buildDiffItem({
          file,
          fileDiff,
          notice,
          threads: visible,
          collapsed: isCollapsed,
          version: (previous?.item.version ?? 0) + 1,
          composers: fileComposers,
        })
        versions.current.set(file.path, { signature, item })
      }
      items.push(item)
      summaries.set(file.path, {
        file,
        notice,
        stats: fileDiff === null ? null : diffStats(fileDiff),
        threadCount: fileThreads.length,
      })
    }
    return { items, summaries, ready }
  }, [changeSet, sides, grouped, filter, collapsed, parseRevision, composersByPath])
}

const NO_COMPOSERS: readonly ComposerEntry[] = []

/** Changes whenever what a thread card shows changes (status, comments, edits, deletes). */
function threadSignature(thread: CommentThread): string {
  const comments = thread.comments
    .map(
      (comment) =>
        `${comment.id}.${comment.lastUpdatedDate ?? ''}.${comment.isDeleted ? 1 : 0}.${comment.content.length}`,
    )
    .join(';')
  return `${thread.id}@${thread.lastUpdatedDate ?? ''}:${thread.status ?? ''}:${thread.isDeleted ? 1 : 0}:${comments}`
}
