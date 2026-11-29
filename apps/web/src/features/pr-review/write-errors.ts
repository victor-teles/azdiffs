// What a failed write tells the reviewer (in the page's language, so call it while
// rendering). The text they wrote is always kept.
import { isAzureDevOpsError } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'
import { isSessionError } from '../session/session-error.ts'
import type { CredentialMethod } from '../session/token-holder.ts'

export type WriteProblem =
  /** The sign-in ended: show the sign-in state (Plan 002). */
  { kind: 'sign-in' } | { kind: 'message'; message: string }

export function describeWriteError(
  error: unknown,
  context: { repository: string; method: CredentialMethod | null },
): WriteProblem {
  if (isSessionError(error) || isAzureDevOpsError(error, 'unauthorized')) return { kind: 'sign-in' }
  const words = messages().review.writeErrors
  if (isAzureDevOpsError(error, 'forbidden')) {
    const base = words.forbidden(context.repository)
    return {
      kind: 'message',
      message: context.method === 'pat' ? `${base} ${words.patHint}` : base,
    }
  }
  if (isAzureDevOpsError(error, 'rate-limited'))
    return { kind: 'message', message: words.throttled }
  if (isAzureDevOpsError(error, 'network')) return { kind: 'message', message: words.network }
  if (isAzureDevOpsError(error, 'not-found')) return { kind: 'message', message: words.notFound }
  const detail = error instanceof Error ? error.message : words.unknownError
  return { kind: 'message', message: words.refused(detail) }
}

/**
 * Why an image upload failed, as one sentence. Uploads keep the sign-in when refused, so a
 * 401 is a refusal here, and a refusal without CORS headers reaches the page as a network
 * failure (Plan 013): both name the missing permission.
 */
export function describeUploadError(
  error: unknown,
  context: { repository: string; method: CredentialMethod | null },
): string {
  const words = messages().review.writeErrors
  const hint = context.method === 'pat' ? ` ${words.patHint}` : ''
  if (isSessionError(error)) return words.signInEnded
  if (isAzureDevOpsError(error, 'unauthorized') || isAzureDevOpsError(error, 'forbidden'))
    return `${words.forbidden(context.repository)}${hint}`
  if (isAzureDevOpsError(error, 'network')) return `${words.uploadUnreachable}${hint}`
  if (isAzureDevOpsError(error, 'rate-limited')) return words.throttled
  if (isAzureDevOpsError(error, 'not-found')) return words.notFound
  const detail = error instanceof Error ? error.message : words.unknownError
  return words.refused(detail)
}
