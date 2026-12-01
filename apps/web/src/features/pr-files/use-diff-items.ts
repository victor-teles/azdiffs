// Turns the change set, loaded contents and threads into CodeView items. Diffs are
// computed in workers (diff-compute.ts) so neither a burst of arrivals nor one large file
// freezes the page; until a file's diff is ready it keeps a placeholder in its final position.
// Switching "hide whitespace" recomputes from the contents in memory and keeps showing the
// diff in the other mode until the new one is ready.
import type { CommentThread } from '@azdiffs/azure-devops'
import type { FileDiffMetadata } from '@pierre/diffs'
import { useEffect, useMemo, useRef, useState } from 'react'
import { messages } from '../../i18n/index.ts'
import type { ComposerEntry } from '../pr-review/anchors.ts'
import type { ChangedFile, ChangeSet } from './change-set.ts'
import { computeFileDiff, type DiffJobResult } from './diff-compute.ts'
import {
  buildDiffItem,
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

/** Diffs waiting in the workers at once. */
const IN_FLIGHT = 4

/** The inputs of one file's diff. */
interface Job {
  old: SideContent
  new: SideContent
  /** Computed with whitespace-only changes left out. */
  hidden: boolean
}

interface Parsed extends Job {
  id: number
  fileDiff: FileDiffMetadata | null
  error: string | null
  /** Hidden, and every change between the two (different) texts was whitespace. */
  whitespaceOnly: boolean
}

export interface FileSummary {
  file: ChangedFile
  notice: FileNotice | null
  /** Null until the diff is computed. */
  stats: { additions: number; deletions: number } | null
  threadCount: number
  /** `stats` come from a diff with whitespace-only changes left out. */
  whitespaceHidden: boolean
}

export interface LineTotals {
  additions: number
  deletions: number
  /** Some counted file has whitespace hidden: not the pull request's real totals. */
  whitespaceHidden: boolean
}

/** The `+a −d` of every file whose diff is computed. */
export function sumTotals(summaries: Iterable<FileSummary>): LineTotals {
  const totals: LineTotals = { additions: 0, deletions: 0, whitespaceHidden: false }
  for (const summary of summaries) {
    if (summary.stats === null) continue
    totals.additions += summary.stats.additions
    totals.deletions += summary.stats.deletions
    if (summary.whitespaceHidden) totals.whitespaceHidden = true
  }
  return totals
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

function textOf(side: SideContent): string | null {
  return side.state === 'loaded' && side.content.kind === 'text' ? side.content.text : null
}

/** Whether whitespace changes can be hidden in this file: it has two text versions. */
function hasTwoTexts(file: ChangedFile, sides: FileSides): boolean {
  return (
    file.change !== 'added' &&
    file.change !== 'deleted' &&
    textOf(sides.old) !== null &&
    textOf(sides.new) !== null
  )
}

export function useDiffItems({
  changeSet,
  sides,
  threads,
  filter,
  collapsed,
  priority,
  composers = NO_COMPOSERS,
  hideWhitespace = false,
  showWhitespaceFor = NO_PATHS,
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
  /** Leave whitespace-only line changes out of the diffs. */
  hideWhitespace?: boolean
  /** Paths whose whitespace changes the reviewer chose to see anyway. */
  showWhitespaceFor?: ReadonlySet<string>
}): DiffItems {
  const parsed = useRef(new Map<string, Parsed>())
  /** Diffs being computed now, by path. */
  const running = useRef(new Map<string, Job>())
  /** Starts the next waiting diffs (the latest effect's queue). */
  const startNext = useRef<() => void>(() => {})
  const revisionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const versions = useRef(new Map<string, { signature: string; item: DiffItem }>())
  const nextId = useRef(1)
  const [parseRevision, setParseRevision] = useState(0)

  // A new comparison starts from fresh items (same paths may now mean other versions).
  const changeSetRef = useRef<ChangeSet | null>(null)
  if (changeSetRef.current !== changeSet) {
    changeSetRef.current = changeSet
    parsed.current = new Map()
    running.current = new Map()
  }

  // Compute diffs whose two sides have arrived, in the diff workers, the files on screen
  // first. Only a few wait in the workers at once, so a scroll can still reorder the rest.
  useEffect(() => {
    if (changeSet === null) return
    const baseCommit = changeSet.baseCommit
    const order = new Map(changeSet.files.map((file, index) => [file.path, index]))
    // Binary, added and deleted files look the same in both modes: a toggle skips them.
    const hideIn = (file: ChangedFile, state: FileSides) =>
      hideWhitespace && !showWhitespaceFor.has(file.path) && hasTwoTexts(file, state)
    const sameJob = (job: Job | undefined, state: FileSides, hidden: boolean) =>
      job !== undefined && job.old === state.old && job.new === state.new && job.hidden === hidden
    const todo = changeSet.files
      .filter((file) => {
        const state = sides.get(file.path)
        if (state === undefined || !isReady(state.old) || !isReady(state.new)) return false
        const hidden = hideIn(file, state)
        return (
          !sameJob(parsed.current.get(file.path), state, hidden) &&
          !sameJob(running.current.get(file.path), state, hidden)
        )
      })
      .sort((a, b) => {
        const pa = priority.indexOf(a.path)
        const pb = priority.indexOf(b.path)
        if (pa !== pb) return (pa === -1 ? 1e9 : pa) - (pb === -1 ? 1e9 : pb)
        return (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0)
      })
    if (todo.length === 0) return
    let active = true
    const start = () => {
      while (active && todo.length > 0 && running.current.size < IN_FLIGHT) {
        const file = todo.shift() as ChangedFile
        const state = sides.get(file.path)
        if (state === undefined) continue
        const job: Job = { old: state.old, new: state.new, hidden: hideIn(file, state) }
        const jobs = running.current
        const results = parsed.current
        jobs.set(file.path, job)
        const work: Promise<DiffJobResult> =
          fileNotice(state.old, state.new) === null
            ? computeFileDiff({ file, ...job, hideWhitespace: job.hidden, baseCommit })
            : Promise.resolve({ ok: true, fileDiff: null })
        void work.then((result) => {
          // A newer job for this file, or another comparison, replaced this one.
          if (jobs.get(file.path) !== job || parsed.current !== results) return
          jobs.delete(file.path)
          const fileDiff = result.ok ? result.fileDiff : null
          results.set(file.path, {
            id: nextId.current++,
            ...job,
            fileDiff,
            error: result.ok ? null : (result.message ?? messages().files.errors.diffFailed),
            whitespaceOnly:
              job.hidden &&
              fileDiff !== null &&
              fileDiff.hunks.length === 0 &&
              textOf(job.old) !== textOf(job.new),
          })
          // Arrivals within a frame become one render.
          if (revisionTimer.current === null) {
            revisionTimer.current = setTimeout(() => {
              revisionTimer.current = null
              setParseRevision((revision) => revision + 1)
            }, 16)
          }
          startNext.current()
        })
      }
    }
    startNext.current = start
    start()
    return () => {
      active = false
    }
  }, [changeSet, sides, priority, hideWhitespace, showWhitespaceFor])
  useEffect(
    () => () => {
      if (revisionTimer.current !== null) clearTimeout(revisionTimer.current)
    },
    [],
  )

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
      // Current for these contents, possibly in the other whitespace mode until recomputed.
      const current = done !== undefined && done.old === state.old && done.new === state.new
      let notice = fileNotice(state.old, state.new)
      let fileDiff: FileDiffMetadata | null = null
      let parsedId = 0
      if (current) {
        parsedId = done.id
        if (done.error !== null) notice = { kind: 'error', message: done.error }
        else fileDiff = done.fileDiff
        // The real diff stays the item's: replies and suggestions on its threads read lines.
        if (notice === null && done.whitespaceOnly) notice = { kind: 'whitespace-only' }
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
        whitespaceHidden: current && fileDiff !== null && done.hidden,
      })
    }
    return { items, summaries, ready }
  }, [changeSet, sides, grouped, filter, collapsed, parseRevision, composersByPath])
}

const NO_COMPOSERS: readonly ComposerEntry[] = []
const NO_PATHS: ReadonlySet<string> = new Set()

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
