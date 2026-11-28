// What a pull request read while completing says about the completion (pure).
import type { MergeStatus, PullRequest } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'

/** How often to re-read the pull request while it completes, and for how long at most. */
export const COMPLETION_POLL_MS = 2_000
export const COMPLETION_POLL_LIMIT_MS = 120_000

export type CompletionOutcome =
  | { kind: 'merged' }
  | { kind: 'failed'; reason: string }
  | { kind: 'pending' }

type FailureKey = keyof ReturnType<typeof messages>['merge']['failures']

const FAILURE_KEYS: Partial<Readonly<Record<MergeStatus, FailureKey>>> = {
  conflicts: 'conflicts',
  failure: 'failure',
  rejectedByPolicy: 'rejectedByPolicy',
}

export function completionOutcome(pullRequest: PullRequest): CompletionOutcome {
  if (pullRequest.status === 'completed') return { kind: 'merged' }
  const failures = messages().merge.failures
  if (pullRequest.status === 'abandoned') {
    return { kind: 'failed', reason: failures.abandoned }
  }
  const key = FAILURE_KEYS[pullRequest.mergeStatus]
  if (key !== undefined) {
    const text = failures[key]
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
export function staleCommitMessage(): string {
  return messages().merge.staleCommit
}

/** The commit id as the dialog shows it. */
export function shortCommit(commitId: string): string {
  return commitId.slice(0, 7)
}
