// Which completion actions the Merge section offers for a pull request (pure). The state
// tables in Plan 008 and Plan 020 (draft and publish) are its specification; merge.test.ts
// has one case per row. Azure DevOps
// decides permissions: actions are offered to anyone and refusals are reported.
import type { PullRequest } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'
import type { Check } from '../pr-overview/checks.ts'

export type MergeAction =
  | 'resolve-conflicts'
  | 'complete'
  | 'set-auto-complete'
  | 'cancel-auto-complete'
  | 'abandon'
  | 'reactivate'
  | 'publish'
  | 'mark-draft'

export interface MergeActions {
  primary: MergeAction | null
  secondary: MergeAction[]
  explanation?: string
}

/** The button or menu label of an action, in the page's language. */
export function mergeActionLabel(action: MergeAction): string {
  return messages().merge.actions[action]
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
  const words = messages().merge.explanations
  if (pullRequest.status === 'completed') return { primary: null, secondary: [] }
  if (pullRequest.status === 'abandoned') return { primary: 'reactivate', secondary: [] }

  if (pullRequest.isDraft) {
    return { primary: 'publish', secondary: ['abandon'], explanation: words.draft }
  }

  const setBy = pullRequest.autoCompleteSetBy
  if (setBy !== null) {
    const who = same(setBy.id, currentUserId)
      ? words.you
      : setBy.displayName.length > 0
        ? setBy.displayName
        : words.someoneElse
    // Never "Mark as draft" here: auto-complete would be left set on a draft.
    return {
      primary: 'cancel-auto-complete',
      secondary: ['abandon'],
      explanation: words.autoCompleteSetBy(who),
    }
  }

  if (pullRequest.mergeStatus === 'conflicts') {
    const target = pullRequest.targetBranch
    return {
      primary: 'resolve-conflicts',
      secondary: ['mark-draft', 'abandon'],
      explanation:
        conflictCount === null || conflictCount === 0
          ? words.conflicts(target)
          : words.filesConflict(conflictCount, target),
    }
  }

  const blocking = blockingNotPassed(checks)
  if (blocking.length > 0) {
    const failing = blocking.filter((check) => check.state === 'failed').length
    const waiting = blocking.length - failing
    return {
      primary: 'set-auto-complete',
      secondary: ['mark-draft', 'abandon'],
      explanation: words.requiredChecks(failing, waiting),
    }
  }

  return { primary: 'complete', secondary: ['set-auto-complete', 'mark-draft', 'abandon'] }
}
