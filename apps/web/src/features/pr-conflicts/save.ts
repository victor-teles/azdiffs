// Saving one file's resolution: one PATCH, sent once, never retried. Before it, the pull request
// and its conflicts are read again: nothing is written when new commits were pushed (the
// conflict's merge commits are not the pull request's any more), and replacing a resolution
// someone else saved meanwhile needs the user's confirmation.
import type { Conflict, ConflictResolution, IdentityRef, PullRequest } from '@azdiffs/azure-devops'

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
  /** `sent`: the request left, so the resolution may have been saved. */
  | { kind: 'failed'; error: unknown; sent: boolean }

const same = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.toLowerCase() === b.toLowerCase()

export async function runSave(calls: SaveCalls, input: SaveInput): Promise<SaveOutcome> {
  const { conflict } = input
  let pullRequest: PullRequest
  let current: Conflict[]
  try {
    ;[pullRequest, current] = await Promise.all([calls.pullRequest(), calls.conflicts()])
  } catch (error) {
    return { kind: 'failed', error, sent: false }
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
    return { kind: 'failed', error, sent: true }
  }
}
