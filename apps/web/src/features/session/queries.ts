import {
  type AuthenticatedUser,
  getAuthenticatedUser,
  getProfile,
  listOrganizations,
  type Profile,
} from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'

export const sessionKeys = {
  currentUser: (organization: string) =>
    ['session', 'current-user', organization.toLowerCase()] as const,
  profile: ['session', 'profile'] as const,
  organizations: (profileId: string) => ['session', 'organizations', profileId] as const,
}

/** The signed-in user as the organization sees them; cached for the session. */
export function useCurrentUser(organization: string) {
  return useQuery<AuthenticatedUser>({
    queryKey: sessionKeys.currentUser(organization),
    queryFn: ({ signal }) => getAuthenticatedUser(clientFor(organization), { signal }),
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryAzureDevOps,
  })
}

/** The account-level profile (display name across organizations). */
export function useProfile(enabled = true) {
  return useQuery<Profile>({
    queryKey: sessionKeys.profile,
    queryFn: ({ signal }) => getProfile(clientFor(null), { signal }),
    staleTime: Number.POSITIVE_INFINITY,
    retry: retryAzureDevOps,
    enabled,
  })
}

export function useOrganizations(profileId: string | undefined) {
  return useQuery<string[]>({
    queryKey: sessionKeys.organizations(profileId ?? ''),
    queryFn: ({ signal }) => listOrganizations(clientFor(null), profileId ?? '', { signal }),
    enabled: profileId !== undefined,
    staleTime: 5 * 60_000,
    retry: retryAzureDevOps,
  })
}
