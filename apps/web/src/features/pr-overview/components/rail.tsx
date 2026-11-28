// The Overview's side rail. Each section loads, fails and is empty on its own.
import type { PullRequest, Reviewer } from '@azdiffs/azure-devops'
import type { ReactNode } from 'react'
import { ExternalLink } from '../../../components/external-link.tsx'
import { CHECK_STATE_LABELS, type Check, type CheckState, summarizeChecks } from '../checks.ts'
import type { ChecksResult, LinkedWorkItems } from '../queries.ts'
import {
  groupReviewers,
  REVIEWER_STATE_LABELS,
  type ReviewerState,
  reviewerName,
  reviewerState,
} from '../reviewers.ts'
import {
  CheckIcon,
  CircleIcon,
  ClockIcon,
  CrossIcon,
  EmptyNote,
  ExternalIcon,
  GroupIcon,
  LoadingLines,
  RailSection,
  RunningIcon,
  SectionError,
  SlashIcon,
  WarningIcon,
} from './parts.tsx'

// --- Reviewers ----------------------------------------------------------------------

const REVIEWER_TONE: Readonly<Record<ReviewerState, string>> = {
  approved: 'text-added',
  'approved-with-suggestions': 'text-added',
  'waiting-for-author': 'text-warning',
  rejected: 'text-danger',
  'no-response': 'text-muted',
  declined: 'text-muted',
}

function ReviewerIcon({ state }: { state: ReviewerState }) {
  const className = `size-3.5 ${REVIEWER_TONE[state]}`
  switch (state) {
    case 'approved':
    case 'approved-with-suggestions':
      return <CheckIcon className={className} />
    case 'waiting-for-author':
      return <ClockIcon className={className} />
    case 'rejected':
      return <CrossIcon className={className} />
    case 'declined':
      return <SlashIcon className={className} />
    case 'no-response':
      return <CircleIcon className={className} />
  }
}

function ReviewerRow({ reviewer }: { reviewer: Reviewer }) {
  const state = reviewerState(reviewer)
  const group = reviewer.isContainer === true
  return (
    <li
      className="flex min-w-0 items-start gap-2.5 py-1 text-[13px]"
      data-testid="reviewer"
      data-state={state}
    >
      <span className="mt-0.5">
        <ReviewerIcon state={state} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate text-fg" title={reviewer.displayName}>
            {reviewerName(reviewer)}
          </span>
          {group && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border px-1 text-[11px] leading-4 text-muted">
              <GroupIcon className="size-3" />
              Group
            </span>
          )}
        </span>
        <span className={`block text-xs ${REVIEWER_TONE[state]}`} data-testid="reviewer-vote">
          {REVIEWER_STATE_LABELS[state]}
        </span>
      </span>
    </li>
  )
}

