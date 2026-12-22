// Which lines the reviewer already commented on, read from the discussion itself: a comment
// that failed, was deleted or was written in Files counts for what it is, and a new analysis
// of the same update finds the comments of the one before.
import type { CommentThread } from '@azdiffs/azure-devops'
import { anchorThread } from '../pr-files/thread-anchors.ts'
import { sameId } from '../pr-review/votes.ts'
import { lineId } from './changed-lines.ts'

/** By `lineId`: the last line of each thread `me` started on update `iterationId` (pure). */
export function ownComments(
  threads: readonly CommentThread[],
  me: string,
  iterationId: number,
): ReadonlyMap<string, CommentThread> {
  const own = new Map<string, CommentThread>()
  for (const thread of threads) {
    const author = thread.comments[0]?.author.id
    if (author === undefined || !sameId(author, me)) continue
    // Line numbers mean something only in the update they were written against.
    const iterations = thread.pullRequestThreadContext?.iterationContext
    if (iterations?.secondComparingIteration !== iterationId) continue
    const anchor = anchorThread(thread)
    if (anchor.kind !== 'line') continue
    own.set(lineId({ path: anchor.path, side: anchor.side, line: anchor.lineNumber }), thread)
  }
  return own
}
