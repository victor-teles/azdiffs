// The inbox as the app's sidebar (Million Review style): one search box, "Created / To
// review", and per organization its pull requests as compact rows. Each organization keeps
// its project choice, its notices (capped search, unreadable projects) and its own errors.
import { isAzureDevOpsError, type PullRequest } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useId, useMemo, useState } from 'react'
import { SidebarLayout } from '../../../app/shell.tsx'
import { Segmented } from '../../../components/ui/controls.tsx'
import { DraftPullRequestIcon, PullRequestIcon, SearchIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { absoluteTime, shortRelativeTime } from '../../../lib/relative-time.ts'
import { LoadingLines, SectionError } from '../../pr-overview/components/parts.tsx'
import { useCurrentUser } from '../../session/queries.ts'
import { isSessionError } from '../../session/session-error.ts'
import { SessionProblem } from '../../session/sign-in-state.tsx'
import {
  type Badge,
  createdRows,
  filterRows,
  type InboxRow,
  type InboxTab,
  reviewRows,
  rowBadges,
  rowPath,
  voteSummary,
} from '../inbox.ts'
import { createdByMeQuery, type InboxList, toReviewQuery } from '../queries.ts'
import { AppLink } from './app-link.tsx'

export interface InboxOrganization {
  name: string
  /** The saved default project, or null. */
  project: string | null
}

/** Identifies the pull request on screen, highlighted in the list. */
export interface CurrentPullRequest {
  organization: string
  pullRequestId: number
}

// Remembered while the page lives: moving between pull requests keeps the list.
let rememberedTab: InboxTab = 'to-review'

/** The sidebar with the inbox of these organizations. */
export function InboxSidebar({
  organizations,
  linkOrganizations,
  current = null,
  quietProblems = false,
}: {
  organizations: readonly InboxOrganization[]
  /** Organization names link to their own inbox page (`/{org}`). */
  linkOrganizations: boolean
  current?: CurrentPullRequest | null
  /** The page itself explains a sign-in problem: the sidebar only notes it. */
  quietProblems?: boolean
}) {
  const t = useT()
  return (
    <SidebarLayout>
      {organizations.length > 0 ? (
        <Inbox
          organizations={organizations}
          linkOrganizations={linkOrganizations}
          current={current}
          quietProblems={quietProblems}
        />
      ) : (
        <p className="px-4 py-2 text-[13px] leading-relaxed text-muted">
          {t.inbox.noOrganizations}
        </p>
      )}
    </SidebarLayout>
  )
}

function Inbox({
  organizations,
  linkOrganizations,
  current,
  quietProblems,
}: {
  organizations: readonly InboxOrganization[]
  linkOrganizations: boolean
  current: CurrentPullRequest | null
  quietProblems: boolean
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [tab, setTabState] = useState<InboxTab>(rememberedTab)
  const setTab = (next: InboxTab) => {
    rememberedTab = next
    setTabState(next)
  }
  const searchId = useId()
  return (
    <section
      aria-label={t.inbox.label}
      className="flex min-h-0 flex-1 flex-col"
      data-testid="inbox"
    >
      <div className="shrink-0 space-y-2 px-3 pb-2">
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            {t.inbox.search}
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.inbox.search}
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-full rounded-[7px] border border-border bg-surface pr-2 pl-8 text-[13px] text-fg placeholder:text-muted hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none"
          />
        </div>
        <Segmented<InboxTab>
          label={t.inbox.tabsLabel}
          value={tab}
          onChange={setTab}
          choices={[
            { value: 'created', label: t.inbox.tabs.created, testId: 'inbox-tab-created' },
            { value: 'to-review', label: t.inbox.tabs.toReview, testId: 'inbox-tab-to-review' },
          ]}
          size="lg"
          stretch={true}
        />
      </div>
      <div className="azd-scrollbar relative min-h-0 flex-1 space-y-3 overflow-y-auto px-2 pb-3">
        {organizations.map((organization) => (
          <OrganizationInbox
            key={organization.name}
            organization={organization}
            query={query}
            tab={tab}
            linkName={linkOrganizations}
            current={current}
            quietProblems={quietProblems}
          />
        ))}
      </div>
    </section>
  )
}

function OrganizationInbox({
  organization,
  query,
  tab,
  linkName,
  current,
  quietProblems,
}: {
  organization: InboxOrganization
  query: string
  tab: InboxTab
  linkName: boolean
  current: CurrentPullRequest | null
  quietProblems: boolean
}) {
  const t = useT()
  const [project, setProject] = useState<string | null>(organization.project)
  const user = useCurrentUser(organization.name)
  const userId = user.data?.id
  const toReview = useQuery({
    ...toReviewQuery(organization.name, project, userId ?? ''),
    enabled: userId !== undefined,
  })
  const created = useQuery({
    ...createdByMeQuery(organization.name, project, userId ?? ''),
    enabled: userId !== undefined,
  })
  const headingId = useId()
  const projectId = useId()

  const rows = useMemo(
    () => ({
      'to-review': filterRows(reviewRows(organization.name, toReview.data?.items ?? []), query),
      created: filterRows(createdRows(organization.name, created.data?.items ?? []), query),
    }),
    [organization.name, toReview.data, created.data, query],
  )
  const capped = toReview.data?.capped === true || created.data?.capped === true
  const failed = new Set([
    ...(toReview.data?.failedProjects ?? []),
    ...(created.data?.failedProjects ?? []),
  ])
  const list: ListState = {
    query: tab === 'to-review' ? toReview : created,
    rows: rows[tab],
    pendingUser: user.isPending,
  }
  const count = list.query.data === undefined ? null : list.rows.length

  return (
    <section
      aria-labelledby={headingId}
      data-testid="inbox-organization"
      data-organization={organization.name}
    >
      <header className="flex min-w-0 items-center gap-1.5 px-2 pt-1 pb-1 text-xs">
        <h2 id={headingId} className="min-w-0 truncate font-medium text-muted">
          {linkName ? (
            <Link
              to="/$organization"
              params={{ organization: organization.name }}
              className="hover:text-fg hover:underline"
            >
              {organization.name}
            </Link>
          ) : (
            organization.name
          )}
        </h2>
        {count !== null && (
          <span className="tabular-nums text-muted" data-testid="inbox-count">
            {count}
          </span>
        )}
        {organization.project !== null ? (
          <>
            <label htmlFor={projectId} className="sr-only">
              {t.inbox.projectIn(organization.name)}
            </label>
            <select
              id={projectId}
              value={project ?? ''}
              onChange={(event) =>
                setProject(event.target.value === '' ? null : event.target.value)
              }
              className="ml-auto h-6 max-w-[9rem] min-w-0 truncate rounded-md border border-transparent bg-transparent px-1 text-xs text-muted hover:border-border hover:text-fg focus:border-[var(--azd-focus)] focus:outline-none"
            >
              <option value={organization.project}>{organization.project}</option>
              <option value="">{t.inbox.allProjects}</option>
            </select>
          </>
        ) : null}
      </header>
      {(capped || failed.size > 0) && (
        <p className="px-2 pb-1 text-xs text-muted">
          {capped && <span data-testid="inbox-capped">{t.inbox.capped}</span>}
          {capped && failed.size > 0 && ' · '}
          {failed.size > 0 && (
            <span title={[...failed].join(', ')}>{t.inbox.failedProjects(failed.size)}</span>
          )}
        </p>
      )}
      {user.isError && quietProblems ? (
        <p className="px-2 py-1 text-[13px] text-muted">{t.inbox.notSignedIn(organization.name)}</p>
      ) : user.isError ? (
        <div className="px-2 py-1">
          <SessionProblem
            variant="inline"
            error={user.error}
            organization={organization.name}
            onRetry={() => void user.refetch()}
          />
        </div>
      ) : (
        <div data-testid={`inbox-panel-${tab}`}>
          <ListBody
            state={list}
            kind={tab}
            empty={
              query.trim().length > 0
                ? t.inbox.empty.filtered
                : tab === 'to-review'
                  ? t.inbox.empty.toReview
                  : t.inbox.empty.created
            }
            current={current}
          />
        </div>
      )}
    </section>
  )
}

interface ListState {
  query: {
    data: InboxList<unknown> | undefined
    error: unknown
    isPending: boolean
    refetch(): unknown
  }
  rows: InboxRow[]
  pendingUser: boolean
}

function ListBody({
  state,
  kind,
  empty,
  current,
}: {
  state: ListState
  kind: InboxTab
  empty: string
  current: CurrentPullRequest | null
}) {
  const t = useT()
  if (state.query.data === undefined && (state.pendingUser || state.query.isPending)) {
    return (
      <div className="px-2 py-2">
        <LoadingLines label={t.inbox.loading} lines={3} />
      </div>
    )
  }
  if (state.query.data === undefined) {
    const error = state.query.error
    return (
      <div className="px-2 py-1">
        {isSessionError(error) || isAzureDevOpsError(error, 'unauthorized') ? (
          <SessionProblem
            variant="inline"
            error={error}
            organization={null}
            onRetry={() => void state.query.refetch()}
          />
        ) : (
          <SectionError
            what={t.inbox.loadFailed}
            error={error}
            onRetry={() => void state.query.refetch()}
          />
        )}
      </div>
    )
  }
  if (state.rows.length === 0) {
    return (
      <p className="px-2 py-2 text-[13px] text-muted" data-testid="inbox-empty">
        {empty}
      </p>
    )
  }
  return (
    <ul className="space-y-px">
      {state.rows.map((row) => (
        <InboxRowItem
          key={`${row.pullRequest.repository.id}/${row.pullRequest.pullRequestId}`}
          row={row}
          kind={kind}
          current={
            current !== null &&
            current.organization.toLowerCase() === row.organization.toLowerCase() &&
            current.pullRequestId === row.pullRequest.pullRequestId
          }
        />
      ))}
    </ul>
  )
}

const BADGE_TONE: Readonly<Record<Badge['tone'], string>> = {
  muted: 'text-muted',
  bad: 'text-danger',
  good: 'text-added',
  warn: 'text-warning',
}

export function PullRequestStateIcon({
  pullRequest,
  className = 'size-4',
}: {
  pullRequest: Pick<PullRequest, 'isDraft' | 'status'>
  className?: string
}) {
  if (pullRequest.isDraft) return <DraftPullRequestIcon className={`${className} text-muted`} />
  return <PullRequestIcon className={`${className} text-added`} />
}

function InboxRowItem({ row, kind, current }: { row: InboxRow; kind: InboxTab; current: boolean }) {
  const t = useT()
  const pr = row.pullRequest
  const badges = rowBadges(row)
  return (
    <li data-testid="inbox-row" data-id={pr.pullRequestId}>
      <AppLink
        href={rowPath(row)}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className="group flex min-w-0 items-start gap-2 rounded-[7px] px-2 py-1.5 hover:bg-hover aria-[current=page]:bg-[var(--azd-selected)] focus-visible:outline-offset-[-2px]"
      >
        <span className="mt-0.5">
          <PullRequestStateIcon pullRequest={pr} className="size-[15px]" />
          <span className="sr-only">{pr.isDraft ? t.inbox.state.draft : t.inbox.state.active}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className="min-w-0 flex-1 truncate text-[13px] text-fg group-aria-[current=page]:text-fg-strong"
              title={pr.title}
            >
              {pr.title}
            </span>
            <time
              dateTime={pr.creationDate}
              title={absoluteTime(pr.creationDate)}
              className="shrink-0 text-xs tabular-nums text-muted"
            >
              {shortRelativeTime(pr.creationDate)}
            </time>
          </span>
          <span className="flex min-w-0 items-baseline gap-1 text-xs text-muted">
            <span className="min-w-0 truncate">
              {pr.repository.name} <span className="tabular-nums">#{pr.pullRequestId}</span>
              {' · '}
              {kind === 'to-review' ? pr.author.displayName : voteSummary(pr)}
            </span>
          </span>
          {badges.length > 0 && (
            <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
              {badges.map((badge) => (
                <BadgeText key={badge.label} badge={badge} />
              ))}
            </span>
          )}
        </span>
      </AppLink>
    </li>
  )
}

function BadgeText({ badge }: { badge: Badge }): ReactNode {
  return (
    <span className={BADGE_TONE[badge.tone]} data-testid="inbox-badge">
      {badge.label}
    </span>
  )
}
