// Links between a pull request's tabs, for both route forms (with and without the project).
import { Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useCallback } from 'react'
import type { PullRequestLocation } from './queries.ts'

export type PullRequestPage =
  | { tab: 'overview' }
  /** The Overview's Discussion section (`?section=discussion`). */
  | { tab: 'discussion' }
  | { tab: 'files' }
  | { tab: 'commits' }
  | { tab: 'commit'; commitId: string }
  /** The Conflicts tab, optionally on one file (`?file=/path`). */
  | { tab: 'conflicts'; file?: string }
  /** The Files tab with the sidebar on its Commits panel (`?panel=commits`). */
  | { tab: 'files-commits' }
  /** The Files tab with the review guide in its sidebar (`?panel=guide`). */
  | { tab: 'files-guide' }
  /** The Files tab comparing the latest update with an earlier one (`?since=3`). */
  | { tab: 'files-since'; since: number }

const LONG = '/$organization/$project/_git/$repository/pullrequest/$pullRequestId' as const
const SHORT = '/$organization/_git/$repository/pullrequest/$pullRequestId' as const

const PATHS = {
  long: {
    overview: LONG,
    discussion: LONG,
    files: `${LONG}/files`,
    commits: `${LONG}/commits`,
    commit: `${LONG}/commits/$commitId`,
    conflicts: `${LONG}/conflicts`,
    'files-commits': `${LONG}/files`,
    'files-guide': `${LONG}/files`,
    'files-since': `${LONG}/files`,
  },
  short: {
    overview: SHORT,
    discussion: SHORT,
    files: `${SHORT}/files`,
    commits: `${SHORT}/commits`,
    commit: `${SHORT}/commits/$commitId`,
    conflicts: `${SHORT}/conflicts`,
    'files-commits': `${SHORT}/files`,
    'files-guide': `${SHORT}/files`,
    'files-since': `${SHORT}/files`,
  },
} as const

function searchOf(page: PullRequestPage): Record<string, string | number> {
  if (page.tab === 'discussion') return { section: 'discussion' }
  if (page.tab === 'files-commits') return { panel: 'commits' }
  if (page.tab === 'files-guide') return { panel: 'guide' }
  if (page.tab === 'files-since') return { since: page.since }
  if (page.tab === 'conflicts' && page.file !== undefined) return { file: page.file }
  return {}
}

function target(location: PullRequestLocation, shortForm: boolean, page: PullRequestPage) {
  const form = shortForm ? PATHS.short : PATHS.long
  const params = {
    organization: location.organization,
    project: location.project,
    repository: location.repository,
    pullRequestId: location.pullRequestId,
    ...(page.tab === 'commit' ? { commitId: page.commitId } : {}),
  }
  // The params object fits every form (the short form ignores `project`).
  return {
    to: form[page.tab],
    params: params as never,
    search: searchOf(page) as never,
  }
}

export function PullRequestLink({
  location,
  shortForm,
  page,
  className,
  children,
  activeExact = false,
  keepSearch = false,
  onClick,
  testId,
  current,
  title,
}: {
  location: PullRequestLocation
  shortForm: boolean
  page: PullRequestPage
  className?: string
  children: ReactNode
  /** Marks the link `aria-current="page"` only on exactly its page (the Overview's index). */
  activeExact?: boolean
  /** Keep the current search (the Files tab's `?since=`). */
  keepSearch?: boolean
  onClick?: () => void
  testId?: string
  /** Decides `aria-current="page"` instead of the router's own matching. */
  current?: boolean
  title?: string
}) {
  const { to, params, search } = target(location, shortForm, page)
  return (
    <Link
      to={to}
      params={params}
      search={keepSearch ? (previous: unknown) => previous as never : search}
      {...(className === undefined ? {} : { className })}
      {...(onClick === undefined ? {} : { onClick })}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
      {...(title === undefined ? {} : { title })}
      {...(current === undefined
        ? {
            activeOptions: { exact: activeExact, includeSearch: false },
            activeProps: { 'aria-current': 'page' as const },
          }
        : {
            activeOptions: { exact: true },
            ...(current ? { 'aria-current': 'page' as const } : {}),
          })}
    >
      {children}
    </Link>
  )
}

/** Navigates to a page of the pull request (keyboard shortcuts). */
export function usePullRequestNavigate(location: PullRequestLocation, shortForm: boolean) {
  const navigate = useNavigate()
  const { organization, project, repository, pullRequestId } = location
  return useCallback(
    (page: PullRequestPage) => {
      const { to, params, search } = target(
        { organization, project, repository, pullRequestId },
        shortForm,
        page,
      )
      void navigate({ to, params, search })
    },
    [navigate, organization, project, repository, pullRequestId, shortForm],
  )
}
