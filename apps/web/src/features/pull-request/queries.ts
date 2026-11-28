import { getPullRequest, type PullRequest } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'

export interface PullRequestLocation {
  /** Decoded names, as they appear in Azure DevOps. */
  organization: string
  project: string
  repository: string
  pullRequestId: number
}

export const pullRequestKeys = {
  detail: (location: PullRequestLocation) =>
    [
      'pull-request',
      location.organization.toLowerCase(),
      location.project,
      location.pullRequestId,
    ] as const,
}

/** Pull request refresh while the tab is visible (status, votes, merge state change elsewhere). */
export const PULL_REQUEST_REFRESH_MS = 60_000

export function usePullRequest(location: PullRequestLocation) {
  return useQuery<PullRequest>({
    queryKey: pullRequestKeys.detail(location),
    queryFn: ({ signal }) =>
      getPullRequest(clientFor(location.organization), {
        project: location.project,
        pullRequestId: location.pullRequestId,
        signal,
      }),
    refetchOnWindowFocus: 'always',
    refetchInterval: PULL_REQUEST_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: retryAzureDevOps,
  })
}
