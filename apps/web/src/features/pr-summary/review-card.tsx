// The AI review on the Overview, shown once "Analyze changes" made a guide of the latest
// update. First the problems, since they need a decision, then the questions the code leaves
// open, then what changed. What comes from an AI tool says so; code opens and comments are
// published only on an explicit action.
import { type CommentThread, VOTES } from '@azdiffs/azure-devops'
import { type ReactNode, type Ref, useId, useMemo } from 'react'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { absoluteTime, relativeTime } from '../../lib/relative-time.ts'
import { CopyFeedback } from '../pr-overview/components/copy-feedback.tsx'
import { useOverviewThreads } from '../pr-overview/queries.ts'
import { useReview } from '../pr-review/review-controller.tsx'
import { useVote } from '../pr-review/use-vote.ts'
import { usePullRequestPage } from '../pull-request/pull-request-layout.tsx'
import type { GuideFinding } from './guide.ts'
import { type GuideRecord, useGuideSession } from './guide-store.ts'
import { ModelPicker } from './model-picker.tsx'
import { ownComments } from './own-comments.ts'
import { OtherFiles, ReviewBehavior } from './review-behavior.tsx'
import { GuideLinkButton } from './review-map-view.tsx'
import { type ProblemState, ReviewProblem } from './review-problem.tsx'
import type { SummaryController } from './use-summary.ts'

export function ReviewCard({
  record,
  summary,
  ref,
}: {
  record: GuideRecord
  summary: SummaryController
  ref?: Ref<HTMLElement>
}) {
  const words = useT().guide
  const headingId = useId()
  const { dismissed } = useGuideSession(record)
  const comments = useOwnComments(record.iterationId)
  const { guide } = record
  const stateOf = ({ id }: GuideFinding): ProblemState =>
    comments.has(id) ? 'commented' : dismissed.has(id) ? 'dismissed' : 'open'
  const problems = guide.findings.filter((finding) => finding.assumes === null)
  const questions = guide.findings.filter((finding) => finding.assumes !== null)
  const waiting = problems.filter((finding) => stateOf(finding) === 'open').length
  const list = (findings: readonly GuideFinding[]) => (
    <ul className="space-y-2.5">
      {findings.map((finding) => (
        <ReviewProblem
          key={finding.id}
          record={record}
          finding={finding}
          state={stateOf(finding)}
        />
      ))}
    </ul>
  )
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="@container mt-6 rounded-[10px] border border-border bg-surface px-4 py-3 focus-visible:outline-offset-0"
      data-testid="review-card"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <h2 id={headingId} className="text-[13px] font-medium text-muted">
          <span aria-hidden="true" className="mr-1.5">
            ✦
          </span>
          {words.heading}
        </h2>
        <div className="ml-auto">
          <GuideLinkButton
            record={record}
            target={{ kind: 'start' }}
            className={SECONDARY_BUTTON}
            testId="start-guided-review"
          >
            {words.start}
          </GuideLinkButton>
        </div>
      </div>
      <p
        role="status"
        className="mt-2 text-[16px] leading-snug font-semibold text-balance text-fg-strong"
        data-testid="headline"
      >
        {words.headline(problems.length, waiting, questions.length)}
      </p>
      <p className="mt-0.5 text-xs text-muted">{words.note}</p>
      {guide.findings.length === 0 && guide.unverified > 0 && (
        <p className="mt-1 text-xs text-warning" data-testid="unverified">
          {words.unverified}
        </p>
      )}
      {problems.length > 0 && <div className="mt-3">{list(problems)}</div>}
      {questions.length > 0 && (
        <Part title={words.questions.heading} note={words.questions.note} testId="questions">
          {list(questions)}
        </Part>
      )}
      <Part title={words.changed(guide.groups.length)} testId="what-changed">
        <ul className="overflow-hidden rounded-[10px] border border-border">
          {guide.groups.map((group) => (
            <ReviewBehavior key={group.id} record={record} group={group} />
          ))}
          <OtherFiles record={record} />
        </ul>
      </Part>
      <Sent count={guide.findings.filter((finding) => stateOf(finding) === 'commented').length} />
      <Footer record={record} summary={summary} />
    </section>
  )
}

function Part({
  title,
  note,
  testId,
  children,
}: {
  title: string
  note?: string
  testId: string
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="mt-5" data-testid={testId}>
      <h3 id={headingId} className="text-[14px] font-semibold text-fg-strong">
        {title}
      </h3>
      {note !== undefined && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  )
}

const NO_COMMENTS: ReadonlyMap<string, CommentThread> = new Map()

function useOwnComments(iterationId: number): ReadonlyMap<string, CommentThread> {
  const { scope } = usePullRequestPage()
  const threads = useOverviewThreads(scope).data
  const me = useReview()?.me?.id
  return useMemo(
    () =>
      threads === undefined || me === undefined
        ? NO_COMMENTS
        : ownComments(threads, me, iterationId),
    [threads, me, iterationId],
  )
}

/** Once something was written to the author: hand it over, and say that the review waits. */
function Sent({ count }: { count: number }) {
  const words = useT().guide.footer
  const { location, pullRequest, scope } = usePullRequestPage()
  const threads = useOverviewThreads(scope).data
  const vote = useVote(location, pullRequest)
  if (count === 0) return null
  const waiting = vote.current === VOTES.waitingForAuthor
  return (
    <div
      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]"
      data-testid="sent"
    >
      <p role="status" className="min-w-0 text-fg">
        {words.comments(count)}
      </p>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {vote.problem !== null && (
          <p role="alert" className="text-xs text-danger">
            {vote.problem}
          </p>
        )}
        <CopyFeedback scope={scope} threads={threads} />
        {pullRequest.status === 'active' &&
          (waiting ? (
            <p className="text-xs text-muted" data-testid="waiting">
              ✓ {words.waiting}
            </p>
          ) : (
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={!vote.ready}
              aria-disabled={vote.busy}
              onClick={() => vote.cast(VOTES.waitingForAuthor)}
              data-testid="wait-for-author"
            >
              {words.wait}
            </button>
          ))}
      </div>
    </div>
  )
}

function Footer({ record, summary }: { record: GuideRecord; summary: SummaryController }) {
  const t = useT()
  const words = t.guide
  const { discarded, truncated } = record.guide
  return (
    <div className="mt-3 space-y-0.5 border-t border-border pt-2.5 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <p data-testid="guide-footer">
          {[summary.tool.name, record.model, t.summary.forUpdate(record.iterationId)]
            .filter((part) => part !== null)
            .join(' · ')}{' '}
          ·{' '}
          <time dateTime={record.generatedAt} title={absoluteTime(record.generatedAt)}>
            {relativeTime(record.generatedAt)}
          </time>{' '}
          ·{' '}
          <button
            type="button"
            disabled={summary.run.kind === 'running'}
            className="font-medium text-fg hover:underline disabled:opacity-50"
            onClick={() => summary.start('guide')}
            data-testid="regenerate-guide"
          >
            {t.summary.regenerate}
          </button>
        </p>
        <div className="-ml-1.5">
          <ModelPicker summary={summary} />
        </div>
      </div>
      {discarded > 0 && <p data-testid="guide-partial">{words.partial(discarded)}</p>}
      {truncated > 0 && <p data-testid="guide-truncated">{words.truncated(truncated)}</p>}
    </div>
  )
}
