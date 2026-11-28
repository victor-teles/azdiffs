// The inbox's reads: saved settings, and per organization "To review" (the terminal
// picker's queue) and "Created by me". The query options are shared by the inbox and the
// quick switcher, so both read one cache.
import {
  type AuthenticatedUser,
  getAuthenticatedUser,
  listPullRequestsByCreator,
  listPullRequestsForReviewer,
  type PullRequest,
  type ReviewerListResult,
  type ReviewQueueEntry,
  toCreatedByMe,
  toReviewQueue,
} from '@azdiffs/azure-devops'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'
import { sessionKeys } from '../session/queries.ts'
import {
  accountLevelCallsAllowed,
  fetchSavedSettings,
  type SavedSettings,
} from './saved-settings.ts'

/** Lists refresh on focus and every 2 minutes while the page is visible. */
export const INBOX_REFRESH_MS = 120_000

export interface InboxList<T> {
  items: T[]
  scope: ReviewerListResult['scope']
  capped: boolean
  failedProjects: string[]
}

export const inboxKeys = {
  settings: ['inbox', 'settings'] as const,
  list: (
    kind: 'to-review' | 'created',
    organization: string,
    project: string | null,
    userId: string,
  ) => ['inbox', kind, organization.toLowerCase(), project ?? '*', userId.toLowerCase()] as const,
}

export function savedSettingsQuery() {
  return queryOptions<SavedSettings>({
    queryKey: inboxKeys.settings,
    queryFn: () => fetchSavedSettings(),
    staleTime: 60_000,
    retry: false,
  })
}

/**
 * The same query as `useCurrentUser` (same key), for `useQueries`. No abort signal, like
 * the lists: closing the quick switcher at once must not cancel the sign-in lookup.
 */
export function currentUserQuery(organization: string) {
  return queryOptions<AuthenticatedUser>({
    queryKey: sessionKeys.currentUser(organization),
    queryFn: () => getAuthenticatedUser(clientFor(organization)),
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryAzureDevOps,
  })
}

const refresh = {
  staleTime: 30_000,
  refetchOnWindowFocus: 'always',
  refetchInterval: INBOX_REFRESH_MS,
  refetchIntervalInBackground: false,
  retry: retryAzureDevOps,
} as const

function summary<T>(result: ReviewerListResult, items: T[]): InboxList<T> {
  return {
    items,
    scope: result.scope,
    capped: result.capped,
    failedProjects: result.failedProjects,
  }
}

export function toReviewQuery(organization: string, project: string | null, userId: string) {
  return queryOptions<InboxList<ReviewQueueEntry>>({
    queryKey: inboxKeys.list('to-review', organization, project, userId),
    // No abort signal: closing the quick switcher or leaving the page lets a running list
    // finish into the cache instead of throwing it away.
    queryFn: async () => {
      const result = await listPullRequestsForReviewer(clientFor(organization), userId, {
        project,
      })
      return summary(result, toReviewQueue(result.pullRequests, userId))
    },
    ...refresh,
  })
}

export function createdByMeQuery(organization: string, project: string | null, userId: string) {
  return queryOptions<InboxList<PullRequest>>({
    queryKey: inboxKeys.list('created', organization, project, userId),
    queryFn: async () => {
      const result = await listPullRequestsByCreator(clientFor(organization), userId, {
        project,
      })
      return summary(result, toCreatedByMe(result.pullRequests, userId))
    },
    ...refresh,
  })
}

/**
 * Account-level calls (profile, organizations) wait for the saved settings and are skipped
 * when only PAT organizations are saved. Unreadable settings keep the old behavior.
 */
export function useAccountLevelCalls(): boolean {
  const settings = useQuery(savedSettingsQuery())
  if (settings.isPending) return false
  if (settings.data === undefined) return true
  return accountLevelCallsAllowed(settings.data)
}
