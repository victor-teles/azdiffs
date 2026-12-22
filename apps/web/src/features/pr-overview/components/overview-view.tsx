// The Overview (Million Review's layout): the inbox on the left; in the center the title,
// state, author, branches, the AI review and summary when a tool is installed, then
// Description | Discussion | Commits and the changed files with "Review changes" (and
// "Since my review" when there is a point to compare with); on the right reviewers, checks,
// merge state, work items, labels.
// Every section has its own loading, empty and error state.
import type { PullRequest } from '@azdiffs/azure-devops'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { AppFrame } from '../../../app/shell.tsx'
import { documentImages, Markdown } from '../../../components/markdown.tsx'
import {
  Avatar,
  GHOST_BUTTON,
  LineCounts,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from '../../../components/ui/controls.tsx'
import { ArrowLeftIcon, ChangeGlyph, CopyIcon, PencilIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { absoluteTime, relativeTime } from '../../../lib/relative-time.ts'
import { CommitList } from '../../pr-commits/components/commits-view.tsx'
import {
  DescriptionEditor,
  hasDescriptionDraft,
} from '../../pr-edit/components/description-editor.tsx'
import { LabelAdder } from '../../pr-edit/components/label-editor.tsx'
import { PullRequestTitle } from '../../pr-edit/components/title-editor.tsx'
import { WorkItemPicker } from '../../pr-edit/components/work-item-picker.tsx'
import { useLabelEdits, useWorkItemEdits } from '../../pr-edit/use-rail-edits.ts'
import type { ChangedFile } from '../../pr-files/change-set.ts'
import { CHANGE_LABELS } from '../../pr-files/components/file-header.tsx'
import { rememberedTotals, totalsKey } from '../../pr-files/diff-totals-cache.ts'
import { type FilesScope, useChangeSet, useIterations } from '../../pr-files/queries.ts'
import { useReviewPoint } from '../../pr-files/use-review-point.ts'
import { updateViewState } from '../../pr-files/view-state.ts'
import { MergeStatus } from '../../pr-merge/components/merge-controls.tsx'
import { PULL_REQUEST_COMPOSER_KEY } from '../../pr-review/anchors.ts'
import { Composer } from '../../pr-review/components/composer.tsx'
import { ProblemNote } from '../../pr-review/components/problem-note.tsx'
import { ThreadCard } from '../../pr-review/components/thread-card.tsx'
import {
  type ReviewController,
  ReviewProvider,
  useReviewController,
} from '../../pr-review/review-controller.tsx'
import { useReviewUi } from '../../pr-review/review-store.ts'
import { SummaryCard } from '../../pr-summary/summary-card.tsx'
import { PullRequestLink, usePullRequestNavigate } from '../../pull-request/links.tsx'
import {
  PullRequestInboxSidebar,
  PullRequestTopBar,
  STATUS_LABELS,
  STATUS_TONE,
  statusOf,
  usePullRequestPage,
} from '../../pull-request/pull-request-layout.tsx'
import type { PullRequestLocation } from '../../pull-request/queries.ts'
import { StatusGlyph } from '../../pull-request/status-glyph.tsx'
import { overviewKeys, useChecks, useOverviewThreads, useWorkItems } from '../queries.ts'
import {
  activityText,
  buildTimeline,
  summarizeFileComments,
  type TimelineEntry,
} from '../timeline.ts'
import { CompareScreenshots } from './compare-screenshots.tsx'
import { CopyFeedback } from './copy-feedback.tsx'
import { EmptyNote, LoadingLines, SectionError } from './parts.tsx'
import {
  ChecksSection,
  LabelsSection,
  MergeSection,
  ReviewersSection,
  WorkItemsSection,
} from './rail.tsx'

export type OverviewSection = 'description' | 'discussion' | 'commits'

export function OverviewView({ section }: { section: OverviewSection }) {
  const t = useT()
  const { location, pullRequest } = usePullRequestPage()
  return (
    <AppFrame
      sidebarLabel={t.overview.sidebarLabel}
      sidebar={<PullRequestInboxSidebar location={location} />}
      topBar={<PullRequestTopBar mode="overview" />}
    >
      <OverviewBody
        key={`${pullRequest.repository.id}:${pullRequest.pullRequestId}`}
        section={section}
      />
    </AppFrame>
  )
}

const NO_FILES: readonly never[] = []
const noLineText = () => null

function OverviewBody({ section }: { section: OverviewSection }) {
  const t = useT()
  const { location, shortForm, pullRequest, scope } = usePullRequestPage()
  const threadsKey = useMemo(() => overviewKeys.threads(scope), [scope])
  // A comment on a line the AI review points to is written against the latest update.
  const latest = useIterations(pullRequest.supportsIterations ? scope : null).data?.at(-1)
  const changes = useMemo(
    () => (latest === undefined ? null : { iteration: latest, since: null }),
    [latest],
  )
  const changeSet = useChangeSet(pullRequest.supportsIterations ? scope : null, changes)
  const comparison = useMemo(
    () => (latest === undefined ? null : { iteration: latest.id, since: 0 }),
    [latest],
  )
  const review = useReviewController({
    scope,
    comparison,
    repositoryName: pullRequest.repository.name,
    files: changeSet.data?.files ?? NO_FILES,
    lineText: noLineText,
    threadsKey,
  })
  const checks = useChecks(scope)
  const workItems = useWorkItems(scope)
  const threads = useOverviewThreads(scope)
  // Only an active pull request (published or draft) is edited (Plan 020, decision 4).
  const editable = pullRequest.status === 'active'
  const labelEdits = useLabelEdits(location, scope, pullRequest)
  const workItemEdits = useWorkItemEdits(location, scope, pullRequest)
  const linkedIds = useMemo(() => new Set(workItems.data?.ids ?? []), [workItems.data])
  const commentCount = useMemo(
    () =>
      threads.data === undefined
        ? null
        : buildTimeline(threads.data).filter((entry) => entry.kind === 'thread').length,
    [threads.data],
  )

  const go = usePullRequestNavigate(location, shortForm)
  const openDiscussion = () => {
    // The discussion's composer opens with whatever was already typed there.
    review.store.update(() => ({ focus: PULL_REQUEST_COMPOSER_KEY }))
    go({ tab: 'discussion' })
  }

  return (
    <ReviewProvider controller={review}>
      <div className="azd-scrollbar min-h-0 flex-1 overflow-auto" data-testid="overview">
        <div className="mx-auto grid w-full max-w-[1240px] gap-x-12 gap-y-10 px-8 pt-10 pb-20 xl:grid-cols-[minmax(0,1fr)_260px]">
          <div className="mx-auto w-full max-w-[820px] min-w-0">
            <OverviewHeader pullRequest={pullRequest} editable={editable} />
            <SummaryCard />
            <SectionTabs
              location={location}
              shortForm={shortForm}
              section={section}
              discussionCount={commentCount}
            />
            <div className="mt-5">
              {section === 'description' && (
                <Description
                  pullRequest={pullRequest}
                  review={review}
                  editable={editable}
                  onDiscuss={openDiscussion}
                />
              )}
              {section === 'discussion' && (
                <Discussion
                  scope={scope}
                  review={review}
                  location={location}
                  shortForm={shortForm}
                />
              )}
              {section === 'commits' && (
                <CommitList location={location} shortForm={shortForm} scope={scope} />
              )}
            </div>
            <ChangedFiles />
          </div>
          <aside aria-label={t.overview.details} className="min-w-0 space-y-7">
            <ReviewersSection pullRequest={pullRequest} />
            <ChecksSection result={checks} />
            <MergeSection pullRequest={pullRequest}>
              <MergeStatus />
            </MergeSection>
            <WorkItemsSection
              organization={location.organization}
              project={location.project}
              query={workItems}
              controls={
                editable
                  ? {
                      link: (
                        <WorkItemPicker
                          organization={location.organization}
                          project={location.project}
                          linked={linkedIds}
                          onChoose={workItemEdits.link}
                        />
                      ),
                      pending: workItemEdits.pending,
                      problem: workItemEdits.problem?.() ?? null,
                      onUnlink: workItemEdits.unlink,
                    }
                  : undefined
              }
            />
            <LabelsSection
              labels={pullRequest.labels}
              controls={
                editable
                  ? {
                      add: <LabelAdder edits={labelEdits} />,
                      pending: labelEdits.pending,
                      problem: labelEdits.problem?.() ?? null,
                      onRemove: labelEdits.remove,
                    }
                  : undefined
              }
            />
          </aside>
        </div>
      </div>
    </ReviewProvider>
  )
}

function OverviewHeader({
  pullRequest,
  editable,
}: {
  pullRequest: PullRequest
  editable: boolean
}) {
  const words = useT().overview.header
  const status = statusOf(pullRequest)
  const { counts, scope } = usePullRequestPage()
  const iterations = useIterations(pullRequest.supportsIterations ? scope : null)
  const latest = iterations.data?.at(-1)?.id
  const totals =
    latest === undefined ? undefined : rememberedTotals(totalsKey({ ...scope, iteration: latest }))
  return (
    <header className="space-y-3.5">
      <PullRequestTitle pullRequest={pullRequest} editable={editable} />
      <dl className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-muted">
        <div>
          <dt className="sr-only">{words.status}</dt>
          <dd
            className={`inline-flex h-6 items-center gap-1.5 rounded-full bg-raised px-2.5 font-medium shadow-[0_0_0_1px_var(--azd-border)] ${STATUS_TONE[status]}`}
          >
            <StatusGlyph status={status} className="size-3.5" />
            <span data-testid="pull-request-status">{STATUS_LABELS[status]}</span>
          </dd>
        </div>
        <Dot />
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{words.author}</dt>
          <dd className="flex items-center gap-1.5">
            <Avatar name={pullRequest.author.displayName} size="sm" />
            <span className="text-fg">{pullRequest.author.displayName}</span>
          </dd>
        </div>
        <Dot />
        <div>
          <dt className="sr-only">{words.createdLabel}</dt>
          <dd>
            {words.created(
              <time
                dateTime={pullRequest.creationDate}
                title={absoluteTime(pullRequest.creationDate)}
              >
                {relativeTime(pullRequest.creationDate)}
              </time>,
            )}
          </dd>
        </div>
        {counts.files !== null && (
          <>
            <Dot />
            <div>
              <dt className="sr-only">{words.filesChangedLabel}</dt>
              <dd className="flex items-baseline gap-2 tabular-nums">
                {words.fileCount(counts.files)}
                {totals !== undefined && (
                  <LineCounts additions={totals.additions} deletions={totals.deletions} />
                )}
              </dd>
            </div>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="sr-only" data-testid="pull-request-branches">
          {pullRequest.sourceBranch} → {pullRequest.targetBranch}
        </span>
        <BranchChip name={pullRequest.targetBranch} label={words.targetBranch} />
        <ArrowLeftIcon className="size-3.5 text-muted" />
        <BranchChip name={pullRequest.sourceBranch} label={words.sourceBranch} copy={true} />
      </div>
    </header>
  )
}

function Dot() {
  return (
    <span aria-hidden="true" className="text-muted/60">
      ·
    </span>
  )
}

function BranchChip({
  name,
  label,
  copy = false,
}: {
  name: string
  label: string
  copy?: boolean
}) {
  const words = useT().overview.header
  const [copied, setCopied] = useState(false)
  return (
    <span
      className="inline-flex h-7 max-w-full min-w-0 items-center gap-1 rounded-[7px] border border-border bg-surface pr-1 pl-2.5 font-mono text-xs text-fg"
      title={`${label}: ${name}`}
    >
      <span className="sr-only">{label}: </span>
      <span className="min-w-0 truncate">{name}</span>
      {copy ? (
        <button
          type="button"
          aria-label={copied ? words.copied : words.copyBranchName(name)}
          title={words.copyBranchTitle}
          onClick={() => {
            void navigator.clipboard.writeText(name).then(
              () => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1200)
              },
              () => setCopied(false),
            )
          }}
          className="inline-flex size-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg"
        >
          {copied ? <span className="text-[10px]">✓</span> : <CopyIcon className="size-3.5" />}
        </button>
      ) : (
        <span className="w-1.5" />
      )}
    </span>
  )
}

const SECTION_TAB =
  'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium text-muted transition-colors hover:text-fg aria-[current=page]:bg-[var(--azd-selected)] aria-[current=page]:text-fg aria-[current=page]:shadow-[0_0_0_1px_var(--azd-border)]'

function SectionTabs({
  location,
  shortForm,
  section,
  discussionCount,
}: {
  location: PullRequestLocation
  shortForm: boolean
  section: OverviewSection
  discussionCount: number | null
}) {
  const { counts } = usePullRequestPage()
  const words = useT().overview.tabs
  return (
    <nav
      aria-label={words.label}
      className="mt-7 inline-flex items-center gap-0.5 rounded-[8px] bg-raised p-0.5"
    >
      <PullRequestLink
        location={location}
        shortForm={shortForm}
        page={{ tab: 'overview' }}
        current={section === 'description'}
        className={SECTION_TAB}
        testId="tab-description"
      >
        {words.description}
      </PullRequestLink>
      <PullRequestLink
        location={location}
        shortForm={shortForm}
        page={{ tab: 'discussion' }}
        current={section === 'discussion'}
        className={SECTION_TAB}
        testId="tab-discussion"
      >
        {words.discussion}
        {discussionCount !== null && discussionCount > 0 && (
          <span className="font-normal tabular-nums text-muted">
            {discussionCount}
            <span className="sr-only">{words.threadsSuffix}</span>
          </span>
        )}
      </PullRequestLink>
      <PullRequestLink
        location={location}
        shortForm={shortForm}
        page={{ tab: 'commits' }}
        current={section === 'commits'}
        className={SECTION_TAB}
        testId="tab-commits"
      >
        {words.commits}
        {counts.commits !== null && (
          <span className="font-normal tabular-nums text-muted">
            {counts.commits}
            <span className="sr-only">{words.commitsSuffix}</span>
          </span>
        )}
      </PullRequestLink>
    </nav>
  )
}

/** Longer than this, the description starts collapsed. */
const LONG_DESCRIPTION_CHARACTERS = 1500
const LONG_DESCRIPTION_LINES = 30

function Description({
  pullRequest,
  review,
  editable,
  onDiscuss,
}: {
  pullRequest: PullRequest
  review: ReviewController
  editable: boolean
  /** Opens the discussion, to write about the images compared. */
  onDiscuss(): void
}) {
  const t = useT()
  const words = t.overview.description
  const text = pullRequest.description.trim()
  const images = useMemo(() => documentImages(pullRequest.description), [pullRequest.description])
  const long =
    text.length > LONG_DESCRIPTION_CHARACTERS || text.split('\n').length > LONG_DESCRIPTION_LINES
  const [expanded, setExpanded] = useState(false)
  // A draft from before a reload reopens the editor with it.
  const [editing, setEditing] = useState(() => editable && hasDescriptionDraft(review))
  const opener = useRef<HTMLButtonElement>(null)
  const collapsed = long && !expanded
  if (editing && editable) {
    return (
      <section aria-label={words.label} data-testid="description">
        <DescriptionEditor
          pullRequest={pullRequest}
          review={review}
          onClose={() => {
            setEditing(false)
            requestAnimationFrame(() => opener.current?.focus())
          }}
        />
      </section>
    )
  }
  return (
    <section aria-label={words.label} data-testid="description" className="flex items-start gap-3">
      <div className="min-w-0 flex-1">{descriptionBody()}</div>
      {editable && (
        <button
          ref={opener}
          type="button"
          onClick={() => setEditing(true)}
          className={`${GHOST_BUTTON} -mt-1`}
          data-testid="edit-description"
        >
          <PencilIcon className="size-3.5" />
          {text.length === 0 ? t.overview.edit.addDescription : t.overview.edit.editDescription}
        </button>
      )}
    </section>
  )

  function descriptionBody() {
    return text.length === 0 ? (
      <p className="text-[14px] text-muted">{words.none}</p>
    ) : (
      <>
        <div
          id="overview-description-body"
          className={`text-[14px] leading-[1.65] text-fg ${collapsed ? 'relative max-h-96 overflow-hidden' : ''}`}
        >
          <Markdown source={pullRequest.description} />
          {collapsed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[var(--azd-canvas)] to-transparent"
            />
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
          {long && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="overview-description-body"
              onClick={() => setExpanded((value) => !value)}
              className="text-[13px] font-medium text-muted hover:text-fg"
            >
              {expanded ? words.showLess : words.showFull}
            </button>
          )}
          <CompareScreenshots images={images} onDiscuss={onDiscuss} />
        </div>
      </>
    )
  }
}

function Discussion({
  scope,
  review,
  location,
  shortForm,
}: {
  scope: FilesScope
  review: ReviewController
  location: PullRequestLocation
  shortForm: boolean
}) {
  const words = useT().overview.discussion
  const threads = useOverviewThreads(scope)
  const [showActivity, setShowActivity] = useState(true)
  const timeline = useMemo(() => buildTimeline(threads.data ?? []), [threads.data])
  const files = useMemo(() => summarizeFileComments(threads.data ?? []), [threads.data])
  const shown = showActivity ? timeline : timeline.filter((entry) => entry.kind === 'thread')
  const activityCount = timeline.length - timeline.filter((entry) => entry.kind === 'thread').length

  let body: ReactNode
  if (threads.isPending) {
    body = <LoadingLines label={words.loading} />
  } else if (threads.data === undefined) {
    body = (
      <SectionError
        what={words.loadFailed}
        error={threads.error}
        onRetry={() => void threads.refetch()}
      />
    )
  } else {
    body = (
      <>
        {shown.length === 0 ? (
          <EmptyNote>{timeline.length === 0 ? words.empty : words.emptyActivityHidden}</EmptyNote>
        ) : (
          <ol
            id="overview-timeline"
            aria-label={words.timeline}
            className="space-y-2.5"
            data-testid="timeline"
          >
            {shown.map((entry) => (
              <TimelineItem key={entry.thread.id} entry={entry} />
            ))}
          </ol>
        )}
        {files.total > 0 && (
          <p className="mt-4 text-[13px] text-muted" data-testid="file-comments">
            {words.fileComments(
              files.total,
              files.active,
              <PullRequestLink
                location={location}
                shortForm={shortForm}
                page={{ tab: 'files' }}
                className="font-medium text-fg hover:underline"
                onClick={() =>
                  updateViewState({ commentFilter: files.active > 0 ? 'active' : 'all' })
                }
              >
                {files.active > 0 ? words.showActiveInFiles : words.showInFiles}
              </PullRequestLink>,
            )}
          </p>
        )}
      </>
    )
  }

  return (
    <section aria-labelledby="overview-discussion" data-testid="discussion">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="overview-discussion" className="sr-only">
          {words.heading}
        </h2>
        <CopyFeedback scope={scope} threads={threads.data} />
        {activityCount > 0 && (
          <button
            type="button"
            aria-controls="overview-timeline"
            onClick={() => setShowActivity((value) => !value)}
            className="ml-auto h-7 rounded-[7px] px-2 text-xs font-medium text-muted hover:bg-hover hover:text-fg"
            data-testid="activity-toggle"
            data-showing={showActivity ? 'true' : 'false'}
          >
            {words.activityToggle(showActivity, activityCount)}
          </button>
        )}
      </div>
      {body}
      <div className="mt-4">
        <PullRequestComposer review={review} />
      </div>
    </section>
  )
}

function TimelineItem({ entry }: { entry: TimelineEntry }) {
  const t = useT()
  if (entry.kind === 'thread') {
    return (
      <li data-testid="timeline-thread">
        <ThreadCard thread={entry.thread} />
      </li>
    )
  }
  const first = entry.thread.comments[0]
  const when = first?.publishedDate ?? entry.thread.publishedDate
  return (
    <li
      className="flex min-w-0 items-baseline gap-3 px-3 text-[13px] text-muted"
      data-testid="activity"
      data-activity={entry.activity}
    >
      <span className="w-20 shrink-0 text-xs text-muted">
        {t.overview.activity[entry.activity]}
      </span>
      <span className="min-w-0 flex-1 break-words text-fg/90">{activityText(entry.thread)}</span>
      <time
        className="shrink-0 text-xs tabular-nums"
        dateTime={when ?? undefined}
        title={absoluteTime(when)}
      >
        {relativeTime(when)}
      </time>
    </li>
  )
}

/** A new pull-request-level comment: an opener, then the shared composer. */
function PullRequestComposer({ review }: { review: ReviewController }) {
  const words = useT().overview.composer
  const key = PULL_REQUEST_COMPOSER_KEY
  // Open from the start when another section sent the reviewer here to write.
  const [open, setOpen] = useState(() => review.store.get().focus === key)
  const busy = useReviewUi(review.store, (state) => state.busy.has(key))
  const error = useReviewUi(review.store, (state) => state.errors.get(key))
  const focus = useReviewUi(review.store, (state) => state.focus === key)
  const opener = useRef<HTMLButtonElement>(null)
  const hasDraft = review.drafts.read(key).length > 0
  // A failed send reopens with its text; a draft from before a reload stays open. While
  // sending, the optimistic thread in the timeline stands in for the composer.
  const showComposer = !busy && (open || hasDraft || error !== undefined)
  if (!showComposer) {
    return (
      <button
        ref={opener}
        type="button"
        disabled={busy}
        onClick={() => {
          setOpen(true)
          review.store.update(() => ({ focus: key }))
        }}
        className="flex h-10 w-full items-center rounded-[10px] border border-border bg-surface px-3.5 text-left text-[13px] text-muted hover:border-border-strong hover:text-fg disabled:opacity-60"
        data-testid="pull-request-comment-opener"
      >
        {busy ? words.sending : words.opener}
      </button>
    )
  }
  return (
    <Composer
      drafts={review.drafts}
      images={review.images}
      draftKey={key}
      label={words.label}
      submitLabel={words.submit}
      busy={busy}
      autoFocus={focus}
      onFocused={() => review.store.update(() => ({ focus: null }))}
      onSubmit={(text) => {
        setOpen(false)
        review.commentOnPullRequest(text)
      }}
      onCancel={() => {
        setOpen(false)
        review.clearError(key)
      }}
      returnFocus={() => requestAnimationFrame(() => opener.current?.focus())}
      problem={
        error === undefined ? null : (
          <ProblemNote
            review={review}
            errorKey={key}
            error={error}
            organization={review.organization}
          />
        )
      }
      testId="pull-request-composer"
    />
  )
}

/** Files shown before "and n more" (the full list is the review). */
const FILE_PREVIEW = 12

/** "N files changed", a short list, and the way into review mode. */
function ChangedFiles() {
  const t = useT()
  const words = t.overview.changedFiles
  const { location, shortForm, pullRequest, scope } = usePullRequestPage()
  const iterations = useIterations(pullRequest.supportsIterations ? scope : null)
  const latest = iterations.data?.at(-1)
  const comparison = useMemo(
    () => (latest === undefined ? null : { iteration: latest, since: null }),
    [latest],
  )
  const changeSet = useChangeSet(pullRequest.supportsIterations ? scope : null, comparison)
  const files = changeSet.data?.files
  const reviewPoint = useReviewPoint(scope, iterations.data)
  return (
    <section
      aria-labelledby="overview-files"
      className="mt-12 border-t border-border pt-6"
      data-testid="changed-files"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2
          id="overview-files"
          className="mr-auto text-[18px] font-semibold tracking-[-0.01em] text-fg-strong"
        >
          {files === undefined ? words.heading : words.count(files.length)}
        </h2>
        {reviewPoint.state.kind === 'behind' && (
          <PullRequestLink
            location={location}
            shortForm={shortForm}
            page={{ tab: 'files-since', since: reviewPoint.state.update }}
            className={SECONDARY_BUTTON}
            testId="since-review-point"
          >
            {t.reviewPoint.since(reviewPoint.state.update)}
          </PullRequestLink>
        )}
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'files' }}
          className={PRIMARY_BUTTON}
          testId="review-changes"
        >
          {words.review}
        </PullRequestLink>
      </div>
      {reviewPoint.state.kind === 'broken' && (
        <p role="status" className="mt-2 text-[13px] text-muted" data-testid="review-point-broken">
          {t.reviewPoint.broken(reviewPoint.state.update)}{' '}
          <button
            type="button"
            aria-label={t.reviewPoint.clearPoint}
            onClick={reviewPoint.clear}
            className="font-medium text-fg hover:underline"
          >
            {t.reviewPoint.clear}
          </button>
        </p>
      )}
      {files !== undefined && files.length > 0 && (
        <ul className="mt-4 overflow-hidden rounded-[10px] border border-border bg-surface">
          {files.slice(0, FILE_PREVIEW).map((file) => (
            <FileRow key={file.path} file={file} />
          ))}
          {files.length > FILE_PREVIEW && (
            <li className="border-t border-border px-3.5 py-2 text-[13px] text-muted">
              {words.more(files.length - FILE_PREVIEW)}
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

const CHANGE_TONE: Readonly<Record<ChangedFile['change'], string>> = {
  added: 'text-added',
  modified: 'text-modified',
  deleted: 'text-deleted',
  renamed: 'text-renamed',
}

function FileRow({ file }: { file: ChangedFile }) {
  const slash = file.path.lastIndexOf('/')
  const name = file.path.slice(slash + 1)
  const directory = slash === -1 ? '' : file.path.slice(0, slash)
  return (
    <li className="flex min-w-0 items-center gap-2.5 border-t border-border px-3.5 py-2 text-[13px] first:border-t-0">
      <span className={CHANGE_TONE[file.change]} title={CHANGE_LABELS[file.change]}>
        <ChangeGlyph change={file.change} />
        <span className="sr-only">{CHANGE_LABELS[file.change]}</span>
      </span>
      <span className="min-w-0 truncate">
        <span className="font-medium text-fg">{name}</span>
        {directory.length > 0 && <span className="ml-2 text-muted">{directory}</span>}
      </span>
    </li>
  )
}
