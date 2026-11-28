// Saving one file's resolution: one PATCH, sent once, never retried. Before it, the pull request
// and its conflicts are read again: nothing is written when new commits were pushed (the
// conflict's merge commits are not the pull request's any more), and replacing a resolution
// someone else saved meanwhile needs the user's confirmation.
import {
  type Conflict,
  type ConflictResolution,
  type IdentityRef,
  isAzureDevOpsError,
  type PullRequest,
} from '@azdiffs/azure-devops'

/** The calls the flow makes; injected so the guards can be tested without a network. */
export interface SaveCalls {
  pullRequest(): Promise<PullRequest>
  conflicts(): Promise<Conflict[]>
  resolve(resolution: ConflictResolution): Promise<Conflict>
}

export interface SaveInput {
  conflict: Conflict
  resolution: ConflictResolution
  /** The signed-in user's id: their own earlier resolution needs no confirmation. */
  currentUserId: string | null
  /** The user already confirmed replacing this resolution. */
  replaceConfirmed: boolean
}

export type SaveOutcome =
  | { kind: 'saved'; conflict: Conflict }
  /** New commits: the conflicts were recalculated. Nothing was sent. */
  | { kind: 'stale'; pullRequest: PullRequest; branch: string }
  /** Someone else resolved it since the page loaded. Nothing was sent. */
  | { kind: 'confirm-replace'; by: IdentityRef; date: string | null }
  /** The conflict is gone (resolved by a new push, or the pull request changed). */
  | { kind: 'gone' }
  /**
   * `sent`: the request left. `saved`: what reading the conflicts again showed afterwards
   * (false: verified not saved; null: could not tell).
   */
  | { kind: 'failed'; error: unknown; sent: boolean; saved: boolean | null }

const same = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.toLowerCase() === b.toLowerCase()

export async function runSave(calls: SaveCalls, input: SaveInput): Promise<SaveOutcome> {
  const { conflict } = input
  let pullRequest: PullRequest
  let current: Conflict[]
  try {
    ;[pullRequest, current] = await Promise.all([calls.pullRequest(), calls.conflicts()])
  } catch (error) {
    return { kind: 'failed', error, sent: false, saved: false }
  }
  if (!same(pullRequest.lastMergeSourceCommit, conflict.mergeSourceCommit)) {
    return { kind: 'stale', pullRequest, branch: pullRequest.sourceBranch }
  }
  if (!same(pullRequest.lastMergeTargetCommit, conflict.mergeTargetCommit)) {
    return { kind: 'stale', pullRequest, branch: pullRequest.targetBranch }
  }
  const latest = current.find((entry) => entry.conflictId === conflict.conflictId)
  if (latest === undefined) return { kind: 'gone' }
  const by = latest.resolvedBy
  const newlyResolvedByOther =
    latest.resolutionStatus === 'resolved' &&
    conflict.resolutionStatus !== 'resolved' &&
    by !== null &&
    !same(by.id, input.currentUserId)
  if (newlyResolvedByOther && !input.replaceConfirmed) {
    return { kind: 'confirm-replace', by, date: latest.resolvedDate }
  }
  try {
    return { kind: 'saved', conflict: await calls.resolve(input.resolution) }
  } catch (error) {
    // The answer may be unreadable (Azure DevOps sends some refusals without CORS headers):
    // read the conflict again to know whether the resolution landed.
    try {
      const after = (await calls.conflicts()).find(
        (entry) => entry.conflictId === conflict.conflictId,
      )
      if (after === undefined) return { kind: 'failed', error, sent: true, saved: null }
      if (latest.resolutionStatus !== 'resolved' && after.resolutionStatus === 'resolved') {
        return { kind: 'saved', conflict: after }
      }
      return {
        kind: 'failed',
        error,
        sent: true,
        saved: after.resolutionStatus === latest.resolutionStatus ? false : null,
      }
    } catch {
      return { kind: 'failed', error, sent: true, saved: null }
    }
  }
}

/** What a failed save tells the user. Their choices are always kept. */
export function failureText(
  outcome: Extract<SaveOutcome, { kind: 'failed' }>,
  context: { method: 'pat' | 'azure-cli' | null; describe(error: unknown): string },
): string {
  const kept = 'Your choices are kept.'
  // A write refused while reads work: Azure DevOps answers 401, often without CORS headers
  // (the browser then reports a network error). Either way the sign-in itself is fine.
  const refused = isAzureDevOpsError(outcome.error, 'unauthorized')
  if (refused || isAzureDevOpsError(outcome.error, 'network')) {
    if (!outcome.sent) return `Could not reach Azure DevOps; nothing was saved. ${kept}`
    if (outcome.saved === false || refused) {
      return context.method === 'pat'
        ? `Azure DevOps refused the save without saying why, and nothing was saved. Your token can read this pull request but probably cannot write: a Personal Access Token needs Code (Read & write). ${kept}`
        : `Azure DevOps refused the save without saying why, and nothing was saved. Your account may not be allowed to contribute to this pull request. ${kept}`
    }
    return `Could not reach Azure DevOps. The resolution may have been saved; the list was reloaded. ${kept}`
  }
  return context.describe(outcome.error).replace('Your text is kept', 'Your choices are kept')
}
