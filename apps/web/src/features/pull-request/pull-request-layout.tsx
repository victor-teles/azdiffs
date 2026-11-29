// The pull request pages: the sign-in gate, the pull request read, the merge controller and
// the diff worker pool, shared by the Overview (overview mode) and the Files and commit
// diffs (review mode). Each page draws its own frame: an inbox sidebar for the Overview, the
// review sidebar for diffs, and the top bar below.
import {
  attachmentFetchUrl,
  getAttachmentBytes,
  isAzureDevOpsError,
  type PullRequest,
  pullRequestWebUrl,
  stayInAzureDevOps,
} from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import { RoutePending } from '../../app/route-error.tsx'
import { AppFrame, BreadcrumbSeparator, Breadcrumbs, PageMessage } from '../../app/shell.tsx'
import { ExternalLink } from '../../components/external-link.tsx'
import { type MarkdownImageSource, MarkdownImagesProvider } from '../../components/markdown.tsx'
import { IconLink } from '../../components/ui/controls.tsx'
import { ExternalIcon } from '../../components/ui/icons.tsx'
import { messages, useT } from '../../i18n/index.ts'
import { clientFor } from '../../lib/azure-devops.ts'
import { DiffsWorkerPool } from '../../lib/diffs/worker-pool.tsx'
import { InboxSidebar } from '../inbox/components/inbox.tsx'
import { QuickSwitcherButton } from '../inbox/components/quick-switcher.tsx'
import { savedSettingsQuery } from '../inbox/queries.ts'
import { findSavedOrganization } from '../inbox/saved-settings.ts'
import { useCommits } from '../pr-commits/queries.ts'
import { conflictProgress, useConflicts } from '../pr-conflicts/queries.ts'
import { isTypingTarget } from '../pr-files/keyboard.ts'
import { type FilesScope, useChangeSet, useIterations } from '../pr-files/queries.ts'
import { MergeButton, MergeProvider } from '../pr-merge/components/merge-controls.tsx'
import { type OverviewScope, useChecks, useWorkItems } from '../pr-overview/queries.ts'
import { VoteControl } from '../pr-review/components/vote-control.tsx'
import { detectImageType, IMAGE_MIME } from '../pr-review/images.ts'
import { useCurrentUser } from '../session/queries.ts'
import { SessionProblem } from '../session/sign-in-state.tsx'
import { PullRequestLink, type PullRequestPage, usePullRequestNavigate } from './links.tsx'
import { type PullRequestLocation, usePullRequest } from './queries.ts'
import { StatusGlyph } from './status-glyph.tsx'

export interface PullRequestPageContext {
  location: PullRequestLocation
  shortForm: boolean
  pullRequest: PullRequest
  scope: OverviewScope
  counts: TabCounts
}

const PageContext = createContext<PullRequestPageContext | null>(null)

/** The pull request on screen; only inside `PullRequestLayout` once it loaded. */
export function usePullRequestPage(): PullRequestPageContext {
  const value = useContext(PageContext)
  if (value === null) throw new Error('usePullRequestPage outside a pull request page')
  return value
}

export function PullRequestLayout({
  location,
  shortForm,
  children,
}: {
  location: PullRequestLocation
  /** The route is the project-less form `/{org}/_git/{repo}/pullrequest/{id}`. */
  shortForm: boolean
  children: ReactNode
}) {
  return (
    <DiffsWorkerPool>
      <PullRequestGate location={location} shortForm={shortForm}>
        {children}
      </PullRequestGate>
    </DiffsWorkerPool>
  )
}

/** A frame for the states before the pull request is on screen (loading, problems). */
function GateFrame({ location, children }: { location: PullRequestLocation; children: ReactNode }) {
  const t = useT()
  return (
    <AppFrame
      sidebarLabel={t.inbox.label}
      sidebar={<PullRequestInboxSidebar location={location} quietProblems={true} />}
      topBar={
        <>
          <Breadcrumbs>
            <span className="truncate text-muted">{location.repository}</span>
            <BreadcrumbSeparator />
            <span className="text-fg tabular-nums">#{location.pullRequestId}</span>
          </Breadcrumbs>
          <div className="ml-auto flex items-center gap-2">
            <QuickSwitcherButton />
          </div>
        </>
      }
    >
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </AppFrame>
  )
}

