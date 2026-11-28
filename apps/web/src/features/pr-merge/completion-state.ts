// What a pull request read while completing says about the completion (pure).
import type { MergeStatus, PullRequest } from '@azdiffs/azure-devops'

/** How often to re-read the pull request while it completes, and for how long at most. */
export const COMPLETION_POLL_MS = 2_000
export const COMPLETION_POLL_LIMIT_MS = 120_000

export type CompletionOutcome =
  | { kind: 'merged' }
  | { kind: 'failed'; reason: string }
  | { kind: 'pending' }

const FAILURE_TEXT: Partial<Readonly<Record<MergeStatus, string>>> = {
  conflicts: 'The merge has conflicts with the target branch.',
  failure: 'Azure DevOps could not merge the pull request.',
  rejectedByPolicy: 'A branch policy rejected the merge.',
}

export function completionOutcome(pullRequest: PullRequest): CompletionOutcome {
  if (pullRequest.status === 'completed') return { kind: 'merged' }
  if (pullRequest.status === 'abandoned') {
    return { kind: 'failed', reason: 'The pull request was abandoned.' }
  }
  const text = FAILURE_TEXT[pullRequest.mergeStatus]
  if (text !== undefined) {
    return {
      kind: 'failed',
      reason:
        pullRequest.mergeFailureMessage === null
          ? text
          : `${text} ${pullRequest.mergeFailureMessage}`,
    }
  }
  return { kind: 'pending' }
}

/** The message after Azure DevOps refused a completion because the source branch moved. */
export const STALE_COMMIT_MESSAGE = 'New changes were pushed. Review them, then complete.'

/** The commit id as the dialog shows it. */
export function shortCommit(commitId: string): string {
  return commitId.slice(0, 7)
}
