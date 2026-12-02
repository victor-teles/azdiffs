// The Overview's side rail. Each section loads, fails and is empty on its own.
import type { PullRequest, Reviewer } from '@azdiffs/azure-devops'
import type { ReactNode } from 'react'
import { ExternalLink } from '../../../components/external-link.tsx'
import { IconButton } from '../../../components/ui/controls.tsx'
import { CloseIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { type Check, type CheckState, summarizeChecks } from '../checks.ts'
import type { ChecksResult, LinkedWorkItems } from '../queries.ts'
import { groupReviewers, type ReviewerState, reviewerName, reviewerState } from '../reviewers.ts'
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
  const t = useT()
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
              {t.overview.reviewers.group}
            </span>
          )}
        </span>
        <span className={`block text-xs ${REVIEWER_TONE[state]}`} data-testid="reviewer-vote">
          {t.overview.reviewers.states[state]}
        </span>
      </span>
    </li>
  )
}

export function ReviewersSection({ pullRequest }: { pullRequest: PullRequest }) {
  const t = useT()
  const words = t.overview.reviewers
  const { required, optional } = groupReviewers(pullRequest.reviewers)
  const approved = pullRequest.reviewers.filter((reviewer) => reviewer.vote > 0).length
  return (
    <RailSection
      title={words.title}
      testId="reviewers"
      aside={
        pullRequest.reviewers.length > 0
          ? words.approvedOf(approved, pullRequest.reviewers.length)
          : undefined
      }
    >
      {pullRequest.reviewers.length === 0 ? (
        <EmptyNote>{words.none}</EmptyNote>
      ) : (
        <div className="space-y-2">
          {required.length > 0 && (
            <div>
              <h3 className="mb-0.5 text-xs text-muted">{words.required}</h3>
              <ul aria-label={words.requiredList}>
                {required.map((reviewer) => (
                  <ReviewerRow key={reviewer.id} reviewer={reviewer} />
                ))}
              </ul>
            </div>
          )}
          {optional.length > 0 && (
            <div>
              <h3 className="mb-0.5 text-xs text-muted">{words.optional}</h3>
              <ul aria-label={words.optionalList}>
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
  const words = useT().overview.checks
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
            <span className="sr-only">{words.opensInNewTab}</span>
          </ExternalLink>
        )}
        <span className="block text-xs text-muted">
          <span className={CHECK_TONE[check.state]} data-testid="check-state">
            {words.states[check.state]}
          </span>
          {' · '}
          {check.blocking ? words.required : words.optional}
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
  const words = useT().overview.checks
  const { checks, pending, evaluationsError, statusesError } = result
  const bothFailed = evaluationsError !== null && statusesError !== null
  const summary = summarizeChecks(checks)
  let body: ReactNode
  if (pending) {
    body = <LoadingLines label={words.loading} />
  } else if (bothFailed) {
    body = <SectionError what={words.loadFailed} error={evaluationsError} onRetry={result.retry} />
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
          <ul aria-label={words.list} className="space-y-0.5">
            {checks.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        )}
        {(evaluationsError !== null || statusesError !== null) && (
          <PartialFailure
            what={evaluationsError !== null ? words.policiesFailed : words.statusesFailed}
            onRetry={result.retry}
          />
        )}
      </div>
    )
  }
  return (
    <RailSection title={words.title} testId="checks">
      {body}
    </RailSection>
  )
}

function PartialFailure({ what, onRetry }: { what: string; onRetry(): void }) {
  const t = useT()
  return (
    <p role="alert" className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
      <WarningIcon className="size-3.5 text-danger" />
      {what}
      <button type="button" onClick={onRetry} className="font-medium text-fg hover:underline">
        {t.overview.parts.tryAgain}
      </button>
    </p>
  )
}

// --- Merge --------------------------------------------------------------------------

type MergeWords = ReturnType<typeof useT>['overview']['merge']

function mergeLine(
  pullRequest: PullRequest,
  words: MergeWords,
): { text: string; tone: 'bad' | 'good' | 'neutral' } {
  const target = pullRequest.targetBranch
  if (pullRequest.status === 'completed') {
    return { text: words.completedInto(target), tone: 'good' }
  }
  if (pullRequest.status === 'abandoned') return { text: words.abandoned, tone: 'neutral' }
  switch (pullRequest.mergeStatus) {
    case 'conflicts':
      return { text: words.conflictsWith(target), tone: 'bad' }
    case 'queued':
      return { text: words.checking, tone: 'neutral' }
    case 'succeeded':
      return { text: words.noConflicts, tone: 'good' }
    case 'rejectedByPolicy':
      return { text: words.rejectedByPolicy, tone: 'bad' }
    case 'failure':
      return { text: words.checkFailed, tone: 'bad' }
    default:
      return { text: words.notChecked, tone: 'neutral' }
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
  const words = useT().overview.merge
  const line = mergeLine(pullRequest, words)
  return (
    <RailSection title={words.title} testId="merge">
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

/** Edit controls of the work items section; the Overview passes them for an active pull request. */
export interface WorkItemControls {
  /** The "Link a work item" trigger and its popover. */
  link: ReactNode
  pending: ReadonlyMap<number, 'linking' | 'unlinking'>
  /** A refused link or unlink, worded. */
  problem: string | null
  onUnlink(id: number): void
}

export function WorkItemsSection({
  organization,
  project,
  query,
  controls,
}: {
  organization: string
  project: string
  query: {
    data: LinkedWorkItems | undefined
    error: unknown
    isPending: boolean
    refetch(): unknown
  }
  controls?: WorkItemControls | undefined
}) {
  const words = useT().overview.workItems
  // Being linked: not in the list until it is read again.
  const linking = [...(controls?.pending ?? [])]
    .filter(([id, kind]) => kind === 'linking' && !(query.data?.ids.includes(id) ?? false))
    .map(([id]) => id)
  let body: ReactNode
  if (query.isPending) {
    body = <LoadingLines label={words.loading} lines={2} />
  } else if (query.data === undefined) {
    body = (
      <SectionError
        what={words.loadFailed}
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    )
  } else if (query.data.ids.length === 0 && linking.length === 0) {
    body = <EmptyNote>{words.none}</EmptyNote>
  } else {
    const { ids, details, detailsProblem } = query.data
    body = (
      <div className="space-y-1.5">
        <ul aria-label={words.list} className="space-y-1">
          {ids.map((id) => {
            const item = details?.get(id)
            const unlinking = controls?.pending.get(id) === 'unlinking'
            return (
              <li
                key={id}
                className="group/row relative text-[13px]"
                data-testid="work-item"
                data-id={id}
              >
                {controls !== undefined && (
                  <span className="absolute top-0 right-0">
                    {unlinking ? (
                      <span role="status" className="text-xs text-muted">
                        {words.unlinking}
                      </span>
                    ) : (
                      <IconButton
                        label={words.unlink(id)}
                        size="sm"
                        className="-mt-1 size-6"
                        onClick={() => controls.onUnlink(id)}
                        data-testid="unlink-work-item"
                      >
                        <CloseIcon className="size-3.5" />
                      </IconButton>
                    )}
                  </span>
                )}
                <ExternalLink
                  href={workItemUrl(organization, project, id)}
                  className={`group flex min-w-0 items-baseline gap-1.5 text-fg ${controls === undefined ? '' : 'pr-7'}`}
                >
                  <span className="shrink-0 font-mono text-xs text-muted group-hover:text-fg">
                    #{id}
                  </span>
                  {item !== undefined && (
                    <span className="min-w-0 truncate group-hover:underline" title={item.title}>
                      {item.title.length > 0 ? item.title : words.untitled}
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
          {linking.map((id) => (
            <li key={`linking-${id}`} className="text-[13px]" data-testid="work-item-linking">
              <span className="font-mono text-xs text-muted">#{id}</span>{' '}
              <span role="status" className="text-xs text-muted">
                {words.linking}
              </span>
            </li>
          ))}
        </ul>
        {details === null && (
          <p className="text-xs text-muted" data-testid="work-items-restricted">
            {detailsProblem === 'access' ? words.titlesNoAccess : words.titlesMissing}
          </p>
        )}
      </div>
    )
  }
  const count =
    query.data !== undefined && query.data.ids.length > 0
      ? String(query.data.ids.length)
      : undefined
  return (
    <RailSection
      title={words.title}
      testId="work-items"
      aside={
        controls === undefined ? (
          count
        ) : (
          <span className="-my-1 flex items-center gap-1">
            {count}
            {controls.link}
          </span>
        )
      }
    >
      {body}
      {controls?.problem != null && (
        <p role="alert" className="mt-1.5 text-xs text-danger" data-testid="work-items-problem">
          {controls.problem}
        </p>
      )}
    </RailSection>
  )
}

// --- Labels -------------------------------------------------------------------------

/** Edit controls of the labels section; the Overview passes them for an active pull request. */
export interface LabelControls {
  /** The "Add a label" trigger and its popover. */
  add: ReactNode
  /** Lower-cased name → what is in flight, and the name as typed. */
  pending: ReadonlyMap<string, { kind: 'adding' | 'removing'; name: string }>
  problem: string | null
  onRemove(name: string): void
}

const CHIP =
  'inline-flex items-center rounded-full bg-raised px-2.5 text-xs leading-6 text-fg shadow-[0_0_0_1px_var(--azd-border)]'

export function LabelsSection({
  labels,
  controls,
}: {
  labels: readonly string[]
  controls?: LabelControls | undefined
}) {
  const words = useT().overview.labels
  // Without controls (a closed pull request) an empty section is not shown.
  if (labels.length === 0 && controls === undefined) return null
  const present = new Set(labels.map((label) => label.toLowerCase()))
  const adding = [...(controls?.pending ?? [])]
    .filter(([key, entry]) => entry.kind === 'adding' && !present.has(key))
    .map(([, entry]) => entry.name)
  return (
    <RailSection
      title={words.title}
      testId="labels"
      aside={
        controls === undefined ? undefined : <span className="-my-1 flex">{controls.add}</span>
      }
    >
      {labels.length === 0 && adding.length === 0 ? (
        <EmptyNote>{words.none}</EmptyNote>
      ) : (
        <ul aria-label={words.title} className="flex flex-wrap gap-1">
          {labels.map((label) => {
            const removing = controls?.pending.get(label.toLowerCase())?.kind === 'removing'
            return (
              <li
                key={label}
                className={`${CHIP} ${controls === undefined ? '' : 'pr-0.5'}`}
                data-testid="label"
              >
                {label}
                {controls !== undefined &&
                  (removing ? (
                    <span role="status" className="ml-1.5 pr-2 text-muted">
                      {words.removing}
                    </span>
                  ) : (
                    <IconButton
                      label={words.remove(label)}
                      size="sm"
                      className="ml-0.5 size-5 rounded-full"
                      onClick={() => controls.onRemove(label)}
                      data-testid="remove-label"
                    >
                      <CloseIcon className="size-3" />
                    </IconButton>
                  ))}
              </li>
            )
          })}
          {adding.map((name) => (
            <li key={`adding-${name}`} className={`${CHIP} text-muted`} data-testid="label-adding">
              {name}
              <span role="status" className="ml-1.5">
                {words.adding}
              </span>
            </li>
          ))}
        </ul>
      )}
      {controls?.problem != null && (
        <p role="alert" className="mt-1.5 text-xs text-danger" data-testid="labels-problem">
          {controls.problem}
        </p>
      )}
    </RailSection>
  )
}