/** The inbox of the pull request's organization, with this pull request highlighted. */
export function PullRequestInboxSidebar({
  location,
  quietProblems = false,
}: {
  location: PullRequestLocation
  quietProblems?: boolean
}) {
  const saved = useQuery(savedSettingsQuery())
  const entry = findSavedOrganization(saved.data, location.organization)
  const organizations = saved.isPending
    ? []
    : [{ name: entry?.name ?? location.organization, project: entry?.project ?? null }]
  return (
    <InboxSidebar
      organizations={organizations}
      linkOrganizations={true}
      current={{ organization: location.organization, pullRequestId: location.pullRequestId }}
      quietProblems={quietProblems}
    />
  )
}

function PullRequestGate({
  location,
  shortForm,
  children,
}: {
  location: PullRequestLocation
  shortForm: boolean
  children: ReactNode
}) {
  const user = useCurrentUser(location.organization)
  if (user.isPending) {
    return (
      <GateFrame location={location}>
        <RoutePending />
      </GateFrame>
    )
  }
  if (user.isError) {
    return (
      <GateFrame location={location}>
        <SessionProblem
          error={user.error}
          organization={location.organization}
          onRetry={() => void user.refetch()}
        />
      </GateFrame>
    )
  }
  // The pull request is read once the organization knows the user (not before).
  return (
    <PullRequestLoader location={location} shortForm={shortForm}>
      {children}
    </PullRequestLoader>
  )
}

function PullRequestLoader({
  location,
  shortForm,
  children,
}: {
  location: PullRequestLocation
  shortForm: boolean
  children: ReactNode
}) {
  const t = useT()
  const query = usePullRequest(location)
  if (query.isPending) {
    return (
      <GateFrame location={location}>
        <RoutePending />
      </GateFrame>
    )
  }
  // A failed background refresh keeps the page: the tabs show their own sign-in states.
  if (query.data === undefined) {
    if (isAzureDevOpsError(query.error, 'not-found')) {
      return (
        <GateFrame location={location}>
          <PageMessage title={t.pullRequest.notFound.title}>
            <p>
              {t.pullRequest.notFound.text(
                location.organization,
                location.project,
                location.pullRequestId,
              )}
            </p>
            <ExternalLink href={stayInAzureDevOps(pullRequestWebUrl(location))}>
              {t.pullRequest.openInAzureDevOps}
            </ExternalLink>
          </PageMessage>
        </GateFrame>
      )
    }
    return (
      <GateFrame location={location}>
        <SessionProblem
          error={query.error}
          organization={location.organization}
          onRetry={() => void query.refetch()}
        />
      </GateFrame>
    )
  }
  return (
    <PullRequestPages location={location} shortForm={shortForm} pullRequest={query.data}>
      {children}
    </PullRequestPages>
  )
}

function PullRequestPages({
  location,
  shortForm,
  pullRequest,
  children,
}: {
  location: PullRequestLocation
  shortForm: boolean
  pullRequest: PullRequest
  children: ReactNode
}) {
  const scope = useMemo<OverviewScope>(
    () => ({
      organization: location.organization,
      project: location.project,
      projectId: pullRequest.repository.projectId,
      repositoryId: pullRequest.repository.id,
      pullRequestId: location.pullRequestId,
    }),
    [
      location.organization,
      location.project,
      location.pullRequestId,
      pullRequest.repository.id,
      pullRequest.repository.projectId,
    ],
  )
  const counts = useTabCounts(scope, pullRequest)
  const go = usePullRequestNavigate(location, shortForm)
  const checks = useChecks(scope)
  const workItems = useWorkItems(scope)
  useTabShortcuts(location, shortForm)
  const value = useMemo(
    () => ({ location, shortForm, pullRequest, scope, counts }),
    [location, shortForm, pullRequest, scope, counts],
  )
  const images = useMemo(() => attachmentImages(location.organization), [location.organization])
  return (
    <PageContext.Provider value={value}>
      <MarkdownImagesProvider source={images}>
        <MergeProvider
          key={`${pullRequest.repository.id}:${pullRequest.pullRequestId}`}
          location={location}
          scope={scope}
          pullRequest={pullRequest}
          checks={checks.checks}
          checksPending={checks.pending}
          evaluations={checks.evaluations}
          hasWorkItems={(workItems.data?.ids.length ?? 0) > 0}
          conflicts={counts.conflicts}
          onResolveConflicts={() => go({ tab: 'conflicts' })}
        >
          {children}
        </MergeProvider>
      </MarkdownImagesProvider>
    </PageContext.Provider>
  )
}

