import { useLocale } from '../../../i18n/index.ts'
import { SessionProblem } from '../../session/sign-in-state.tsx'
import type { ReviewController } from '../review-controller.tsx'

/** Why a write failed, next to the control that sent it. */
export function ProblemNote({
  review,
  errorKey,
  error,
  organization,
}: {
  review: ReviewController
  errorKey: string
  error: unknown
  organization: string
}) {
  // The message is worded while rendering: re-render when the language changes.
  useLocale()
  const problem = review.describe(error)
  if (problem.kind === 'sign-in') {
    // The text stays; after signing in again the reviewer sends it once more.
    return (
      <div data-testid="write-problem">
        <SessionProblem
          variant="inline"
          error={error}
          organization={organization}
          onRetry={() => review.clearError(errorKey)}
        />
      </div>
    )
  }
  return (
    <p role="alert" className="text-xs text-danger" data-testid="write-problem">
      {problem.message}
    </p>
  )
}
