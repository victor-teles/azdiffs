// What a refused edit tells the reviewer, in the page's language (call while rendering).
import { isAzureDevOpsError } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'
import { describeWriteError } from '../pr-review/write-errors.ts'
import { isSessionError } from '../session/session-error.ts'
import type { CredentialMethod } from '../session/token-holder.ts'

interface Context {
  repository: string
  method: CredentialMethod | null
}

/** A pull request write (title, description, labels): as every other write words it. */
export function describeEditError(error: unknown, context: Context): string {
  const problem = describeWriteError(error, context)
  return problem.kind === 'sign-in' ? messages().merge.status.signInRejected : problem.message
}

/**
 * "This sign-in may not use work items": 403, 401 (a PAT without the Work Items scope;
 * work item calls keep the session) or a network failure (that 401 has no CORS headers).
 */
export function isWorkItemAccessError(error: unknown): boolean {
  return (
    isAzureDevOpsError(error, 'forbidden') ||
    isAzureDevOpsError(error, 'unauthorized') ||
    isAzureDevOpsError(error, 'network')
  )
}

/** A work item link or unlink that was refused. Never a sign-out: see `isWorkItemAccessError`. */
export function describeWorkItemWriteError(error: unknown, context: Context): string {
  const words = messages().overview.workItems
  if (isSessionError(error)) return messages().merge.status.signInRejected
  if (isWorkItemAccessError(error)) {
    return context.method === 'pat' ? words.writeNoAccessPat : words.writeNoAccess
  }
  return describeEditError(error, context)
}