/**
 * Inline images on pull request pages (Plan 017): only this organization's pull request
 * attachments, read with the reviewer's credential, and only bytes that are PNG, JPEG, GIF
 * or WebP become a Blob (an SVG could carry script). Every other image stays a link.
 */
function attachmentImages(organization: string): MarkdownImageSource {
  return {
    resolve: (src) => attachmentFetchUrl(src, organization),
    load: async (url) => {
      // An image the credential may not read says nothing about the sign-in.
      const client = clientFor(organization, { keepSessionOnUnauthorized: true })
      const bytes = new Uint8Array(await getAttachmentBytes(client, url))
      const type = detectImageType(bytes)
      return type === null ? null : new Blob([bytes], { type: IMAGE_MIME[type] })
    },
  }
}

/** "Fixture Project/fixture-repo" (the project is left out when it repeats the repository). */
export function repositoryLabel(pullRequest: PullRequest): string {
  const { projectName, name } = pullRequest.repository
  return projectName === name ? name : `${projectName}/${name}`
}

/**
 * The pull request's top bar. Left: where you are (repository, then `#id`, or in review mode
 * the title and line counts). Right: `tools` (review mode), quick switcher, Azure DevOps,
 * vote and merge.
 */
export function PullRequestTopBar({
  mode,
  lead,
  title,
  tools,
  merge = true,
}: {
  mode: 'overview' | 'review'
  /** Before the breadcrumb (the review sidebar toggle). */
  lead?: ReactNode
  /** Review mode: after the title (`+a −d`). */
  title?: ReactNode
  tools?: ReactNode
  /** False on the Conflicts page, where the merge control would only point to itself. */
  merge?: boolean
}) {
  const t = useT()
  const { location, shortForm, pullRequest } = usePullRequestPage()
  return (
    <>
      {lead}
      <Breadcrumbs>
        <span
          className={`truncate text-muted ${mode === 'review' ? 'max-w-[11rem] shrink-0 max-[1100px]:hidden' : ''}`}
          title={`${location.organization} / ${repositoryLabel(pullRequest)}`}
        >
          {repositoryLabel(pullRequest)}
        </span>
        <span className={mode === 'review' ? 'max-[1100px]:hidden' : ''}>
          <BreadcrumbSeparator />
        </span>
        {mode === 'overview' ? (
          <span className="flex shrink-0 items-center gap-1.5 text-fg">
            <PullRequestStatusIcon pullRequest={pullRequest} />
            <span className="tabular-nums">#{pullRequest.pullRequestId}</span>
          </span>
        ) : (
          <span className="flex min-w-[8rem] items-center gap-1.5">
            <PullRequestStatusIcon pullRequest={pullRequest} />
            <PullRequestLink
              location={location}
              shortForm={shortForm}
              page={{ tab: 'overview' }}
              className="min-w-0 truncate font-medium text-fg hover:underline"
            >
              <h1 className="inline" title={pullRequest.title}>
                {pullRequest.title}{' '}
                <span className="font-normal text-muted tabular-nums">
                  #{pullRequest.pullRequestId}
                </span>
              </h1>
            </PullRequestLink>
            {title}
          </span>
        )}
      </Breadcrumbs>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {tools}
        <QuickSwitcherButton />
        <IconLink
          href={stayInAzureDevOps(pullRequestWebUrl(location))}
          label={t.pullRequest.openInAzureDevOps}
          framed={true}
        >
          <ExternalIcon />
        </IconLink>
        {pullRequest.status === 'active' && (
          <VoteControl location={location} pullRequest={pullRequest} />
        )}
        {merge && <MergeButton showNotice={mode === 'review'} />}
      </div>
    </>
  )
}

function PullRequestStatusIcon({ pullRequest }: { pullRequest: PullRequest }) {
  const t = useT()
  const status = statusOf(pullRequest)
  const label = t.pullRequest.status[status]
  return (
    <span title={label} className={STATUS_TONE[status]}>
      <StatusGlyph status={status} />
      <span className="sr-only">{label}</span>
    </span>
  )
}

export type PullRequestState = 'active' | 'draft' | 'completed' | 'abandoned'

export function statusOf(pullRequest: PullRequest): PullRequestState {
  if (pullRequest.status === 'active') return pullRequest.isDraft ? 'draft' : 'active'
  if (pullRequest.status === 'completed') return 'completed'
  if (pullRequest.status === 'abandoned') return 'abandoned'
  return 'active'
}

