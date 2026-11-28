// Votes as the header shows them, and the pull request with the user's vote applied (pure).
import { type PullRequest, type Reviewer, VOTES, type Vote } from '@azdiffs/azure-devops'

interface VoteOption {
  vote: Vote
  /** The menu item: what clicking does. */
  action: string
  /** The current state, shown on the button. */
  state: string
  tone: string
}

export const VOTE_OPTIONS: readonly VoteOption[] = [
  { vote: VOTES.approved, action: 'Approve', state: 'Approved', tone: 'text-[var(--azd-added)]' },
  {
    vote: VOTES.approvedWithSuggestions,
    action: 'Approve with suggestions',
    state: 'Approved with suggestions',
    tone: 'text-[var(--azd-added)]',
  },
  {
    vote: VOTES.waitingForAuthor,
    action: 'Wait for author',
    state: 'Waiting for author',
    tone: 'text-[var(--azd-modified)]',
  },
  { vote: VOTES.rejected, action: 'Reject', state: 'Rejected', tone: 'text-danger' },
  { vote: VOTES.none, action: 'Reset feedback', state: 'No vote', tone: 'text-muted' },
]

export function voteOption(vote: number): VoteOption | undefined {
  return VOTE_OPTIONS.find((option) => option.vote === vote)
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