export function ReviewersSection({ pullRequest }: { pullRequest: PullRequest }) {
  const { required, optional } = groupReviewers(pullRequest.reviewers)
  const approved = pullRequest.reviewers.filter((reviewer) => reviewer.vote > 0).length
  return (
    <RailSection
      title="Reviewers"
      testId="reviewers"
      aside={
        pullRequest.reviewers.length > 0
          ? `${approved} of ${pullRequest.reviewers.length} approved`
          : undefined
      }
    >
      {pullRequest.reviewers.length === 0 ? (
        <EmptyNote>No reviewers.</EmptyNote>
      ) : (
        <div className="space-y-2">
          {required.length > 0 && (
            <div>
              <h3 className="mb-0.5 text-xs text-muted">Required</h3>
              <ul aria-label="Required reviewers">
                {required.map((reviewer) => (
                  <ReviewerRow key={reviewer.id} reviewer={reviewer} />
                ))}
              </ul>
            </div>
          )}
          {optional.length > 0 && (
            <div>
              <h3 className="mb-0.5 text-xs text-muted">Optional</h3>
              <ul aria-label="Optional reviewers">
                {optional.map((reviewer) => (
                  <ReviewerRow key={reviewer.id} reviewer={reviewer} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </RailSection>
  )
}

// --- Checks -------------------------------------------------------------------------

const CHECK_TONE: Readonly<Record<CheckState, string>> = {
  failed: 'text-danger',
  running: 'text-accent',
  pending: 'text-warning',
  passed: 'text-added',
}

function CheckStateIcon({ state }: { state: CheckState }) {
  const className = `size-3.5 ${CHECK_TONE[state]}`
  switch (state) {
    case 'failed':
      return <CrossIcon className={className} />
    case 'running':
      return <RunningIcon className={className} />
    case 'pending':
      return <ClockIcon className={className} />
    case 'passed':
      return <CheckIcon className={className} />
  }
}

function CheckRow({ check }: { check: Check }) {
  return (
    <li
      className="flex min-w-0 items-start gap-2.5 py-1 text-[13px]"
      data-testid="check"
      data-state={check.state}
      data-blocking={check.blocking ? 'true' : 'false'}
    >
      <span className="mt-0.5">
        <CheckStateIcon state={check.state} />
      </span>
      <span className="min-w-0 flex-1">
        {check.url === undefined ? (
          <span className="block truncate text-fg" title={check.name}>
            {check.name}
          </span>
        ) : (
          <ExternalLink
            href={check.url}
            className="flex min-w-0 items-center gap-1 text-fg hover:underline"
          >
            <span className="truncate" title={check.name}>
              {check.name}
            </span>
            <ExternalIcon className="size-3 text-muted" />
            <span className="sr-only">(opens in a new tab)</span>
          </ExternalLink>
        )}
        <span className="block text-xs text-muted">
          <span className={CHECK_TONE[check.state]} data-testid="check-state">
            {CHECK_STATE_LABELS[check.state]}
          </span>
          {' · '}
          {check.blocking ? 'Required' : 'Optional'}
          {check.detail !== undefined && (
            <span className="block truncate" title={check.detail}>
              {check.detail}
            </span>
          )}
        </span>
      </span>
    </li>
  )
}

export function ChecksSection({ result }: { result: ChecksResult }) {
  const { checks, pending, evaluationsError, statusesError } = result
  const bothFailed = evaluationsError !== null && statusesError !== null
  const summary = summarizeChecks(checks)
  let body: ReactNode
  if (pending) {
    body = <LoadingLines label="Loading checks" />
  } else if (bothFailed) {
    body = (
      <SectionError
        what="Checks could not be loaded."
        error={evaluationsError}
        onRetry={result.retry}
      />
    )
  } else {
    body = (
      <div className="space-y-2">
        <p
          className={`flex items-center gap-2 text-[13px] ${summary.requiredNotPassed > 0 ? 'text-fg' : 'text-muted'}`}
          data-testid="checks-summary"
        >
          {summary.required > 0 &&
            (summary.requiredNotPassed === 0 ? (
              <CheckIcon className="size-3.5 text-added" />
            ) : (
              <WarningIcon className="size-3.5 text-warning" />
            ))}
          {summary.text}
        </p>
        {checks.length > 0 && (
          <ul aria-label="Checks" className="space-y-0.5">
            {checks.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        )}
        {(evaluationsError !== null || statusesError !== null) && (
          <PartialFailure
            what={
              evaluationsError !== null
                ? 'Policies could not be loaded; only statuses are shown.'
                : 'Statuses could not be loaded; only policies are shown.'
            }
            onRetry={result.retry}
          />
        )}
      </div>
    )
  }
  return (
    <RailSection title="Checks" testId="checks">
      {body}
    </RailSection>
  )
}

function PartialFailure({ what, onRetry }: { what: string; onRetry(): void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
      <WarningIcon className="size-3.5 text-danger" />
      {what}
      <button type="button" onClick={onRetry} className="font-medium text-fg hover:underline">
        Try again
      </button>
    </p>
  )
}

// --- Merge --------------------------------------------------------------------------

function mergeLine(pullRequest: PullRequest): { text: string; tone: 'bad' | 'good' | 'neutral' } {
  const target = pullRequest.targetBranch
  if (pullRequest.status === 'completed') return { text: `Completed into ${target}`, tone: 'good' }
  if (pullRequest.status === 'abandoned') return { text: 'Abandoned', tone: 'neutral' }
  switch (pullRequest.mergeStatus) {
    case 'conflicts':
      return { text: `Conflicts with ${target}`, tone: 'bad' }
    case 'queued':
      return { text: 'Checking mergeability', tone: 'neutral' }
    case 'succeeded':
      return { text: 'No conflicts', tone: 'good' }
    case 'rejectedByPolicy':
      return { text: 'Merge rejected by policy', tone: 'bad' }
    case 'failure':
      return { text: 'The merge check failed', tone: 'bad' }
    default:
      return { text: 'Mergeability not checked yet', tone: 'neutral' }
  }
}

/**
 * Target branch and merge state. `children` is where completion actions mount (Plan 008:
 * Complete and Auto-complete).
 */
export function MergeSection({
  pullRequest,
  children,
}: {
  pullRequest: PullRequest
  children?: ReactNode
}) {
  const line = mergeLine(pullRequest)
  return (
    <RailSection title="Branch" testId="merge">
      <p
        className={`flex items-center gap-2 text-[13px] ${line.tone === 'bad' ? 'text-danger' : line.tone === 'good' ? 'text-fg' : 'text-muted'}`}
        data-testid="merge-state"
      >
        {line.tone === 'bad' ? (
          <WarningIcon className="size-3.5" />
        ) : line.tone === 'good' ? (
          <CheckIcon className="size-3.5 text-added" />
        ) : (
          <ClockIcon className="size-3.5" />
        )}
        {line.text}
      </p>
      <p
        className="mt-1 truncate pl-[22px] font-mono text-xs text-muted"
        title={`${pullRequest.sourceBranch} → ${pullRequest.targetBranch}`}
      >
        {pullRequest.sourceBranch} → {pullRequest.targetBranch}
      </p>
      {children !== undefined && <div className="mt-2.5">{children}</div>}
    </RailSection>
  )
}

// --- Work items ---------------------------------------------------------------------

export function workItemUrl(organization: string, project: string, id: number): string {
  return `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_workitems/edit/${id}`
}

export function WorkItemsSection({
  organization,
  project,
  query,
}: {
  organization: string
  project: string
  query: {
    data: LinkedWorkItems | undefined
    error: unknown
    isPending: boolean
    refetch(): unknown
  }
}) {
  let body: ReactNode
  if (query.isPending) {
    body = <LoadingLines label="Loading work items" lines={2} />
  } else if (query.data === undefined) {
    body = (
      <SectionError
        what="Work items could not be loaded."
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    )
  } else if (query.data.ids.length === 0) {
    body = <EmptyNote>No linked work items.</EmptyNote>
  } else {
    const { ids, details, detailsProblem } = query.data
    body = (
      <div className="space-y-1.5">
        <ul aria-label="Linked work items" className="space-y-1">
          {ids.map((id) => {
            const item = details?.get(id)
            return (
              <li key={id} className="text-[13px]" data-testid="work-item">
                <ExternalLink
                  href={workItemUrl(organization, project, id)}
                  className="group flex min-w-0 items-baseline gap-1.5 text-fg"
                >
                  <span className="shrink-0 font-mono text-xs text-muted group-hover:text-fg">
                    #{id}
                  </span>
                  {item !== undefined && (
                    <span className="min-w-0 truncate group-hover:underline" title={item.title}>
                      {item.title.length > 0 ? item.title : '(untitled)'}
                    </span>
                  )}
                </ExternalLink>
                {item !== undefined && (
                  <span className="block text-xs text-muted">
                    {[item.type, item.state].filter((part) => part.length > 0).join(' · ')}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {details === null && (
          <p className="text-xs text-muted" data-testid="work-items-restricted">
            {detailsProblem === 'access'
              ? 'Titles unavailable: your sign-in may not have Work Items: Read access.'
              : 'Titles unavailable: Azure DevOps did not return them.'}
          </p>
        )}
      </div>
    )
  }
  return (
    <RailSection
      title="Work items"
      testId="work-items"
      aside={
        query.data !== undefined && query.data.ids.length > 0
          ? String(query.data.ids.length)
          : undefined
      }
    >
      {body}
    </RailSection>
  )
}

// --- Labels -------------------------------------------------------------------------

export function LabelsSection({ labels }: { labels: readonly string[] }) {
  if (labels.length === 0) return null
  return (
    <RailSection title="Labels" testId="labels">
      <ul aria-label="Labels" className="flex flex-wrap gap-1">
        {labels.map((label) => (
          <li
            key={label}
            className="rounded-full bg-raised px-2.5 text-xs leading-6 text-fg shadow-[0_0_0_1px_var(--azd-border)]"
          >
            {label}
          </li>
        ))}
      </ul>
    </RailSection>
  )
}
