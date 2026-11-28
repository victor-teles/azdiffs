// The inbox's pure parts: filtering, the reviewer vote summary, row badges, and the quick
// switcher's results. The lists themselves come from the package: `toReviewQueue` (the
// same queue as the terminal picker) and `toCreatedByMe`.
import { type PullRequest, type ReviewQueueEntry, toAppPath } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'

export type InboxTab = 'to-review' | 'created'

export interface InboxRow {
  organization: string
  pullRequest: PullRequest
  /** To review: the user's own vote. */
  vote: number | null
}

export function reviewRows(organization: string, entries: readonly ReviewQueueEntry[]): InboxRow[] {
  return entries.map((entry) => ({
    organization,
    pullRequest: entry.pullRequest,
    vote: entry.vote,
  }))
}

export function createdRows(
  organization: string,
  pullRequests: readonly PullRequest[],
): InboxRow[] {
  return pullRequests.map((pullRequest) => ({ organization, pullRequest, vote: null }))
}

/** Where a row opens: the pull request's Overview in azdiffs. */
export function rowPath(row: Pick<InboxRow, 'organization' | 'pullRequest'>): string {
  const pr = row.pullRequest
  return toAppPath({
    organization: row.organization,
    project: pr.repository.projectName,
    repository: pr.repository.name,
    pullRequestId: pr.pullRequestId,
  })
}

/**
 * Every word of the query must match the title, the repository name, or the id (`123`,
 * `!123`, `#123`). Case-insensitive; an empty query matches everything.
 */
export function matchesInboxQuery(pullRequest: PullRequest, query: string): boolean {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return true
  const title = pullRequest.title.toLowerCase()
  const repository = pullRequest.repository.name.toLowerCase()
  const id = String(pullRequest.pullRequestId)
  return words.every((word) => {
    const number = /^[!#]?(\d+)$/.exec(word)?.[1]
    if (number !== undefined && id.startsWith(number)) return true
    return title.includes(word) || repository.includes(word)
  })
}

export function filterRows(rows: readonly InboxRow[], query: string): InboxRow[] {
  return rows.filter((row) => matchesInboxQuery(row.pullRequest, query))
}

/** Created by me: "2 approved · 1 waiting · 1 rejected", "No votes yet" or "No reviewers". */
export function voteSummary(pullRequest: PullRequest): string {
  const words = messages().inbox.votes
  const reviewers = pullRequest.reviewers.filter((reviewer) => !reviewer.hasDeclined)
  if (reviewers.length === 0) return words.noReviewers
  const approved = reviewers.filter((reviewer) => reviewer.vote > 0).length
  const waiting = reviewers.filter((reviewer) => reviewer.vote === -5).length
  const rejected = reviewers.filter((reviewer) => reviewer.vote <= -10).length
  const parts = [
    approved > 0 ? words.approved(approved) : null,
    waiting > 0 ? words.waiting(waiting) : null,
    rejected > 0 ? words.rejected(rejected) : null,
  ].filter((part) => part !== null)
  return parts.length === 0 ? words.noVotes : parts.join(' · ')
}

export type BadgeTone = 'muted' | 'bad' | 'good' | 'warn'

export interface Badge {
  label: string
  tone: BadgeTone
}

/** The badge for the user's own vote, in the page's language (none for no vote). */
function ownVoteBadge(vote: number): Badge | undefined {
  const words = messages().inbox.badges
  if (vote === 10) return { label: words.approved, tone: 'good' }
  if (vote === 5) return { label: words.approvedWithSuggestions, tone: 'good' }
  if (vote === -5) return { label: words.waiting, tone: 'warn' }
  if (vote === -10) return { label: words.rejected, tone: 'bad' }
  return undefined
}

/** Draft, conflicts, and (To review) the user's own vote when they voted. */
export function rowBadges(row: InboxRow): Badge[] {
  const words = messages().inbox.badges
  const badges: Badge[] = []
  if (row.pullRequest.isDraft) badges.push({ label: words.draft, tone: 'muted' })
  if (row.pullRequest.mergeStatus === 'conflicts') {
    badges.push({ label: words.conflicts, tone: 'bad' })
  }
  const own = row.vote === null ? undefined : ownVoteBadge(row.vote)
  if (own !== undefined) badges.push(own)
  return badges
}

/** The quick switcher's list: every inbox row once, filtered, To review first. */
export function switcherRows(
  lists: readonly (readonly InboxRow[])[],
  query: string,
  limit = 50,
): InboxRow[] {
  const seen = new Set<string>()
  const rows: InboxRow[] = []
  for (const list of lists) {
    for (const row of list) {
      const key = `${row.organization}/${row.pullRequest.repository.id}/${row.pullRequest.pullRequestId}`
      if (seen.has(key)) continue
      seen.add(key)
      if (matchesInboxQuery(row.pullRequest, query)) rows.push(row)
    }
  }
  return rows.slice(0, limit)
}
