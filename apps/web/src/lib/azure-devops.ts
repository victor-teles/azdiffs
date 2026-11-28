import {
  type AzureDevOpsClient,
  createAzureDevOpsClient,
  isAzureDevOpsError,
} from '@azdiffs/azure-devops'
import { discardAuthorization, getAuthorization } from '../features/session/session.ts'
import { isSessionError } from '../features/session/session-error.ts'

/**
 * A REST client for an organization (null: account-level calls such as the profile).
 * Every request takes its header from the session; a rejected header is discarded so
 * the next attempt fetches a fresh one.
 *
 * `keepSessionOnUnauthorized`: for calls a valid sign-in may still be refused (the work
 * items batch with a PAT that lacks Work Items: Read answers 401). Their 401 says nothing
 * about the credential, so it is not discarded.
 */
export function clientFor(
  organization: string | null,
  options: { keepSessionOnUnauthorized?: boolean } = {},
): AzureDevOpsClient {
  return createAzureDevOpsClient({
    organization,
    getAuthorization: () => getAuthorization(organization),
    ...(options.keepSessionOnUnauthorized === true
      ? {}
      : {
          onUnauthorized: (authorization: string) =>
            discardAuthorization(organization, authorization),
        }),
  })
}

/**
 * TanStack Query retry policy for Azure DevOps reads. The transport already retries
 * throttling and network failures, and sign-in problems need the user. An
 * `unauthorized` answer is retried once, with the fresh credential the discard forces.
 */
export function retryAzureDevOps(failureCount: number, error: unknown): boolean {
  if (isSessionError(error)) return false
  if (isAzureDevOpsError(error)) return error.kind === 'unauthorized' && failureCount < 1
  return failureCount < 1
}
