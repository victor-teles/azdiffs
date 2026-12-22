// The review sidebar (Million Review's review mode): back to the Overview, Files | Commits,
// the filter box and the file tree (or the review guide, or the commits), and
// DiffsHub-style diff stats.
import { type ReactNode, type RefObject, useId, useState } from 'react'
import { SidebarLayout } from '../../../app/shell.tsx'
import { Segmented, type SegmentedChoice } from '../../../components/ui/controls.tsx'
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CommitIcon,
  ConflictIcon,
  FilesIcon,
  SearchIcon,
} from '../../../components/ui/icons.tsx'
import { formatNumber } from '../../../i18n/format.ts'
import { useT } from '../../../i18n/index.ts'
import { CommitList } from '../../pr-commits/components/commits-view.tsx'
import { PullRequestLink, usePullRequestNavigate } from '../../pull-request/links.tsx'
import { usePullRequestPage } from '../../pull-request/pull-request-layout.tsx'

export interface DiffTotals {
  additions: number
  deletions: number
  /** Files whose diff is computed (or settled without one). */
  ready: number
  files: number
}

export type SidebarPanel = 'files' | 'commits'
/** The review sidebar's switcher; Conflicts is its own page (the other two are panels). */
export type ReviewTab = SidebarPanel | 'conflicts'

// Remembered while the page lives (a commit's diff opens with the Files panel).
let rememberedDiffStatsOpen = true

export function ReviewSidebar({
  filesCount,
  filter,
  onFilterChange,
  filterRef,
  tree,
  guide,
  guideShown,
  onGuideShownChange,
  notice,
  totals,
  currentCommit,
  panel,
  onPanelChange,
}: {
  filesCount: number | null
  filter: string
  onFilterChange(value: string): void
  filterRef: RefObject<HTMLInputElement | null>
  /** The file tree (or its loading state). */
  tree: ReactNode
  /** The review guide of the comparison on screen; null when there is none (no switch then). */
  guide: ReactNode | null
  guideShown: boolean
  onGuideShownChange(shown: boolean): void
  /** Above the tree: why a guide that was asked for is not shown. */
  notice: ReactNode | null
  totals: DiffTotals | null
  /** The commit whose diff is shown, if any. */
  currentCommit: string | null
  panel: SidebarPanel
  onPanelChange(panel: SidebarPanel): void
}) {
  const t = useT()
  const { location, shortForm, scope } = usePullRequestPage()
  const filterId = useId()
  const showGuide = panel === 'files' && guide !== null && guideShown
  return (
    <SidebarLayout
      top={
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'overview' }}
          className="flex h-8 items-center gap-1.5 rounded-[7px] px-2 text-[13px] text-muted hover:bg-hover hover:text-fg"
          testId="back-to-overview"
        >
          <ArrowLeftIcon className="size-3.5" />
          {t.files.sidebar.back}
        </PullRequestLink>
      }
    >
      <div className="shrink-0 space-y-2 px-3 pb-2">
        <ReviewTabs value={panel} onChange={onPanelChange} filesCount={filesCount} />
        {panel === 'files' && guide !== null && (
          <Segmented<'guide' | 'tree'>
            label={t.guide.panel.label}
            value={guideShown ? 'guide' : 'tree'}
            onChange={(value) => onGuideShownChange(value === 'guide')}
            stretch={true}
            choices={[
              { value: 'guide', label: t.guide.panel.guide, testId: 'show-guide' },
              { value: 'tree', label: t.guide.panel.tree, testId: 'show-tree' },
            ]}
          />
        )}
        {panel === 'files' && !showGuide && (
          <div className="relative">
            <label className="sr-only" htmlFor={filterId}>
              {t.files.sidebar.filterLabel}
            </label>
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
            <input
              id={filterId}
              ref={filterRef}
              type="search"
              value={filter}
              onChange={(event) => onFilterChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  onFilterChange('')
                  event.currentTarget.blur()
                }
              }}
              placeholder={t.files.sidebar.filterPlaceholder}
              autoComplete="off"
              spellCheck={false}
              aria-keyshortcuts="t"
              className="h-8 w-full rounded-[7px] border border-border bg-surface pr-7 pl-8 text-[13px] text-fg placeholder:text-muted hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border px-1 font-mono text-[10px] leading-4 text-muted"
            >
              t
            </span>
          </div>
        )}
      </div>
      {panel === 'files' ? (
        <div className="flex min-h-0 flex-1 flex-col px-1">
          {showGuide ? (
            guide
          ) : (
            <>
              {notice}
              {tree}
            </>
          )}
        </div>
      ) : (
        <div className="azd-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
          <CommitList
            location={location}
            shortForm={shortForm}
            scope={scope}
            variant="sidebar"
            currentCommit={currentCommit}
          />
        </div>
      )}
      {totals !== null && <DiffStats totals={totals} />}
    </SidebarLayout>
  )
}