/** The state's word in the page's language (read while rendering, from a component calling `useT`). */
export function statusLabel(state: PullRequestState): string {
  return messages().pullRequest.status[state]
}

/**
 * The state's word in the page's language, looked up when read. Prefer `statusLabel` or
 * `t.pullRequest.status`; kept for existing callers.
 */
export const STATUS_LABELS: Readonly<Record<PullRequestState, string>> = {
  get active() {
    return statusLabel('active')
  },
  get draft() {
    return statusLabel('draft')
  },
  get completed() {
    return statusLabel('completed')
  },
  get abandoned() {
    return statusLabel('abandoned')
  },
}

export const STATUS_TONE: Readonly<Record<PullRequestState, string>> = {
  active: 'text-added',
  draft: 'text-muted',
  completed: 'text-renamed',
  abandoned: 'text-deleted',
}

export interface TabCounts {
  files: string | null
  commits: string | null
  /** While the pull request is active and has conflicts (null otherwise or while loading). */
  conflicts: ConflictCounts | null
}

export interface ConflictCounts {
  total: number
  unresolved: number
  /** Some conflict carries a saved resolution (completion offers only types that keep it). */
  anyResolved: boolean
}

/**
 * Files changed (the latest iteration against the merge base, the same query the Files
 * tab uses) and commits loaded so far ("50+" while more pages exist).
 */
function useTabCounts(scope: FilesScope, pullRequest: PullRequest): TabCounts {
  const iterations = useIterations(pullRequest.supportsIterations ? scope : null)
  const latest = iterations.data?.at(-1)
  const comparison = useMemo(
    () => (latest === undefined ? null : { iteration: latest, since: null }),
    [latest],
  )
  const changeSet = useChangeSet(pullRequest.supportsIterations ? scope : null, comparison)
  const commits = useCommits(scope)
  const conflictList = useConflicts(scope, pullRequest)
  const conflictData = conflictList.data
  const progress =
    conflictData === undefined || conflictData.length === 0 || pullRequest.status !== 'active'
      ? null
      : conflictProgress(conflictData)
  const conflictTotal = progress?.total ?? null
  const conflictUnresolved = progress?.unresolved ?? null
  const conflictAnyResolved = progress?.anyResolved ?? false
  const conflicts = useMemo<ConflictCounts | null>(
    () =>
      conflictTotal === null || conflictUnresolved === null
        ? null
        : {
            total: conflictTotal,
            unresolved: conflictUnresolved,
            anyResolved: conflictAnyResolved,
          },
    [conflictTotal, conflictUnresolved, conflictAnyResolved],
  )
  const loaded = commits.data?.pages.reduce((sum, page) => sum + page.commits.length, 0)
  const files =
    changeSet.data !== undefined
      ? String(changeSet.data.files.length)
      : iterations.data?.length === 0
        ? '0'
        : null
  const commitCount = loaded === undefined ? null : `${loaded}${commits.hasNextPage ? '+' : ''}`
  return useMemo(
    () => ({ files, commits: commitCount, conflicts }),
    [files, commitCount, conflicts],
  )
}

const SEQUENCE_TIMEOUT_MS = 1500
const TAB_KEYS: Readonly<Record<string, PullRequestPage>> = {
  o: { tab: 'overview' },
  f: { tab: 'files' },
  c: { tab: 'commits' },
  x: { tab: 'conflicts' },
}

/**
 * `g o`, `g f`, `g c`, `g x` switch pages. Listens in the capture phase so the second key never
 * reaches a page's own single-key shortcut (`c` comments in the Files view).
 */
function useTabShortcuts(location: PullRequestLocation, shortForm: boolean): void {
  const go = usePullRequestNavigate(location, shortForm)
  useEffect(() => {
    let pending: number | null = null
    const clear = () => {
      if (pending !== null) window.clearTimeout(pending)
      pending = null
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event)) {
        clear()
        return
      }
      if (pending !== null) {
        const page = TAB_KEYS[event.key]
        clear()
        if (page === undefined) return
        event.preventDefault()
        event.stopPropagation()
        go(page)
        return
      }
      if (event.key === 'g' && !event.repeat) {
        event.preventDefault()
        pending = window.setTimeout(clear, SEQUENCE_TIMEOUT_MS)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      clear()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [go])
}
