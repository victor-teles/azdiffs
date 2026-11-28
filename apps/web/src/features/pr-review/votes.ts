// Votes as the header shows them, and the pull request with the user's vote applied (pure).

import { type PullRequest, type Reviewer, VOTES, type Vote } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'

type VoteName = keyof typeof VOTES

interface VoteOption {
  vote: Vote
  /** The menu item: what clicking does. */
  action: string
  /** The current state, shown on the button. */
  state: string
  tone: string
}

const TONES: Readonly<Record<VoteName, string>> = {
  approved: 'text-[var(--azd-added)]',
  approvedWithSuggestions: 'text-[var(--azd-added)]',
  waitingForAuthor: 'text-[var(--azd-modified)]',
  rejected: 'text-danger',
  none: 'text-muted',
}

/** Menu order; "Reset feedback" (none) last. */
const ORDER: readonly VoteName[] = [
  'approved',
  'approvedWithSuggestions',
  'waitingForAuthor',
  'rejected',
  'none',
]

/** Every vote with its words in the page's language (call it while rendering). */
export function voteOptions(): VoteOption[] {
  const words = messages().review.votes
  return ORDER.map((name) => ({ vote: VOTES[name], ...words[name], tone: TONES[name] }))
}

export function voteOption(vote: number): VoteOption | undefined {
  return voteOptions().find((option) => option.vote === vote)
}

export const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The pull request with the user's vote set (added as a reviewer when not one yet). */
export function withVote(
  pullRequest: PullRequest,
  reviewer: Pick<Reviewer, 'id' | 'displayName'> & Partial<Reviewer>,
  vote: number,
): PullRequest {
  const existing = pullRequest.reviewers.find((entry) => sameId(entry.id, reviewer.id))
  const reviewers = existing
    ? pullRequest.reviewers.map((entry) => (entry === existing ? { ...entry, vote } : entry))
    : [
        ...pullRequest.reviewers,
        {
          isRequired: false,
          hasDeclined: false,
          ...reviewer,
          vote,
        },
      ]
  return { ...pullRequest, reviewers }
}
