// Review mode (the Files page): the review sidebar with the file tree on the left, every
// changed file as a card in one virtualized diff on the right, comment threads in place, and
// composers for new ones (gutter `+`, a line selection and `c`, or "Comment on file"). The
// same workspace shows a single commit's diff read-only: no threads, composers, viewed state
// or comparison picker.
import {
  isAzureDevOpsError,
  type PullRequest,
  pullRequestWebUrl,
  stayInAzureDevOps,
} from '@azdiffs/azure-devops'
import {
  CodeView,
  type CodeViewHandle,
  type CodeViewReactOptions,
  type SelectedLineRange,
} from '@pierre/diffs/react'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { AppFrame, PageMessage } from '../../../app/shell.tsx'
import { IconButton, LineCounts, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { CloseIcon, ConflictIcon, SearchIcon, SidebarIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { useColorSchemeMode } from '../../../lib/color-scheme.ts'
import {
  setSyntaxTheme,
  useSyntaxTheme,
  useSyntaxThemeProblem,
} from '../../../lib/diffs/syntax-theme-store.ts'
import { CODE_VIEW_CSS, codeBackgroundStyle, themesFor } from '../../../lib/diffs/syntax-themes.ts'
import { useConflicts } from '../../pr-conflicts/queries.ts'
import type { ComposerAnchor } from '../../pr-review/anchors.ts'
import {
  type ReviewComparison,
  ReviewProvider,
  useReviewController,
} from '../../pr-review/review-controller.tsx'
import { useReviewUi } from '../../pr-review/review-store.ts'
import {
  SuggestionProvider,
  useSuggestionEnvironment,
} from '../../pr-review/suggestion-context.tsx'
import type { CitedLine } from '../../pr-summary/changed-lines.ts'
import { useGuide } from '../../pr-summary/guide-store.ts'
import { PullRequestLink } from '../../pull-request/links.tsx'
import {
  PullRequestInboxSidebar,
  PullRequestTopBar,
  usePullRequestPage,
} from '../../pull-request/pull-request-layout.tsx'
import type { PullRequestLocation } from '../../pull-request/queries.ts'
import { isSessionError } from '../../session/session-error.ts'
import { SessionProblem } from '../../session/sign-in-state.tsx'
import { installAnnotationResizeFix } from '../annotation-resize-fix.ts'
import type { ChangedFile, ChangeSet } from '../change-set.ts'
import {
  COLLAPSED_CONTEXT_THRESHOLD,
  type DiffAnnotation,
  type DiffItem,
  firstChangedLine,
  lineTextOf,
} from '../diff-items.ts'
import { rememberTotals, totalsKey } from '../diff-totals-cache.ts'
import { isGeneratedFile } from '../generated-files.ts'
import { clearGuideBlock, guideHighlight } from '../guide-highlight.ts'
import type { JumpProblem } from '../guide-jump.ts'
import { useShortcuts } from '../keyboard.ts'
import {
  type Comparison,
  type FilesScope,
  useChangeSet,
  useIterations,
  useThreads,
} from '../queries.ts'
import { type DiffSide, normalizeSelection, type SelectedLines } from '../thread-anchors.ts'
import { sumTotals, useDiffItems } from '../use-diff-items.ts'
import { useFileContents } from '../use-file-contents.ts'
import { useGuideReview } from '../use-guide-review.ts'
import { useReviewPoint } from '../use-review-point.ts'
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, updateViewState, useViewState } from '../view-state.ts'
import { createViewedStore, localStorageOrNull } from '../viewed-store.ts'
import { AnnotationView } from './annotations.tsx'
import { FILE_HEADER_HEIGHT, FileCardHeader } from './file-header.tsx'
import { FileTreePanel, type TreeStats } from './file-tree-panel.tsx'
import { GuideFallback, GuidePanel } from './guide-panel.tsx'
import { ReviewPointOptions } from './review-point-options.tsx'
import { ReviewSidebar, type SidebarPanel } from './review-sidebar.tsx'
import { ShortcutHelp } from './shortcut-help.tsx'
import { ViewOptions } from './view-options.tsx'
import { ViewedProgress } from './viewed-progress.tsx'

installAnnotationResizeFix()

export interface FilesViewProps {
  location: PullRequestLocation
  /** `?since=k`: compare with update k instead of the merge base. */
  since: number | null
  onSinceChange(since: number | null): void
  /** What the sidebar opens with (`?panel=commits` from the Conflicts tab, `guide` from the map). */
  initialPanel?: InitialPanel
}

type InitialPanel = SidebarPanel | 'guide'

/** Where the workspace's files come from. */
export type DiffSource =
  | {
      kind: 'pull-request'
      since: number | null
      onSinceChange(since: number | null): void
      initialPanel?: InitialPanel
    }
  | {
      /** One commit against its first parent: read-only. */
      kind: 'commit'
      commitId: string
      changeSet: ChangeSet | undefined
      error: unknown
      retry(): void
      /** Shown above the toolbar (which commit this is, a way back). */
      banner: ReactNode
    }

export function FilesView({
  since,
  onSinceChange,
  location,
  initialPanel = 'files',
}: FilesViewProps) {
  const t = useT()
  const { pullRequest } = usePullRequestPage()
  if (!pullRequest.supportsIterations) {
    return (
      <AppFrame
        sidebarLabel={t.files.inboxSidebar}
        sidebar={<PullRequestInboxSidebar location={location} />}
        topBar={<PullRequestTopBar mode="review" />}
      >
        <PageMessage title={t.files.noIterations.title}>
          <p>{t.files.noIterations.text}</p>
        </PageMessage>
      </AppFrame>
    )
  }
  return (
    <FilesWorkspace
      key={`${pullRequest.repository.id}:${pullRequest.pullRequestId}`}
      location={location}
      pullRequest={pullRequest}
      source={{ kind: 'pull-request', since, onSinceChange, initialPanel }}
    />
  )
}

/** "Conflict" on a file card: opens the file in the Conflicts tab (Plan 013). */
function ConflictPill({ path }: { path: string }) {
  const words = useT().files.conflict
  const { location, shortForm } = usePullRequestPage()
  return (
    <PullRequestLink
      location={location}
      shortForm={shortForm}
      page={{ tab: 'conflicts', file: `/${path}` }}
      className="inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-warning shadow-[0_0_0_1px_var(--azd-border)] hover:bg-hover"
      testId="file-conflict"
      title={words.title(path)}
    >
      <ConflictIcon className="size-3" />
      {words.label}
    </PullRequestLink>
  )
}

/** Whether an error means "sign in again" rather than "this request failed". */
function isSignInProblem(error: unknown): boolean {
  return isSessionError(error) || isAzureDevOpsError(error, 'unauthorized')
}

/** Files ahead of the one on screen whose contents load first. */
const LOOKAHEAD = 6

export interface FilesWorkspaceProps {
  location: PullRequestLocation
  pullRequest: PullRequest
  source: DiffSource
}

/** The diff surface: a pull request comparison (Files tab) or one commit (read-only). */
export function FilesWorkspace({ location, pullRequest, source }: FilesWorkspaceProps) {
  const t = useT()
  const { shortForm } = usePullRequestPage()
  const readOnly = source.kind === 'commit'
  const compareSince = (update: number | null) => {
    if (source.kind === 'pull-request') source.onSinceChange(update)
  }
  const since = source.kind === 'pull-request' ? source.since : null
  const scope = useMemo<FilesScope>(
    () => ({
      organization: location.organization,
      project: location.project,
      repositoryId: pullRequest.repository.id,
      pullRequestId: location.pullRequestId,
    }),
    [location.organization, location.project, location.pullRequestId, pullRequest.repository.id],
  )
  // A commit's diff needs no iterations, comparison or threads.
  const prScope = readOnly ? null : scope
  const conflicts = useConflicts(scope, pullRequest, !readOnly)
  const conflictPaths = useMemo(
    () =>
      new Set(
        (conflicts.data ?? [])
          .filter((conflict) => conflict.resolutionStatus !== 'resolved')
          // The diff's file ids have no leading slash.
          .map((conflict) => conflict.path.replace(/^\//, '')),
      ),
    [conflicts.data],
  )
  const iterations = useIterations(prScope)
  const comparison = useMemo<Comparison | null>(() => {
    const list = iterations.data
    const latest = list?.at(-1)
    if (list === undefined || latest === undefined) return null
    const earlier =
      since !== null && since < latest.id
        ? (list.find((entry) => entry.id === since) ?? null)
        : null
    return { iteration: latest, since: earlier }
  }, [iterations.data, since])
  const changeSet = useChangeSet(prScope, comparison)
  const threads = useThreads(prScope, comparison)
  const changeSetData = source.kind === 'commit' ? source.changeSet : changeSet.data
  const contents = useFileContents(scope, changeSetData ?? null)
  const view = useViewState()
  const syntaxTheme = useSyntaxTheme()
  const syntaxThemeProblem = useSyntaxThemeProblem()
  const colorMode = useColorSchemeMode()

  const viewedStore = useMemo(
    () =>
      createViewedStore(localStorageOrNull(), {
        organization: scope.organization,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
      }),
    [scope],
  )
  const viewedRevision = useSyncExternalStore(viewedStore.subscribe, viewedStore.revision)
  const files = useMemo(() => changeSetData?.files ?? [], [changeSetData])

  const itemsRef = useRef<DiffItem[]>([])
  const reviewComparison = useMemo<ReviewComparison | null>(
    () =>
      comparison === null
        ? null
        : { iteration: comparison.iteration.id, since: comparison.since?.id ?? 0 },
    [comparison],
  )
  const lineText = useCallback((path: string, side: DiffSide, line: number) => {
    const item = itemsRef.current.find((entry) => entry.id === path)
    return item === undefined ? null : lineTextOf(item.fileDiff, side, line)
  }, [])
  const review = useReviewController({
    scope,
    comparison: reviewComparison,
    repositoryName: pullRequest.repository.name,
    files,
    lineText,
  })
  const suggestions = useSuggestionEnvironment({
    scope,
    location,
    pullRequest,
    latest: comparison?.iteration ?? null,
    since: comparison?.since?.id ?? null,
    lineText,
    review,
  })
  const composers = useReviewUi(review.store, (state) => state.composers)
  // A file with an open composer stays expanded (unless the reviewer collapses it).
  const composerPaths = useMemo(
    () => new Set(composers.map((entry) => entry.anchor.path)),
    [composers],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: viewedRevision signals a change in the store.
  const viewed = useMemo(
    () =>
      readOnly
        ? new Set<string>()
        : new Set(files.filter((file) => viewedStore.isViewed(file)).map((file) => file.path)),
    [files, viewedStore, viewedRevision, readOnly],
  )
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  useEffect(() => {
    if (changeSetData !== undefined) setOverrides(new Map())
  }, [changeSetData])
  const isCollapsed = useCallback(
    (file: ChangedFile) =>
      overrides.get(file.path) ??
      (!composerPaths.has(file.path) && (viewed.has(file.path) || isGeneratedFile(file.path))),
    [overrides, viewed, composerPaths],
  )
  // Files whose whitespace changes the reviewer revealed ("Show changes"), until the option
  // or the comparison changes.
  const [whitespaceShownFor, setWhitespaceShownFor] = useState<ReadonlySet<string>>(() => new Set())
  // biome-ignore lint/correctness/useExhaustiveDependencies: both are reasons to forget, not inputs.
  useEffect(
    () => setWhitespaceShownFor((paths) => (paths.size === 0 ? paths : new Set())),
    [changeSetData, view.whitespace],
  )
  const showWhitespaceIn = (path: string) =>
    setWhitespaceShownFor((paths) => new Set(paths).add(path))
  const toggleWhitespace = () =>
    updateViewState({ whitespace: view.whitespace === 'hide' ? 'show' : 'hide' })

  const [currentPath, setCurrentPath] = useState<string | null>(null)
  const current = currentPath ?? files[0]?.path ?? null
  const priority = useMemo(() => {
    const index = Math.max(
      0,
      files.findIndex((file) => file.path === current),
    )
    return files.slice(index, index + LOOKAHEAD).map((file) => file.path)
  }, [files, current])
  const { prioritize } = contents
  useEffect(() => prioritize(priority), [prioritize, priority])

  const { items, summaries, ready } = useDiffItems({
    changeSet: changeSetData ?? null,
    sides: contents.sides,
    threads: threads.data,
    filter: view.commentFilter,
    collapsed: isCollapsed,
    priority,
    composers,
    hideWhitespace: view.whitespace === 'hide',
    showWhitespaceFor: whitespaceShownFor,
  })

  const handle = useRef<CodeViewHandle<DiffAnnotation, undefined>>(null)
  itemsRef.current = items
  const filterRef = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const initialPanel = source.kind === 'pull-request' ? source.initialPanel : undefined
  const [panel, setPanel] = useState<SidebarPanel>(initialPanel === 'commits' ? 'commits' : 'files')

  // Keep the citation separate from the selection used for comments. Update mounted
  // files directly so a jump doesn't force CodeView to render every visible diff.
  const highlighted = useRef<ReturnType<typeof guideHighlight> | null>(null)
  const highlight = useCallback((cited: CitedLine | null) => {
    const previous = highlighted.current
    if ((previous?.cited ?? null) === cited) return
    const next = cited === null ? null : guideHighlight(cited)
    highlighted.current = next
    for (const { id, element, item } of handle.current?.getInstance()?.getRenderedItems() ?? []) {
      if (id === next?.cited.path && item.type === 'diff') next.paint(element, item.fileDiff)
      else if (id === previous?.cited.path) clearGuideBlock(element)
    }
  }, [])

  // A file the reviewer jumped to stays current while it is on screen, even when it cannot
  // reach the top (the last files of the diff).
  const pinned = useRef<string | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const scrollToFile = useCallback(
    (path: string) => {
      highlight(null)
      pinned.current = path
      setCurrentPath(path)
      prioritize([path])
      handle.current?.scrollTo({ type: 'item', id: path, align: 'start' })
    },
    [prioritize, highlight],
  )

  // Which file is at the top of the diff: binary search over the item offsets.
  const scrollFrame = useRef<number | null>(null)
  const onScroll = useCallback(
    (scrollTop: number, viewer: { getTopForItem(id: string): number | undefined }) => {
      if (scrollFrame.current !== null) return
      scrollFrame.current = requestAnimationFrame(() => {
        scrollFrame.current = null
        const list = itemsRef.current
        if (pinned.current !== null) {
          const top = viewer.getTopForItem(pinned.current)
          const height = scroller.current?.clientHeight ?? 0
          if (top !== undefined && top >= scrollTop - 4 && top < scrollTop + height) return
          pinned.current = null
        }
        let low = 0
        let high = list.length - 1
        let found = 0
        while (low <= high) {
          const middle = (low + high) >> 1
          const top = viewer.getTopForItem(list[middle]?.id ?? '')
          if (top !== undefined && top <= scrollTop + 4) {
            found = middle
            low = middle + 1
          } else {
            high = middle - 1
          }
        }
        const path = list[found]?.id
        if (path !== undefined) setCurrentPath((previous) => (previous === path ? previous : path))
      })
    },
    [],
  )
  useEffect(
    () => () => {
      if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current)
    },
    [],
  )

  const setCollapsed = useCallback((path: string, value: boolean) => {
    setOverrides((previous) => new Map(previous).set(path, value))
  }, [])

  // Picking a file in the tree means "show me this file": a collapsed card (viewed,
  // generated or collapsed by hand) opens, so it is not a lone header among others.
  // Expanding grows the card downwards, so its top (the scroll target) stays put.
  const openFromTree = useCallback(
    (path: string) => {
      const file = files.find((entry) => entry.path === path)
      if (file !== undefined && isCollapsed(file)) setCollapsed(path, false)
      scrollToFile(path)
    },
    [files, isCollapsed, setCollapsed, scrollToFile],
  )

  /**
   * Viewed collapses the file to its header in place (unviewed expands it). The scroll stays
   * anchored to the card: if its header was stuck at the top (the reviewer was inside the
   * file), the collapsed card is brought to the top, so the next file's header sits right
   * under it, where the body was. Nothing else scrolls; the next file becomes current.
   */
  const setViewed = useCallback(
    (file: ChangedFile, value: boolean) => {
      const top = handle.current?.getInstance()?.getTopForItem(file.path)
      const scrollTop = scroller.current?.scrollTop ?? 0
      viewedStore.setViewed(file, value)
      setOverrides((previous) => {
        const next = new Map(previous)
        next.delete(file.path)
        return next
      })
      if (!value) return
      if (top !== undefined && top < scrollTop) {
        requestAnimationFrame(() =>
          handle.current?.scrollTo({ type: 'item', id: file.path, align: 'start' }),
        )
      }
      const index = files.findIndex((entry) => entry.path === file.path)
      const next = files[index + 1]
      if (next !== undefined) {
        pinned.current = next.path
        setCurrentPath(next.path)
      }
    },
    [viewedStore, files],
  )

  // The review guide covers the whole latest update: no other comparison shows it.
  const guideLookup = useGuide({ scope, pullRequest, latest: comparison?.iteration })
  const comparesAll = comparison !== null && comparison.since === null
  const guide = comparesAll ? guideLookup.record : null
  useEffect(() => {
    if (guide === null) highlight(null)
  }, [guide, highlight])
  const [guideShown, setGuideShown] = useState(initialPanel === 'guide')
  const guidePanel = useRef<HTMLElement>(null)
  const guideReview = useGuideReview({
    record: guide,
    viewed,
    items,
    summaries,
    threadsLoading: threads.isLoading,
    openFile: openFromTree,
    scrollTo: useCallback(
      (path: string, cited: CitedLine | null) => {
        highlight(cited)
        pinned.current = path
        setCurrentPath(path)
        handle.current?.scrollTo(
          cited === null
            ? { type: 'item', id: path, align: 'start' }
            : {
                type: 'line',
                id: path,
                lineNumber: cited.line,
                side: cited.side,
                align: 'center',
              },
        )
      },
      [highlight],
    ),
    showWhitespace: showWhitespaceIn,
  })
  // Asking for the guide shows it, even with the sidebar hidden.
  useEffect(() => {
    if (initialPanel === 'guide') updateViewState({ panelCollapsed: false })
  }, [initialPanel])
  const guideOnScreen = guide !== null && guideShown && panel === 'files' && !view.panelCollapsed
  useEffect(() => {
    // The link that was followed here is gone; the guide takes the focus, once.
    if (guideOnScreen && document.activeElement === document.body) {
      guidePanel.current?.focus({ preventScroll: true })
    }
  }, [guideOnScreen])

  const reviewPoint = useReviewPoint(scope, iterations.data)
  /** The update whose files are on screen: only that one can be saved. */
  const shownUpdate = changeSetData === undefined ? null : (comparison?.iteration ?? null)
  const sinceReviewPoint =
    reviewPoint.state.kind === 'behind' && comparison?.since?.id === reviewPoint.state.update
      ? reviewPoint.state
      : null

  const threadCursor = useRef<number | null>(null)
  const goToThread = useCallback(
    (direction: 1 | -1) => {
      const targets: { id: string; lineNumber: number; side: 'additions' | 'deletions' }[] = []
      for (const item of itemsRef.current) {
        const annotations = [...(item.annotations ?? [])].sort(
          (a, b) => a.lineNumber - b.lineNumber,
        )
        for (const annotation of annotations) {
          const data = annotation.metadata
          const hasThreads =
            data.kind === 'threads' ||
            (data.kind === 'file' && (data.threads.length > 0 || data.offDiff.length > 0))
          if (hasThreads)
            targets.push({ id: item.id, lineNumber: annotation.lineNumber, side: annotation.side })
        }
      }
      if (targets.length === 0) return
      let cursor = threadCursor.current
      if (cursor === null || targets[cursor]?.id !== current) {
        const order = itemsRef.current.findIndex((item) => item.id === current)
        const firstHere = targets.findIndex(
          (target) => itemsRef.current.findIndex((item) => item.id === target.id) >= order,
        )
        cursor =
          direction === 1
            ? (firstHere === -1 ? targets.length : firstHere) - 1
            : firstHere === -1
              ? targets.length
              : firstHere
      }
      const nextIndex = Math.min(targets.length - 1, Math.max(0, cursor + direction))
      threadCursor.current = nextIndex
      const target = targets[nextIndex]
      if (target === undefined) return
      highlight(null)
      pinned.current = target.id
      setCurrentPath(target.id)
      const item = itemsRef.current.find((entry) => entry.id === target.id)
      if (item?.collapsed === true) setCollapsed(target.id, false)
      requestAnimationFrame(() => {
        if (target.lineNumber === 0) {
          handle.current?.scrollTo({ type: 'item', id: target.id, align: 'start' })
        } else {
          handle.current?.scrollTo({
            type: 'line',
            id: target.id,
            lineNumber: target.lineNumber,
            side: target.side,
            align: 'center',
          })
        }
      })
    },
    [current, setCollapsed, highlight],
  )

  const goToFile = useCallback(
    (direction: 1 | -1) => {
      const index = files.findIndex((file) => file.path === current)
      const next = files[Math.min(files.length - 1, Math.max(0, index + direction))]
      if (next !== undefined) scrollToFile(next.path)
    },
    [files, current, scrollToFile],
  )

  // Composers: focus goes back where it was (or to the diff) when one is cancelled.
  const opener = useRef<Element | null>(null)
  const returnFocus = useCallback(() => {
    const element = opener.current
    opener.current = null
    if (element instanceof HTMLElement && element.isConnected && element !== document.body) {
      element.focus()
    }
    // The gutter `+` is hidden once the pointer leaves its line: fall back to the diff.
    const diff = scroller.current
    if (diff !== null && (element === null || document.activeElement !== element)) {
      if (!diff.hasAttribute('tabindex')) diff.tabIndex = -1
      diff.focus({ preventScroll: true })
    }
  }, [])
  const openComposer = useCallback(
    (path: string, lines: SelectedLines | null) => {
      const file = files.find((entry) => entry.path === path)
      if (file === undefined) return
      let anchor: ComposerAnchor = { kind: 'file', path }
      if (lines !== null) {
        // Added files only have a new version, deleted files only an old one.
        const side: DiffSide =
          file.change === 'added'
            ? 'additions'
            : file.change === 'deleted'
              ? 'deletions'
              : lines.side
        anchor = { kind: 'line', path, side, startLine: lines.startLine, endLine: lines.endLine }
      }
      const active = document.activeElement
      opener.current = active instanceof HTMLTextAreaElement ? null : active
      if (isCollapsed(file)) setCollapsed(path, false)
      pinned.current = path
      setCurrentPath(path)
      review.openComposer(anchor)
      requestAnimationFrame(() => {
        if (anchor.kind === 'line') {
          handle.current?.scrollTo({
            type: 'line',
            id: path,
            lineNumber: anchor.endLine,
            side: anchor.side,
            align: 'nearest',
          })
        } else {
          handle.current?.scrollTo({ type: 'item', id: path, align: 'start' })
        }
      })
    },
    [files, isCollapsed, setCollapsed, review],
  )
  // The diff options stay stable; selection handlers reach the latest opener through this.
  const openComposerRef = useRef(openComposer)
  openComposerRef.current = openComposer

  const commentOnSelection = useCallback(() => {
    const selection = handle.current?.getSelectedLines() ?? null
    if (selection !== null) {
      openComposer(selection.id, normalizeSelection(selection.range))
      return
    }
    const item = itemsRef.current.find((entry) => entry.id === current)
    if (item === undefined) return
    const first = firstChangedLine(item.fileDiff)
    openComposer(
      item.id,
      first === null
        ? null
        : { side: first.side, startLine: first.lineNumber, endLine: first.lineNumber },
    )
  }, [openComposer, current])

  const currentFile = files.find((file) => file.path === current)
  useShortcuts({
    c: () => {
      if (!readOnly) commentOnSelection()
    },
    j: () => goToFile(1),
    k: () => goToFile(-1),
    n: () => goToThread(1),
    p: () => goToThread(-1),
    v: () => {
      if (!readOnly && currentFile !== undefined)
        setViewed(currentFile, !viewed.has(currentFile.path))
    },
    x: () => {
      if (currentFile !== undefined) setCollapsed(currentFile.path, !isCollapsed(currentFile))
    },
    s: () => updateViewState({ diffStyle: view.diffStyle === 'split' ? 'unified' : 'split' }),
    w: () => updateViewState({ overflow: view.overflow === 'wrap' ? 'scroll' : 'wrap' }),
    i: toggleWhitespace,
    t: () => {
      if (view.panelCollapsed) updateViewState({ panelCollapsed: false })
      setPanel('files')
      setGuideShown(false)
      requestAnimationFrame(() => filterRef.current?.focus())
    },
    '?': () => setHelpOpen(true),
  })

  // Cmd/Ctrl+F opens the diff's own search wherever focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        if (handle.current === null) return
        event.preventDefault()
        handle.current.openSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const options = useMemo<CodeViewReactOptions<DiffAnnotation, undefined>>(
    () => ({
      diffStyle: view.diffStyle,
      overflow: view.overflow,
      theme: syntaxTheme,
      themeType: 'system',
      stickyHeaders: true,
      itemMetrics: { diffHeaderHeight: FILE_HEADER_HEIGHT },
      layout: { paddingTop: 16, paddingBottom: 64, gap: 12 },
      unsafeCSS: CODE_VIEW_CSS,
      // Virtualized rows can mount or be replaced after the jump.
      onPostRender(node, _instance, phase, { item }) {
        const active = highlighted.current
        if (active?.cited.path !== item.id || item.type !== 'diff') return
        if (phase === 'unmount') clearGuideBlock(node)
        else active.paint(node, item.fileDiff)
      },
      hunkSeparators: 'line-info',
      collapsedContextThreshold: COLLAPSED_CONTEXT_THRESHOLD,
      lineDiffType: 'word-alt',
      searchOptions: { disableShortcuts: true },
      // Commenting: the gutter `+` on the hovered line, or a drag / shift-click across line
      // numbers, which opens the comment box for the range as soon as it is finished (as on
      // GitHub). A single-line click only selects; the `+` or `c` comments on it. Off read-only.
      enableGutterUtility: !readOnly,
      enableLineSelection: !readOnly,
      lineHoverHighlight: 'number',
      ...(readOnly
        ? {}
        : {
            onLineSelectionEnd: (
              range: SelectedLineRange | null,
              context: { item: { id: string } },
            ) => {
              if (range === null) return
              const lines = normalizeSelection(range)
              if (lines.startLine === lines.endLine) return
              openComposerRef.current(context.item.id, lines)
            },
          }),
    }),
    [view.diffStyle, view.overflow, readOnly, syntaxTheme],
  )

  const totals = useMemo(
    () => ({ ...sumTotals(summaries.values()), ready, files: files.length }),
    [summaries, ready, files.length],
  )
  // The whole pull request counted: the Overview can show its `+a −d` from now on. Never
  // with whitespace hidden: the Overview counts every change.
  const latestIteration = comparison?.iteration.id
  const comparesEverything = comparison !== null && comparison.since === null
  useEffect(() => {
    if (readOnly || !comparesEverything || latestIteration === undefined) return
    if (totals.files === 0 || totals.ready < totals.files || totals.whitespaceHidden) return
    rememberTotals(totalsKey({ ...scope, iteration: latestIteration }), {
      additions: totals.additions,
      deletions: totals.deletions,
    })
  }, [readOnly, comparesEverything, latestIteration, scope, totals])
  const treeStats = useMemo<TreeStats>(() => {
    const map = new Map<string, { additions: number; deletions: number } | null>()
    for (const [path, summary] of summaries) map.set(path, summary.stats)
    return map
  }, [summaries])
  const webUrlFor = useCallback(
    (path: string) =>
      source.kind === 'commit'
        ? `https://dev.azure.com/${[location.organization, location.project, '_git', location.repository, 'commit', source.commitId].map(encodeURIComponent).join('/')}?path=${encodeURIComponent(`/${path}`)}`
        : stayInAzureDevOps(
            `${pullRequestWebUrl(location)}?_a=files&path=${encodeURIComponent(`/${path}`)}`,
          ),
    [location, source],
  )

  const threadsProblem =
    threads.error !== null && isSignInProblem(threads.error) ? threads.error : null
  const sessionProblem = contents.sessionError ?? threadsProblem
  const retryAfterSignIn = () => {
    contents.retryFailed()
    void threads.refetch()
  }

  const renderGutterUtility = (
    getHoveredLine: () => { lineNumber: number; side?: string } | undefined,
    item: { id: string },
  ) => (
    <GutterComment
      onActivate={() => {
        // With a selection the engine shows the `+` at its last line: comment on it all.
        const selection = handle.current?.getSelectedLines() ?? null
        if (selection !== null && selection.id === item.id) {
          openComposer(item.id, normalizeSelection(selection.range))
          return
        }
        const line = getHoveredLine()
        if (line === undefined || !('side' in line)) return
        openComposer(item.id, {
          side: line.side === 'deletions' ? 'deletions' : 'additions',
          startLine: line.lineNumber,
          endLine: line.lineNumber,
        })
      }}
    />
  )

  const loadError = source.kind === 'commit' ? source.error : (iterations.error ?? changeSet.error)
  let body: ReactNode
  if (loadError !== null && loadError !== undefined) {
    body = (
      <div className="p-6">
        <SessionProblem
          variant="inline"
          error={loadError}
          organization={location.organization}
          onRetry={() => {
            if (source.kind === 'commit') {
              source.retry()
              return
            }
            void iterations.refetch()
            void changeSet.refetch()
          }}
        />
      </div>
    )
  } else if (!readOnly && iterations.data !== undefined && iterations.data.length === 0) {
    body = <EmptyState title={t.files.empty.noUpdatesTitle} text={t.files.empty.noUpdatesText} />
  } else if (changeSetData === undefined) {
    body = <DiffSkeleton />
  } else if (files.length === 0) {
    body = (
      <EmptyState
        title={readOnly ? t.files.empty.commitTitle : t.files.empty.comparisonTitle}
        text={
          readOnly
            ? t.files.empty.commitText
            : comparison?.since === null
              ? t.files.empty.branchText
              : t.files.empty.updatesText
        }
      />
    )
  } else {
    body = (
      <CodeView<DiffAnnotation, undefined>
        ref={handle}
        containerRef={scroller}
        items={items}
        options={options}
        onScroll={onScroll}
        className="azd-code-view azd-scrollbar min-h-0 flex-1 overflow-auto px-5 focus:outline-none"
        style={{ height: '100%', ...codeBackgroundStyle(syntaxTheme, colorMode) }}
        renderCustomHeader={(item) => {
          const summary = summaries.get(item.id)
          if (summary === undefined) return null
          return (
            <FileCardHeader
              summary={summary}
              generated={isGeneratedFile(item.id)}
              collapsed={item.collapsed === true}
              onToggleCollapsed={() => setCollapsed(item.id, item.collapsed !== true)}
              webUrl={webUrlFor(item.id)}
              conflict={conflictPaths.has(item.id) ? <ConflictPill path={item.id} /> : undefined}
              {...(readOnly
                ? {}
                : {
                    viewed: viewed.has(item.id),
                    onViewedChange: (value: boolean) => setViewed(summary.file, value),
                    onCommentOnFile: () => openComposer(item.id, null),
                  })}
            />
          )
        }}
        renderAnnotation={(annotation, _file, item) => (
          <AnnotationView
            annotation={annotation.metadata}
            actions={{
              retry: () => contents.retry(item.id),
              loadLarge: () => contents.loadLarge(item.id),
              load: () => prioritize([item.id]),
              showWhitespace: () => showWhitespaceIn(item.id),
            }}
            returnFocus={returnFocus}
          />
        )}
        {...(readOnly ? {} : { renderGutterUtility })}
      />
    )
  }

  const sidebar = view.panelCollapsed ? undefined : (
    <ReviewSidebar
      filesCount={changeSetData === undefined ? null : files.length}
      filter={filter}
      onFilterChange={setFilter}
      filterRef={filterRef}
      panel={panel}
      onPanelChange={setPanel}
      guide={
        guide === null ? null : (
          <GuidePanel
            ref={guidePanel}
            record={guide}
            viewed={viewed}
            currentPath={current}
            onOpenFile={guideReview.goToFile}
            onOpenFinding={guideReview.goToLine}
          />
        )
      }
      guideShown={guideShown}
      onGuideShownChange={setGuideShown}
      notice={guideShown && guide === null ? guideFallback() : null}
      currentCommit={source.kind === 'commit' ? source.commitId : null}
      totals={changeSetData === undefined || files.length === 0 ? null : totals}
      tree={
        changeSetData === undefined ? (
          <TreeSkeleton />
        ) : (
          <FileTreePanel
            files={files}
            viewed={viewed}
            stats={treeStats}
            currentPath={current}
            filter={filter}
            onSelect={openFromTree}
          />
        )
      }
    />
  )
  /** A guide was asked for and this comparison has none: the tree, and why. */
  function guideFallback(): ReactNode {
    const words = t.guide.panel
    if (comparison !== null && comparison.since !== null) {
      return (
        <GuideFallback>
          {words.sinceComparison}{' '}
          <button
            type="button"
            className="font-medium text-fg hover:underline"
            onClick={() => compareSince(null)}
          >
            {words.showAll}
          </button>
        </GuideFallback>
      )
    }
    if (guideLookup.loading) return null
    return (
      <GuideFallback>
        {words.missing(
          <PullRequestLink
            location={location}
            shortForm={shortForm}
            page={{ tab: 'overview' }}
            className="font-medium text-fg hover:underline"
          >
            {words.analyzeAgain}
          </PullRequestLink>,
        )}
      </GuideFallback>
    )
  }

  const partial = totals.ready < totals.files
  const workspace = (
    <AppFrame
      sidebarLabel={t.files.reviewSidebar}
      sidebarId="azd-file-panel"
      sidebarWidth={view.panelWidth}
      sidebar={sidebar}
      afterSidebar={view.panelCollapsed ? null : <PanelResizer width={view.panelWidth} />}
      topBar={
        <PullRequestTopBar
          mode="review"
          lead={
            <IconButton
              label={
                view.panelCollapsed ? t.files.toolbar.showSidebar : t.files.toolbar.hideSidebar
              }
              aria-expanded={!view.panelCollapsed}
              aria-controls="azd-file-panel"
              onClick={() => updateViewState({ panelCollapsed: !view.panelCollapsed })}
              className="-ml-1.5"
            >
              <SidebarIcon />
            </IconButton>
          }
          title={
            changeSetData !== undefined && files.length > 0 ? (
              <span
                className="shrink-0"
                title={partial ? t.files.filesCounted(totals.ready, totals.files) : undefined}
              >
                <LineCounts additions={totals.additions} deletions={totals.deletions} />
                {partial && <span className="sr-only">{t.files.toolbar.partial}</span>}
              </span>
            ) : null
          }
          tools={
            <>
              {!readOnly && changeSetData !== undefined && (
                <ViewedProgress viewed={viewed.size} total={files.length} />
              )}
              {view.whitespace === 'hide' && files.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateViewState({ whitespace: 'show' })}
                  title={t.files.toolbar.whitespaceHiddenTitle}
                  className="inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-xs text-warning shadow-[0_0_0_1px_var(--azd-border)] hover:bg-hover"
                  data-testid="whitespace-hidden"
                >
                  {t.files.toolbar.whitespaceHidden}
                </button>
              )}
              <IconButton
                label={t.files.toolbar.search}
                title={t.files.toolbar.searchTitle}
                framed={true}
                onClick={() => handle.current?.openSearch()}
                disabled={changeSetData === undefined || files.length === 0}
              >
                <SearchIcon />
              </IconButton>
              <ViewOptions
                readOnly={readOnly}
                diffStyle={view.diffStyle}
                onDiffStyleChange={(diffStyle) => updateViewState({ diffStyle })}
                overflow={view.overflow}
                onOverflowChange={(overflow) => updateViewState({ overflow })}
                whitespace={view.whitespace}
                onWhitespaceChange={(whitespace) => updateViewState({ whitespace })}
                iterations={iterations.data ?? []}
                since={comparison?.since?.id ?? null}
                onSinceChange={compareSince}
                reviewPoint={
                  readOnly ? null : (
                    <ReviewPointOptions
                      point={reviewPoint}
                      shown={shownUpdate?.sourceCommit == null ? null : shownUpdate.id}
                      files={{ total: files.length, viewed: viewed.size }}
                      onCompare={compareSince}
                      onSave={() => shownUpdate !== null && reviewPoint.save?.(shownUpdate)}
                    />
                  )
                }
                commentFilter={view.commentFilter}
                onCommentFilterChange={(commentFilter) => updateViewState({ commentFilter })}
                themes={themesFor(colorMode)}
                theme={syntaxTheme[colorMode]}
                themeMode={colorMode}
                onThemeChange={(id) => setSyntaxTheme(colorMode, id)}
                themeProblem={syntaxThemeProblem}
                onShowHelp={() => setHelpOpen(true)}
              />
            </>
          }
        />
      }
    >
      <section
        aria-label={t.files.diffRegion}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {source.kind === 'commit' && source.banner}
        {sessionProblem !== null && (
          <div
            className="absolute inset-x-0 top-0 z-30 p-3 shadow-[var(--azd-shadow)]"
            data-testid="session-overlay"
          >
            <SessionProblem
              variant="inline"
              error={sessionProblem}
              organization={location.organization}
              onRetry={retryAfterSignIn}
            />
          </div>
        )}
        {sinceReviewPoint !== null && (
          <NoticeBar testId="since-review">
            <p className="min-w-0 flex-1">
              {t.reviewPoint.comparing(sinceReviewPoint.update, sinceReviewPoint.latest)}
              {sinceReviewPoint.baseChanged && (
                <span className="text-warning">
                  {' '}
                  {t.reviewPoint.baseChanged(sinceReviewPoint.update)}
                </span>
              )}
            </p>
            <button type="button" className={SMALL_BUTTON} onClick={() => compareSince(null)}>
              {t.reviewPoint.allChanges}
            </button>
          </NoticeBar>
        )}
        {guideReview.notice !== null && (
          <JumpNoticeBar
            problem={guideReview.notice.problem}
            onReveal={guideReview.reveal}
            onDismiss={guideReview.dismissNotice}
          />
        )}
        <div className="flex min-h-0 flex-1 flex-col">{body}</div>
      </section>
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </AppFrame>
  )
  // Read-only: no review context, so threads (none here) and controls cannot write.
  return readOnly ? (
    workspace
  ) : (
    <ReviewProvider controller={review}>
      <SuggestionProvider value={suggestions}>{workspace}</SuggestionProvider>
    </ReviewProvider>
  )
}

/** A line of text with actions above the diff. */
function NoticeBar({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-surface px-5 py-2 text-[13px] text-fg"
      data-testid={testId}
    >
      {children}
    </div>
  )
}

/** A cited line is not on screen: why, and the way to it when there is one. */
function JumpNoticeBar({
  problem,
  onReveal,
  onDismiss,
}: {
  problem: JumpProblem
  onReveal(): void
  onDismiss(): void
}) {
  const words = useT().guide.jump
  return (
    <NoticeBar testId="jump-notice">
      <p className="min-w-0 flex-1">{words[problem]}</p>
      {problem === 'hidden' && (
        <button type="button" className={SMALL_BUTTON} onClick={onReveal}>
          {words.reveal}
        </button>
      )}
      <IconButton label={words.dismiss} size="sm" onClick={onDismiss}>
        <CloseIcon />
      </IconButton>
    </NoticeBar>
  )
}

/** The gutter `+`, shown by the diff engine on the hovered line or a selection's last line. */
function GutterComment({ onActivate }: { onActivate(): void }) {
  const words = useT().files.gutter
  return (
    <button
      type="button"
      aria-label={words.label}
      title={words.title}
      data-testid="gutter-comment"
      onClick={onActivate}
      className="azd-gutter-comment relative z-10 flex size-[18px] items-center justify-center rounded bg-accent text-accent-fg shadow-sm"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-3"
        fill="none"
        stroke="currentColor"
      >
        <path d="M8 3.5v9M3.5 8h9" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </button>
  )
}

/** Drag (or arrow keys) to resize the file tree; the width persists. */
function PanelResizer({ width }: { width: number }) {
  const t = useT()
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const onMove = (move: PointerEvent) =>
      updateViewState({ panelWidth: startWidth + move.clientX - startX })
    const onUp = () => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16
    if (event.key === 'ArrowLeft') updateViewState({ panelWidth: width - step })
    else if (event.key === 'ArrowRight') updateViewState({ panelWidth: width + step })
    else return
    event.preventDefault()
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable splitter has no semantic element.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.files.resizeTree}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="-ml-px w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-accent focus-visible:bg-accent"
    />
  )
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md px-6 py-20 text-center">
      <h2 className="mb-1.5 text-[15px] font-semibold text-fg-strong">{title}</h2>
      <p className="text-[13px] text-muted">{text}</p>
    </div>
  )
}

function TreeSkeleton() {
  const t = useT()
  return (
    <div className="space-y-2 p-3" role="status" aria-busy="true" aria-label={t.files.loadingFiles}>
      {[72, 56, 64, 48, 80, 60].map((width, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows.
          key={index}
          className="azd-pulse h-3 rounded-full bg-raised"
          style={{ width: `${width}%`, marginLeft: index % 3 === 0 ? 0 : 12 }}
        />
      ))}
    </div>
  )
}

function DiffSkeleton() {
  const t = useT()
  return (
    <div className="space-y-3 px-5 py-4" aria-busy="true" data-testid="files-loading">
      <p className="sr-only">{t.files.loadingChangedFiles}</p>
      {[0, 1, 2].map((index) => (
        <div key={index} className="overflow-hidden rounded-[10px] border border-border">
          <div className="azd-pulse h-11 bg-header" />
          <div className="space-y-1.5 p-3">
            <div className="azd-pulse h-2.5 w-3/4 rounded-full bg-raised" />
            <div className="azd-pulse h-2.5 w-1/2 rounded-full bg-raised" />
            <div className="azd-pulse h-2.5 w-2/3 rounded-full bg-raised" />
          </div>
        </div>
      ))}
    </div>
  )
}
