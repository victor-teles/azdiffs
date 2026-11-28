// Reviewers as the side rail lists them: required first, each with a vote state (pure).
import type { Reviewer } from '@azdiffs/azure-devops'

export type ReviewerState =
  | 'approved'
  | 'approved-with-suggestions'
  | 'waiting-for-author'
  | 'rejected'
  | 'no-response'
  | 'declined'

export const REVIEWER_STATE_LABELS: Readonly<Record<ReviewerState, string>> = {
  approved: 'Approved',
  'approved-with-suggestions': 'Approved with suggestions',
  'waiting-for-author': 'Waiting for author',
  rejected: 'Rejected',
  'no-response': 'No response',
  declined: 'Declined',
}

export function reviewerState(reviewer: Reviewer): ReviewerState {
  if (reviewer.vote >= 10) return 'approved'
  if (reviewer.vote > 0) return 'approved-with-suggestions'
  if (reviewer.vote <= -10) return 'rejected'
  if (reviewer.vote < 0) return 'waiting-for-author'
  // A vote outranks declining; with no vote, a declined reviewer says so.
  return reviewer.hasDeclined ? 'declined' : 'no-response'
}

/** Votes that matter first within each group, then by name. */
const STATE_ORDER: Readonly<Record<ReviewerState, number>> = {
  rejected: 0,
  'waiting-for-author': 1,
  approved: 2,
  'approved-with-suggestions': 3,
  'no-response': 4,
  declined: 5,
}

export interface ReviewerGroups {
  required: Reviewer[]
  optional: Reviewer[]
}

export function groupReviewers(reviewers: readonly Reviewer[]): ReviewerGroups {
  const sorted = [...reviewers].sort(
    (a, b) =>
      STATE_ORDER[reviewerState(a)] - STATE_ORDER[reviewerState(b)] ||
      a.displayName.localeCompare(b.displayName),
  )
  return {
    required: sorted.filter((reviewer) => reviewer.isRequired),
    optional: sorted.filter((reviewer) => !reviewer.isRequired),
  }
}

/**
 * Group display names look like `[Project]\\Team`: the bracketed scope is noise in a
 * short list, the team name is what people recognize.
 */
export function reviewerName(reviewer: Reviewer): string {
  const match = /^\[[^\]]+\]\\(.+)$/.exec(reviewer.displayName)
  return match?.[1] ?? reviewer.displayName
}
