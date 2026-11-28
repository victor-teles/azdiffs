// What a failed write tells the reviewer. The text they wrote is always kept.
import { isAzureDevOpsError } from '@azdiffs/azure-devops'
import { isSessionError } from '../session/session-error.ts'
import type { CredentialMethod } from '../session/token-holder.ts'

export type WriteProblem =
  /** The sign-in ended: show the sign-in state (Plan 002). */
  { kind: 'sign-in' } | { kind: 'message'; message: string }

export const PAT_WRITE_HINT = 'Your token may be missing Code: Read & write.'

export function describeWriteError(
  error: unknown,
  context: { repository: string; method: CredentialMethod | null },
): WriteProblem {
  if (isSessionError(error) || isAzureDevOpsError(error, 'unauthorized')) return { kind: 'sign-in' }
  if (isAzureDevOpsError(error, 'forbidden')) {
    const base = `Your account does not have permission to do this in ${context.repository}.`
    return {
      kind: 'message',
      message: context.method === 'pat' ? `${base} ${PAT_WRITE_HINT}` : base,
    }
  }
  if (isAzureDevOpsError(error, 'rate-limited')) {
    return {
      kind: 'message',
      message: 'Azure DevOps is throttling requests. Your text is kept; try again in a moment.',
    }
  }
  if (isAzureDevOpsError(error, 'network')) {
    return {
      kind: 'message',
      message: 'Could not reach Azure DevOps. Your text is kept; try again.',
    }
  }
  if (isAzureDevOpsError(error, 'not-found')) {
    return {
      kind: 'message',
      message:
        'Azure DevOps no longer has this (it may have been deleted). Reload to see the latest.',
    }
  }
  const detail = error instanceof Error ? error.message : 'Unknown error'
  return { kind: 'message', message: `Azure DevOps refused this: ${detail}` }
}
