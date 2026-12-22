// The Files side of a review guide: takes the target the Overview's map left in memory,
// opens its file, and goes to the cited line once that file's diff is ready and really
// shows the line. Diffs and threads that arrive above it would push it off the screen, so
// it is kept in place until all are loaded. Anything the reviewer does ends that, and a
// later render never scrolls again.
import { useCallback, useEffect, useRef, useState } from 'react'
import { type GuideFinding, guidePaths, nextUnviewed } from '../pr-summary/guide.ts'
import { type GuideRecord, takeTarget } from '../pr-summary/guide-store.ts'
import type { DiffItem } from './diff-items.ts'
import { checkCitedLine, type JumpProblem } from './guide-jump.ts'
import type { FileSummary } from './use-diff-items.ts'

/** A finding whose line could not be shown; its file is open instead. */
export interface JumpNotice {
  problem: JumpProblem
  finding: GuideFinding
}

export interface GuideReview {
  /** Opens a file at its top. */
  goToFile(path: string): void
  /** Opens the finding's file and then its line. */
  goToFinding(finding: GuideFinding): void
  notice: JumpNotice | null
  dismissNotice(): void
  /** For a line hidden as a whitespace change: shows this file's, then tries again. */
  reveal(): void
}

/** Where the reviewer asked to be. */
interface Move {
  path: string
  /** Null for the top of the file. */
  finding: GuideFinding | null
  /** Wait for the diff with this file's whitespace changes. */
  revealed: boolean
}

/** What a reviewer does when they want to be somewhere else than where the jump leads. */
const INTERRUPTIONS = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const

export function useGuideReview({
  record,
  viewed,
  items,
  summaries,
  threadsLoading,
  openFile,
  scrollTo,
  showWhitespace,
}: {
  /** The guide of exactly the comparison on screen, or null. */
  record: GuideRecord | null
  viewed: ReadonlySet<string>
  items: readonly DiffItem[]
  summaries: ReadonlyMap<string, FileSummary>
  /** The thread cards are not in the items yet. */
  threadsLoading: boolean
  openFile(path: string): void
  /** Scrolls to the finding's line, or to the top of the file without one. */
  scrollTo(path: string, finding: GuideFinding | null): void
  showWhitespace(path: string): void
}): GuideReview {
  const [move, setMove] = useState<Move | null>(null)
  const [notice, setNotice] = useState<JumpNotice | null>(null)
  /** The scroll that the next frame will do. */
  const frame = useRef(0)

  const go = useCallback(
    (path: string, finding: GuideFinding | null) => {
      setNotice(null)
      openFile(path)
      setMove({ path, finding, revealed: false })
    },
    [openFile],
  )
  const goToFile = useCallback((path: string) => go(path, null), [go])
  const goToFinding = useCallback((finding: GuideFinding) => go(finding.path, finding), [go])

  // The map's target, once the diff is on screen. The handlers of that render do the move.
  const ready = items.length > 0
  const arrive = useRef<(record: GuideRecord) => void>(() => {})
  arrive.current = (from) => {
    const target = takeTarget(from)
    if (target === null) return
    if (target.kind === 'finding') {
      const finding = from.guide.findings.find((entry) => entry.id === target.id)
      if (finding !== undefined) goToFinding(finding)
      return
    }
    const paths = guidePaths(from.guide)
    const path = target.kind === 'file' ? target.path : nextUnviewed(paths, viewed, null)
    goToFile(path ?? (paths[0] as string))
  }
  useEffect(() => {
    if (record === null || !ready) return
    const frame = requestAnimationFrame(() => arrive.current(record))
    return () => cancelAnimationFrame(frame)
  }, [record, ready])

  useEffect(() => {
    if (move === null) return
    const { path, finding, revealed } = move
    const item = items.find((entry) => entry.id === path)
    if (record === null || item === undefined) {
      setMove(null)
      return
    }
    if (finding !== null) {
      const summary = summaries.get(path)
      const result = checkCitedLine({ summary, fileDiff: item.fileDiff, finding, revealed })
      // Wait for the diff, and for the card to open: a collapsed one has no lines.
      if (result === 'waiting' || (result === 'ready' && item.collapsed === true)) return
      if (result !== 'ready') {
        setNotice({ problem: result, finding })
        setMove({ path, finding: null, revealed })
        return
      }
    }
    const loading =
      threadsLoading || [...summaries.values()].some((entry) => entry.notice?.kind === 'loading')
    // After this render's items are in the diff view.
    frame.current = requestAnimationFrame(() => {
      scrollTo(path, finding)
      if (!loading) setMove(null)
    })
    return () => cancelAnimationFrame(frame.current)
  }, [move, record, items, summaries, threadsLoading, scrollTo])

  const moving = move !== null
  useEffect(() => {
    if (!moving) return
    const stop = () => {
      cancelAnimationFrame(frame.current)
      setMove(null)
    }
    for (const type of INTERRUPTIONS) window.addEventListener(type, stop, { capture: true })
    return () => {
      for (const type of INTERRUPTIONS) window.removeEventListener(type, stop, { capture: true })
    }
  }, [moving])

  return {
    goToFile,
    goToFinding,
    notice: record === null ? null : notice,
    dismissNotice: useCallback(() => setNotice(null), []),
    reveal: () => {
      if (notice === null) return
      const { finding } = notice
      showWhitespace(finding.path)
      setMove({ path: finding.path, finding, revealed: true })
      setNotice(null)
    },
  }
}
