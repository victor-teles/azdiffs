// Threads → the overview's discussion: pull-request-level threads and activity records in
// one chronological list, plus the count of file comments shown in the Files tab (pure).
import type { CommentThread } from '@azdiffs/azure-devops'
import { messages } from '../../i18n/index.ts'
import { anchorThread, isResolved, threadTime } from '../pr-files/thread-anchors.ts'

export type ActivityKind = 'vote' | 'push' | 'reviewers' | 'status' | 'policy' | 'merge' | 'other'

const ACTIVITY_KINDS: Readonly<Record<string, ActivityKind>> = {
  VoteUpdate: 'vote',
  RefUpdate: 'push',
  ReviewersUpdate: 'reviewers',
  StatusUpdate: 'status',
  PolicyStatusUpdate: 'policy',
  MergeAttempt: 'merge',
}

export function activityKind(thread: CommentThread): ActivityKind {
  return ACTIVITY_KINDS[thread.threadType ?? ''] ?? 'other'
}

export type TimelineEntry =
  | { kind: 'thread'; at: number; thread: CommentThread }
  | { kind: 'activity'; at: number; thread: CommentThread; activity: ActivityKind }

/** When an entry happened: its first comment's `publishedDate`, else the thread's. */
export function entryTime(thread: CommentThread): number {
  const first = thread.comments[0]?.publishedDate ?? null
  const time = first === null ? Number.NaN : Date.parse(first)
  return Number.isNaN(time) ? threadTime(thread) : time
}

/**
 * Pull-request-level threads and activity records, oldest first (ties by id). File
 * threads and deleted threads are left out.
 */
export function buildTimeline(threads: readonly CommentThread[]): TimelineEntry[] {
  const entries: TimelineEntry[] = []
  for (const thread of threads) {
    const anchor = anchorThread(thread)
    if (anchor.kind === 'pull-request') {
      entries.push({ kind: 'thread', at: entryTime(thread), thread })
    } else if (anchor.kind === 'system') {
      entries.push({
        kind: 'activity',
        at: entryTime(thread),
        thread,
        activity: activityKind(thread),
      })
    }
  }
  return entries.sort((a, b) => a.at - b.at || a.thread.id - b.thread.id)
}

export interface FileCommentSummary {
  total: number
  active: number
}

/** Threads on files and lines (shown in the Files tab), and how many are still open. */
export function summarizeFileComments(threads: readonly CommentThread[]): FileCommentSummary {
  let total = 0
  let active = 0
  for (const thread of threads) {
    const kind = anchorThread(thread).kind
    if (kind !== 'line' && kind !== 'file') continue
    total++
    if (!isResolved(thread.status)) active++
  }
  return { total, active }
}

const MENTION = /@<([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi

/**
 * An identity provider's name in front of a person's name, as system comments write it:
 * `Microsoft.VisualStudio.Services.TFS: Ada Example joined as a reviewer`. Dotted
 * identifiers only, so ordinary sentences with a colon are left alone.
 */
const PROVIDER_PREFIX = /^[A-Za-z][\w-]*(?:\.[A-Za-z][\w-]*)+:\s+(?=\S)/

export function isProviderName(name: string): boolean {
  return /^[A-Za-z][\w-]*(?:\.[A-Za-z][\w-]*)+$/.test(name.trim())
}

/** What a vote means, worded to follow the voter's name (in the page's language). */
export function voteWords(vote: number): string | undefined {
  const votes = messages().overview.votes
  switch (vote) {
    case 10:
      return votes.approved
    case 5:
      return votes.approvedWithSuggestions
    case 0:
      return votes.reset
    case -5:
      return votes.waitingForAuthor
    case -10:
      return votes.rejected
    default:
      return undefined
  }
}

/** `Ada Example voted 10` (with an optional trailing period). */
const VOTED = /^(.*?)\s*\bvoted\s+(-?\d+)\.?$/

/**
 * An activity record as one plain line: the system comment's sentence with mentions as
 * `@Name`, whitespace collapsed, an identity provider prefix removed, votes in words
 * (`CodeReviewVoteResult` first, else the number in "voted <n>"), and the actor's name in
 * front when the sentence lacks it. Other sentences pass through as written.
 */
export function activityText(thread: CommentThread): string {
  const first = thread.comments[0]
  if (first === undefined) return ''
  const names = new Map(thread.identities.map((identity) => [identity.id.toLowerCase(), identity]))
  const sentence = first.content
    .replace(MENTION, (match, id: string) => {
      const identity = names.get(id.toLowerCase())
      return identity === undefined ? match : `@${identity.displayName}`
    })
    .replace(/\s+/g, ' ')
    .trim()
    .replace(PROVIDER_PREFIX, '')
  const actor = first.author.displayName.trim()

  const voted = thread.threadType === 'VoteUpdate' ? VOTED.exec(sentence) : null
  if (voted !== null) {
    const vote = thread.voteResult ?? Number(voted[2])
    const words = voteWords(vote)
    if (words !== undefined) {
      const voter = (voted[1] ?? '').trim()
      // The sentence names the voter: that is the actor.
      if (voter.length > 0) return `${voter} ${words}`
      return actor.length > 0 && !isProviderName(actor) ? `${actor} ${words}` : words
    }
  }

  if (
    actor.length === 0 ||
    actor === 'Unknown' ||
    isProviderName(actor) ||
    sentence.includes(actor)
  ) {
    return sentence
  }
  return sentence.length === 0 ? actor : `${actor}: ${sentence}`
}
