// The review queue: which pull requests wait for the current user, in which order.
// Pure; shared by the terminal picker and the browser inbox.
import type { PullRequest } from './pull-requests.ts'

/** The current user's vote, grouped the way the queue orders it. */
export type ReviewGroup =
  /** Vote 0: not reviewed yet. First. */
  | 'not-voted'
  /** Vote −5 (waiting for author) or −10 (rejected). */
  | 'changes-requested'
  /** Vote 10 (approved) or 5 (approved with suggestions). Last. */
  | 'approved'

export interface ReviewQueueEntry {
  pullRequest: PullRequest
  /** The current user's vote on it. */
  vote: number
  group: ReviewGroup
  /** The current user is a required reviewer. */
  isRequired: boolean
}

const GROUP_RANK: Readonly<Record<ReviewGroup, number>> = {
  'not-voted': 0,
  'changes-requested': 1,
  approved: 2,
}

export function reviewGroup(vote: number): ReviewGroup {
  if (vote > 0) return 'approved'
  if (vote < 0) return 'changes-requested'
  return 'not-voted'
}

/**
 * Pull requests where `currentUserId` is a reviewer, is not the author, and has not
 * declined; ordered not voted first, then waiting/rejected, then approved, drafts after
 * the others within a group, newest first. Duplicates (same repository and id) are dropped.
 */
export function toReviewQueue(
  pullRequests: readonly PullRequest[],
  currentUserId: string,
): ReviewQueueEntry[] {
  const me = currentUserId.toLowerCase()
  const seen = new Set<string>()
  const entries: ReviewQueueEntry[] = []
  for (const pullRequest of pullRequests) {
    if (pullRequest.author.id.toLowerCase() === me) continue
    const reviewer = pullRequest.reviewers.find((candidate) => candidate.id.toLowerCase() === me)
    if (reviewer === undefined || reviewer.hasDeclined) continue
    const key = `${pullRequest.repository.id}/${pullRequest.pullRequestId}`
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({
      pullRequest,
      vote: reviewer.vote,
      group: reviewGroup(reviewer.vote),
      isRequired: reviewer.isRequired,
    })
  }
  return entries.sort(compareReviewQueueEntries)
}

/** The queue order, for merging queues from several organizations. */
export function compareReviewQueueEntries(a: ReviewQueueEntry, b: ReviewQueueEntry): number {
  return (
    GROUP_RANK[a.group] - GROUP_RANK[b.group] ||
    Number(a.pullRequest.isDraft) - Number(b.pullRequest.isDraft) ||
    time(b.pullRequest.creationDate) - time(a.pullRequest.creationDate) ||
    b.pullRequest.pullRequestId - a.pullRequest.pullRequestId
  )
}

function time(iso: string): number {
  const value = Date.parse(iso)
  return Number.isNaN(value) ? 0 : value
}

/**
 * "Created by me": the user's own pull requests, newest first (then highest id).
 * Duplicates (same repository and id) are dropped; anything not authored by
 * `currentUserId` is left out.
 */
export function toCreatedByMe(
  pullRequests: readonly PullRequest[],
  currentUserId: string,
): PullRequest[] {
  const me = currentUserId.toLowerCase()
  const seen = new Set<string>()
  const mine: PullRequest[] = []
  for (const pullRequest of pullRequests) {
    if (pullRequest.author.id.toLowerCase() !== me) continue
    const key = `${pullRequest.repository.id}/${pullRequest.pullRequestId}`
    if (seen.has(key)) continue
    seen.add(key)
    mine.push(pullRequest)
  }
  return mine.sort(
    (a, b) => time(b.creationDate) - time(a.creationDate) || b.pullRequestId - a.pullRequestId,
  )
}
