// Which completion actions the Merge section offers for a pull request (pure). The state
// table in Plan 008 is its specification; merge.test.ts has one case per row. Azure DevOps
// decides permissions: actions are offered to anyone and refusals are reported.
import type { PullRequest } from '@azdiffs/azure-devops'
import type { Check } from '../pr-overview/checks.ts'

export type MergeAction =
  | 'resolve-conflicts'
  | 'complete'
  | 'set-auto-complete'
  | 'cancel-auto-complete'
  | 'abandon'
  | 'reactivate'

export interface MergeActions {
  primary: MergeAction | null
  secondary: MergeAction[]
  explanation?: string
}

export const MERGE_ACTION_LABELS: Readonly<Record<MergeAction, string>> = {
  'resolve-conflicts': 'Resolve conflicts',
  complete: 'Complete',
  'set-auto-complete': 'Set auto-complete',
  'cancel-auto-complete': 'Cancel auto-complete',
  abandon: 'Abandon',
  reactivate: 'Reactivate',
}

export interface MergeActionsInput {
  pullRequest: PullRequest
  checks: readonly Check[]
  /** The signed-in user's id in this organization, when known. */
  currentUserId: string | null
  /** Conflicted files, when the conflicts were read (Plan 013). */
  conflictCount?: number | null
}

const same = (a: string, b: string | null) => b !== null && a.toLowerCase() === b.toLowerCase()

/** Required checks that are not passed: failing, running or waiting. */
export function blockingNotPassed(checks: readonly Check[]): Check[] {
  return checks.filter((check) => check.blocking && check.state !== 'passed')
}

export function mergeActions({
  pullRequest,
  checks,
  currentUserId,
  conflictCount = null,
}: MergeActionsInput): MergeActions {
  if (pullRequest.status === 'completed') return { primary: null, secondary: [] }
  if (pullRequest.status === 'abandoned') return { primary: 'reactivate', secondary: [] }

  if (pullRequest.isDraft) {
    return {
      primary: null,
      secondary: ['abandon'],
      explanation: 'This is a draft. Publish it in Azure DevOps before completing it.',
    }
  }

  const setBy = pullRequest.autoCompleteSetBy
  if (setBy !== null) {
    const who = same(setBy.id, currentUserId)
      ? 'you'
      : setBy.displayName.length > 0
        ? setBy.displayName
        : 'someone else'
    return {
      primary: 'cancel-auto-complete',
      secondary: ['abandon'],
      explanation: `Auto-complete set by ${who}. It completes once every required check passes.`,
    }
  }

  if (pullRequest.mergeStatus === 'conflicts') {
    const target = pullRequest.targetBranch
    return {
      primary: 'resolve-conflicts',
      secondary: ['abandon'],
      explanation:
        conflictCount === null || conflictCount === 0
          ? `This pull request conflicts with ${target}.`
          : `${conflictCount} ${conflictCount === 1 ? 'file conflicts' : 'files conflict'} with ${target}.`,
    }
  }

  const blocking = blockingNotPassed(checks)
  if (blocking.length > 0) {
    const failing = blocking.filter((check) => check.state === 'failed').length
    const waiting = blocking.length - failing
    const parts = [
      failing > 0 ? `${failing} failing` : null,
      waiting > 0 ? `${waiting} not finished` : null,
    ].filter((part) => part !== null)
    return {
      primary: 'set-auto-complete',
      secondary: ['abandon'],
      explanation: `Required checks: ${parts.join(', ')}. Auto-complete merges once they pass.`,
    }
  }

  return { primary: 'complete', secondary: ['set-auto-complete', 'abandon'] }
}