/**
 * `Files | Commits | Conflicts`: the first two switch the review sidebar's panel, Conflicts
 * (shown while the pull request has conflicts) opens its page.
 */
export function ReviewTabs({
  value,
  onChange,
  filesCount,
}: {
  value: ReviewTab
  onChange(panel: SidebarPanel): void
  filesCount: number | null
}) {
  const words = useT().files.sidebar
  const { location, shortForm, counts } = usePullRequestPage()
  const go = usePullRequestNavigate(location, shortForm)
  const conflicts = counts.conflicts
  // Three tabs do not fit with their words in every language: then only the open tab shows
  // its word; the others show icon and count, named by their tooltip and accessible name.
  const compact = conflicts !== null
  const word = (tab: ReviewTab, text: string) => (
    <span className={compact && value !== tab ? 'sr-only' : ''}>{text}</span>
  )
  const choices: SegmentedChoice<ReviewTab>[] = [
    {
      value: 'files',
      name: words.filesName(filesCount),
      title: words.filesName(filesCount),
      testId: 'sidebar-files',
      label: (
        <span className="flex items-center gap-1.5">
          <FilesIcon className="size-3.5" />
          {word('files', words.files)}
          {filesCount !== null && (
            <span className="font-normal tabular-nums text-muted">{filesCount}</span>
          )}
        </span>
      ),
    },
    {
      value: 'commits',
      name: words.commitsName(counts.commits),
      title: words.commitsName(counts.commits),
      testId: 'sidebar-commits',
      label: (
        <span className="flex items-center gap-1.5">
          <CommitIcon className="size-3.5" />
          {word('commits', words.commits)}
          {counts.commits !== null && (
            <span className="font-normal tabular-nums text-muted">{counts.commits}</span>
          )}
        </span>
      ),
    },
  ]
  if (conflicts !== null) {
    const name =
      conflicts.unresolved === 0
        ? words.conflictsResolved
        : words.conflictsName(conflicts.unresolved)
    choices.push({
      value: 'conflicts',
      name,
      title: name,
      testId: 'sidebar-conflicts',
      label: (
        <span className="flex items-center gap-1.5">
          <ConflictIcon className="size-3.5" />
          {word('conflicts', words.conflicts)}
          {conflicts.unresolved === 0 ? (
            <CheckIcon className="size-3 text-added" />
          ) : (
            <span className="font-normal tabular-nums text-muted">{conflicts.unresolved}</span>
          )}
        </span>
      ),
    })
  }
  return (
    <Segmented<ReviewTab>
      label={words.review}
      value={value}
      onChange={(next) => {
        if (next === 'conflicts') go({ tab: 'conflicts' })
        else onChange(next)
      }}
      size="lg"
      stretch={compact ? 'content' : true}
      choices={choices}
    />
  )
}

/** Files, additions and deletions of the comparison; "n of m files counted" until all load. */
function DiffStats({ totals }: { totals: DiffTotals }) {
  const t = useT()
  const [open, setOpenState] = useState(rememberedDiffStatsOpen)
  const setOpen = (value: boolean) => {
    rememberedDiffStatsOpen = value
    setOpenState(value)
  }
  const id = useId()
  const partial = totals.ready < totals.files
  return (
    <section
      aria-label={t.files.stats.title}
      className="shrink-0 border-t border-border px-3 py-1.5 text-[13px]"
      data-testid="diff-totals"
      data-partial={partial ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-muted hover:text-fg"
      >
        <span className="font-medium">{t.files.stats.title}</span>
        {partial && (
          <span className="text-xs tabular-nums">
            {t.files.filesCounted(totals.ready, totals.files)}
          </span>
        )}
        <span className="ml-auto">
          {open ? <ChevronDownIcon className="size-3.5" /> : <ChevronUpIcon className="size-3.5" />}
        </span>
      </button>
      {open && (
        <dl id={id} className="space-y-1 px-1 pt-0.5 pb-1 tabular-nums">
          <Stat label={t.files.stats.files} value={formatNumber(totals.files)} />
          <Stat
            label={t.files.stats.additions}
            value={`+${formatNumber(totals.additions)}`}
            tone="text-added"
          />
          <Stat
            label={t.files.stats.deletions}
            value={`−${formatNumber(totals.deletions)}`}
            tone="text-deleted"
          />
        </dl>
      )}
    </section>
  )
}

function Stat({ label, value, tone = 'text-fg' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-mono text-xs ${tone}`}>{value}</dd>
    </div>
  )
}
