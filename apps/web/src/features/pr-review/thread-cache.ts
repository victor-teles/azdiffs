// Pure edits of a cached thread list: optimistic writes and their reconciliation.
// Each edit returns a new list (and new objects for what changed), as the cache expects.
import type { CommentThread, IdentityRef, ThreadComment } from '@azdiffs/azure-devops'
import type { NewThreadContext } from '../pr-files/thread-anchors.ts'

type Threads = readonly CommentThread[] | undefined

let nextTemporaryId = -1
/** Optimistic threads and comments get negative ids until the server answers. */
export function temporaryId(): number {
  return nextTemporaryId--
}

export function isTemporary(id: number): boolean {
  return id < 0
}

export function optimisticComment(
  id: number,
  author: IdentityRef,
  content: string,
  parentCommentId: number,
  now = new Date().toISOString(),
): ThreadComment {
  return {
    id,
    parentCommentId,
    author,
    content,
    commentType: 'text',
    publishedDate: now,
    lastUpdatedDate: now,
    isDeleted: false,
    likes: 0,
  }
}

export function optimisticThread(
  id: number,
  author: IdentityRef,
  content: string,
  context: NewThreadContext | null,
  now = new Date().toISOString(),
): CommentThread {
  return {
    id,
    status: 'active',
    isDeleted: false,
    publishedDate: now,
    lastUpdatedDate: now,
    comments: [optimisticComment(id, author, content, 0, now)],
    threadContext: context?.threadContext ?? null,
    pullRequestThreadContext: context?.pullRequestThreadContext ?? null,
    identities: [],
  }
}

export function addThread(threads: Threads, thread: CommentThread): CommentThread[] {
  return [...(threads ?? []).filter((entry) => entry.id !== thread.id), thread]
}

/** Puts the server's thread in place of the optimistic one (or adds it if a refetch dropped it). */
export function replaceThread(
  threads: Threads,
  id: number,
  thread: CommentThread,
): CommentThread[] {
  const list = (threads ?? []).filter((entry) => entry.id !== thread.id)
  const index = list.findIndex((entry) => entry.id === id)
  if (index === -1) return [...list, thread]
  return list.map((entry, position) => (position === index ? thread : entry))
}

export function removeThread(threads: Threads, id: number): CommentThread[] {
  return (threads ?? []).filter((entry) => entry.id !== id)
}

export function patchThread(
  threads: Threads,
  id: number,
  patch: (thread: CommentThread) => Partial<CommentThread>,
): CommentThread[] {
  return (threads ?? []).map((entry) => (entry.id === id ? { ...entry, ...patch(entry) } : entry))
}

function touched(comments: ThreadComment[]): Partial<CommentThread> {
  return { comments, lastUpdatedDate: new Date().toISOString() }
}

export function appendComment(
  threads: Threads,
  threadId: number,
  comment: ThreadComment,
): CommentThread[] {
  return patchThread(threads, threadId, (thread) =>
    touched([...thread.comments.filter((entry) => entry.id !== comment.id), comment]),
  )
}

export function replaceComment(
  threads: Threads,
  threadId: number,
  commentId: number,
  comment: ThreadComment,
): CommentThread[] {
  return patchThread(threads, threadId, (thread) => {
    const list = thread.comments.filter(
      (entry) => entry.id !== comment.id || entry.id === commentId,
    )
    const found = list.some((entry) => entry.id === commentId)
    return touched(
      found ? list.map((entry) => (entry.id === commentId ? comment : entry)) : [...list, comment],
    )
  })
}

export function removeComment(
  threads: Threads,
  threadId: number,
  commentId: number,
): CommentThread[] {
  return patchThread(threads, threadId, (thread) =>
    touched(thread.comments.filter((entry) => entry.id !== commentId)),
  )
}

export function patchComment(
  threads: Threads,
  threadId: number,
  commentId: number,
  patch: Partial<ThreadComment>,
): CommentThread[] {
  return patchThread(threads, threadId, (thread) =>
    touched(
      thread.comments.map((entry) => (entry.id === commentId ? { ...entry, ...patch } : entry)),
    ),
  )
}
