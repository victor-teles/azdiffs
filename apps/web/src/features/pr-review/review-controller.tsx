// Every thread write of the Files view and the Overview: new threads (on lines, files, or
// the pull request itself), replies, edits, deletes, status changes; and the images
// pasted into comments, uploaded to the pull request (Plan 017).
// Each is one TanStack Query mutation that updates the threads cache optimistically and
// reconciles with the server's answer; nothing is retried, and a key with a write in
// flight cannot send again.
import {
  type CommentThread,
  createPullRequestAttachment,
  createThread,
  deleteComment,
  type IdentityRef,
  replyToThread,
  setThreadStatus,
  type ThreadComment,
  type ThreadStatus,
  updateComment,
} from '@azdiffs/azure-devops'
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from 'react'
import { clientFor } from '../../lib/azure-devops.ts'
import type { ChangedFile } from '../pr-files/change-set.ts'
import { type FilesScope, filesKeys } from '../pr-files/queries.ts'
import {
  type DiffSide,
  type NewThreadContext,
  toThreadContext,
} from '../pr-files/thread-anchors.ts'
import { useCurrentUser } from '../session/queries.ts'
import { credentialMethod } from '../session/session.ts'
import {
  type ComposerAnchor,
  type ComposerEntry,
  editKey,
  newThreadKey,
  PULL_REQUEST_COMPOSER_KEY,
  parseNewThreadKey,
  replyKey,
  threadKey,
} from './anchors.ts'
import type { ComposerImages } from './components/composer.tsx'
import { createDraftStore, type DraftStore, sessionStorageOrNull } from './drafts.ts'
import { createReviewStore, type ReviewStore, withError, withItem } from './review-store.ts'
import {
  addThread,
  appendComment,
  optimisticComment,
  optimisticThread,
  patchComment,
  patchThread,
  removeComment,
  removeThread,
  replaceComment,
  replaceThread,
  temporaryId,
} from './thread-cache.ts'
import { describeUploadError, describeWriteError, type WriteProblem } from './write-errors.ts'

export interface ReviewComparison {
  /** The latest iteration, N. */
  iteration: number
  /** "Since update k": k; 0 for all changes. */
  since: number
}

export interface ReviewController {
  organization: string
  store: ReviewStore
  drafts: DraftStore
  /** The signed-in user; null while loading. Edit and delete are offered by this id only. */
  me: IdentityRef | null
  isMine(comment: ThreadComment): boolean
  describe(error: unknown): WriteProblem
  /** Uploads images for comment boxes and words their failures. */
  images: ComposerImages
  openComposer(anchor: ComposerAnchor): ComposerEntry
  closeComposer(key: string): void
  /** `endLine`: the text of the anchor's last line, where the page shows no diff to read it from. */
  submitComposer(entry: ComposerEntry, text: string, endLine?: string): void
  /** A new pull-request-level thread (no thread context); its draft key is `PULL_REQUEST_COMPOSER_KEY`. */
  commentOnPullRequest(text: string): void
  setReplyOpen(threadId: number, open: boolean): void
  reply(thread: CommentThread, text: string, options?: { resolve?: boolean }): void
  setEditing(threadId: number, commentId: number, editing: boolean): void
  edit(thread: CommentThread, comment: ThreadComment, text: string): void
  remove(thread: CommentThread, comment: ThreadComment): void
  setStatus(thread: CommentThread, status: ThreadStatus): void
  clearError(key: string): void
}

const ReviewContext = createContext<ReviewController | null>(null)

export function ReviewProvider({
  controller,
  children,
}: {
  controller: ReviewController
  children: ReactNode
}) {
  return <ReviewContext.Provider value={controller}>{children}</ReviewContext.Provider>
}

/** The review actions; null outside a pull request's Files view (read-only rendering). */
export function useReview(): ReviewController | null {
  return useContext(ReviewContext)
}

export interface ReviewControllerInput {
  scope: FilesScope
  comparison: ReviewComparison | null
  repositoryName: string
  files: readonly ChangedFile[]
  /** The text of a line on one side of a file's diff, for the end offset of a range. */
  lineText(path: string, side: DiffSide, line: number): string | null
  /**
   * The cached thread list writes update. Defaults to the Files comparison's
   * `filesKeys.threads(scope, N, since)`; the Overview passes its own key (under
   * `filesKeys.allThreads(scope)`, so every write's invalidation reaches both).
   */
  threadsKey?: QueryKey
}

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

interface CreateVariables {
  /** The draft key (and busy/error key). */
  key: string
  /** The composer to reopen on failure; null for the pull-request-level composer. */
  entry: ComposerEntry | null
  content: string
  /** Null: a pull-request-level thread. */
  context: NewThreadContext | null
  tempId: number
}
interface ReplyVariables {
  thread: CommentThread
  content: string
  resolve: boolean
  tempId: number
}
interface EditVariables {
  thread: CommentThread
  comment: ThreadComment
  content: string
}
interface DeleteVariables {
  thread: CommentThread
  comment: ThreadComment
}
interface StatusVariables {
  thread: CommentThread
  status: ThreadStatus
  previous: ThreadStatus | null
}

export function useReviewController(input: ReviewControllerInput): ReviewController {
  const { scope, comparison } = input
  const queryClient = useQueryClient()
  const user = useCurrentUser(scope.organization)
  const me = useMemo<IdentityRef | null>(
    () =>
      user.data === undefined
        ? null
        : {
            id: user.data.id,
            displayName: user.data.displayName,
            ...(user.data.uniqueName === undefined ? {} : { uniqueName: user.data.uniqueName }),
          },
    [user.data],
  )

  const store = useMemo(() => createReviewStore(), [])
  const drafts = useMemo(
    () =>
      createDraftStore(sessionStorageOrNull(), {
        organization: scope.organization,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
      }),
    [scope.organization, scope.repositoryId, scope.pullRequestId],
  )

  const latest = useRef({ input, me })
  latest.current = { input, me }
  const iteration = comparison?.iteration ?? 0
  const since = comparison?.since ?? 0
  const threadsKey: QueryKey = input.threadsKey ?? filesKeys.threads(scope, iteration, since)
  const threadsKeyRef = useRef(threadsKey)
  threadsKeyRef.current = threadsKey
  const mutationKey = useMemo(() => filesKeys.allThreads(scope), [scope])

  const setThreads = (change: (threads: CommentThread[] | undefined) => CommentThread[]) =>
    queryClient.setQueryData<CommentThread[]>(threadsKeyRef.current, change)

  const beginWrite = async (key: string) => {
    store.update((state) => ({
      busy: withItem(state.busy, key, true),
      errors: withError(state.errors, key, null),
    }))
    await queryClient.cancelQueries({ queryKey: threadsKeyRef.current })
  }
  const endWrite = (key: string) => {
    store.update((state) => ({ busy: withItem(state.busy, key, false) }))
    // Reconcile with the server once no other write is still in flight (a refetch now
    // would drop the others' optimistic entries).
    if (queryClient.isMutating({ mutationKey }) <= 1) {
      void queryClient.invalidateQueries({ queryKey: mutationKey })
    }
  }
  const failWrite = (key: string, error: unknown) =>
    store.update((state) => ({ errors: withError(state.errors, key, error) }))

  const client = () => clientFor(scope.organization)
  const call = {
    project: scope.project,
    repositoryId: scope.repositoryId,
    pullRequestId: scope.pullRequestId,
  }

  const create = useMutation<CommentThread, unknown, CreateVariables>({
    mutationKey,
    retry: false,
    mutationFn: ({ content, context }) =>
      createThread(client(), {
        ...call,
        content,
        ...(context === null
          ? {}
          : {
              threadContext: context.threadContext,
              pullRequestThreadContext: context.pullRequestThreadContext,
            }),
      }),
    onMutate: async ({ key, content, context, tempId }) => {
      await beginWrite(key)
      const author = latest.current.me
      if (author !== null)
        setThreads((threads) =>
          addThread(threads, optimisticThread(tempId, author, content, context)),
        )
    },
    onSuccess: (thread, { key, tempId }) => {
      setThreads((threads) => replaceThread(threads, tempId, thread))
      drafts.clear(key)
    },
    onError: (error, { key, entry, tempId }) => {
      setThreads((threads) => removeThread(threads, tempId))
      // The composer comes back with the text (still in the draft) and the error.
      store.update((state) => ({
        composers:
          entry === null || state.composers.some((open) => open.key === entry.key)
            ? state.composers
            : [...state.composers, entry],
        errors: withError(state.errors, key, error),
        focus: key,
      }))
    },
    onSettled: (_data, _error, { key }) => endWrite(key),
  })

  const status = useMutation<CommentThread, unknown, StatusVariables>({
    mutationKey,
    retry: false,
    mutationFn: ({ thread, status: next }) =>
      setThreadStatus(client(), { ...call, threadId: thread.id, status: next }),
    onMutate: async ({ thread, status: next }) => {
      await beginWrite(threadKey(thread.id))
      setThreads((threads) => patchThread(threads, thread.id, () => ({ status: next })))
    },
    // Only the status: the answer's positions are where the thread was created, not
    // where it is tracked to in this comparison.
    onSuccess: (answer, { thread }) =>
      setThreads((threads) =>
        patchThread(threads, thread.id, () => ({
          status: answer.status,
          lastUpdatedDate: answer.lastUpdatedDate,
        })),
      ),
    onError: (error, { thread, previous }) => {
      setThreads((threads) => patchThread(threads, thread.id, () => ({ status: previous })))
      failWrite(threadKey(thread.id), error)
    },
    onSettled: (_data, _error, { thread }) => endWrite(threadKey(thread.id)),
  })

  const reply = useMutation<ThreadComment, unknown, ReplyVariables>({
    mutationKey,
    retry: false,
    mutationFn: ({ thread, content }) =>
      replyToThread(client(), {
        ...call,
        threadId: thread.id,
        parentCommentId: thread.comments[0]?.id ?? 1,
        content,
      }),
    onMutate: async ({ thread, content, tempId }) => {
      await beginWrite(replyKey(thread.id))
      const author = latest.current.me
      if (author !== null)
        setThreads((threads) =>
          appendComment(
            threads,
            thread.id,
            optimisticComment(tempId, author, content, thread.comments[0]?.id ?? 1),
          ),
        )
    },
    onSuccess: (comment, { thread, tempId, resolve }) => {
      setThreads((threads) => replaceComment(threads, thread.id, tempId, comment))
      drafts.clear(replyKey(thread.id))
      if (resolve) {
        status.mutate({ thread, status: 'fixed', previous: thread.status })
      }
    },
    onError: (error, { thread, tempId }) => {
      setThreads((threads) => removeComment(threads, thread.id, tempId))
      store.update((state) => ({
        replies: withItem(state.replies, thread.id, true),
        errors: withError(state.errors, replyKey(thread.id), error),
        focus: replyKey(thread.id),
      }))
    },
    onSettled: (_data, _error, { thread }) => endWrite(replyKey(thread.id)),
  })

  const edit = useMutation<ThreadComment, unknown, EditVariables>({
    mutationKey,
    retry: false,
    mutationFn: ({ thread, comment, content }) =>
      updateComment(client(), { ...call, threadId: thread.id, commentId: comment.id, content }),
    onMutate: ({ thread, comment }) => beginWrite(editKey(thread.id, comment.id)),
    onSuccess: (answer, { thread, comment }) => {
      setThreads((threads) =>
        patchComment(threads, thread.id, comment.id, {
          content: answer.content,
          lastUpdatedDate: answer.lastUpdatedDate ?? new Date().toISOString(),
        }),
      )
      drafts.clear(editKey(thread.id, comment.id))
      store.update((state) => ({
        editing: withItem(state.editing, editKey(thread.id, comment.id), false),
      }))
    },
    onError: (error, { thread, comment }) => failWrite(editKey(thread.id, comment.id), error),
    onSettled: (_data, _error, { thread, comment }) => endWrite(editKey(thread.id, comment.id)),
  })

  const remove = useMutation<void, unknown, DeleteVariables>({
    mutationKey,
    retry: false,
    mutationFn: ({ thread, comment }) =>
      deleteComment(client(), { ...call, threadId: thread.id, commentId: comment.id }),
    onMutate: async ({ thread, comment }) => {
      await beginWrite(threadKey(thread.id))
      setThreads((threads) => patchComment(threads, thread.id, comment.id, { isDeleted: true }))
    },
    onError: (error, { thread, comment }) => {
      setThreads((threads) => patchComment(threads, thread.id, comment.id, { isDeleted: false }))
      failWrite(threadKey(thread.id), error)
    },
    onSettled: (_data, _error, { thread }) => endWrite(threadKey(thread.id)),
  })

  const mutations = useRef({ create, status, reply, edit, remove })
  mutations.current = { create, status, reply, edit, remove }

  // Drafts of new threads come back as open composers after a reload.
  const restored = useRef<string | null>(null)
  const restoreFor = `${iteration}:${since}:${input.files.length}`
  useEffect(() => {
    if (comparison === null || input.files.length === 0 || restored.current === restoreFor) return
    restored.current = restoreFor
    const paths = new Set(input.files.map((file) => file.path))
    const entries: ComposerEntry[] = []
    for (const key of drafts.keys()) {
      const anchor = parseNewThreadKey(key, since)
      if (anchor !== null && paths.has(anchor.path)) entries.push({ key, anchor })
    }
    if (entries.length === 0) return
    store.update((state) => ({
      composers: [
        ...state.composers,
        ...entries.filter((entry) => !state.composers.some((open) => open.key === entry.key)),
      ],
    }))
  }, [comparison, input.files, drafts, store, since, restoreFor])

  return useMemo<ReviewController>(() => {
    const isMine = (comment: ThreadComment) => me !== null && sameId(comment.author.id, me.id)
    return {
      organization: scope.organization,
      store,
      drafts,
      me,
      isMine,
      describe: (error) =>
        describeWriteError(error, {
          repository: latest.current.input.repositoryName,
          method: credentialMethod(scope.organization),
        }),
      images: {
        async upload({ name, bytes }, signal) {
          const { scope: current } = latest.current.input
          // A credential that may read but not write is refused here; that is not a
          // reason to sign the reviewer out.
          const client = clientFor(current.organization, { keepSessionOnUnauthorized: true })
          const { url } = await createPullRequestAttachment(client, {
            project: current.project,
            repositoryId: current.repositoryId,
            pullRequestId: current.pullRequestId,
            fileName: name,
            bytes,
            signal,
          })
          return url
        },
        describe: (error) =>
          describeUploadError(error, {
            repository: latest.current.input.repositoryName,
            method: credentialMethod(scope.organization),
          }),
      },
      openComposer(anchor) {
        const key = newThreadKey(anchor, since)
        const entry = { key, anchor }
        store.update((state) => ({
          composers: state.composers.some((open) => open.key === key)
            ? state.composers
            : [...state.composers, entry],
          focus: key,
        }))
        return entry
      },
      closeComposer(key) {
        store.update((state) => ({
          composers: state.composers.filter((entry) => entry.key !== key),
          errors: withError(state.errors, key, null),
          focus: state.focus === key ? null : state.focus,
        }))
      },
      submitComposer(entry, text, endLine) {
        const content = text.trim()
        if (content.length === 0 || store.get().busy.has(entry.key)) return
        const file = latest.current.input.files.find((candidate) => {
          return candidate.path === entry.anchor.path
        })
        if (file === undefined || comparison === null) return
        const threadComparison = {
          iteration: comparison.iteration,
          ...(comparison.since > 0 ? { baseIteration: comparison.since } : {}),
        }
        const { anchor } = entry
        const context =
          anchor.kind === 'file'
            ? toThreadContext({ file, comparison: threadComparison })
            : toThreadContext({
                file,
                comparison: threadComparison,
                side: anchor.side,
                startLine: anchor.startLine,
                endLine: anchor.endLine,
                endLineLength: (
                  endLine ??
                  latest.current.input.lineText(anchor.path, anchor.side, anchor.endLine) ??
                  ''
                ).length,
              })
        // The optimistic thread takes the composer's place while the request is in flight.
        store.update((state) => ({
          composers: state.composers.filter((open) => open.key !== entry.key),
          busy: withItem(state.busy, entry.key, true),
        }))
        mutations.current.create.mutate({
          key: entry.key,
          entry,
          content,
          context,
          tempId: temporaryId(),
        })
      },
      commentOnPullRequest(text) {
        const content = text.trim()
        const key = PULL_REQUEST_COMPOSER_KEY
        if (content.length === 0 || store.get().busy.has(key)) return
        store.update((state) => ({ busy: withItem(state.busy, key, true) }))
        mutations.current.create.mutate({
          key,
          entry: null,
          content,
          context: null,
          tempId: temporaryId(),
        })
      },
      setReplyOpen(threadId, open) {
        store.update((state) => ({
          replies: withItem(state.replies, threadId, open),
          errors: open ? state.errors : withError(state.errors, replyKey(threadId), null),
          focus: open ? replyKey(threadId) : state.focus,
        }))
      },
      reply(thread, text, options = {}) {
        const content = text.trim()
        const key = replyKey(thread.id)
        if (content.length === 0 || store.get().busy.has(key)) return
        store.update((state) => ({
          replies: withItem(state.replies, thread.id, false),
          busy: withItem(state.busy, key, true),
        }))
        mutations.current.reply.mutate({
          thread,
          content,
          resolve: options.resolve === true,
          tempId: temporaryId(),
        })
      },
      setEditing(threadId, commentId, editing) {
        const key = editKey(threadId, commentId)
        if (!editing) drafts.clear(key)
        store.update((state) => ({
          editing: withItem(state.editing, key, editing),
          errors: withError(state.errors, key, null),
          focus: editing ? key : state.focus,
        }))
      },
      edit(thread, comment, text) {
        const content = text.trim()
        const key = editKey(thread.id, comment.id)
        if (content.length === 0 || store.get().busy.has(key) || !isMine(comment)) return
        if (content === comment.content.trim()) {
          store.update((state) => ({ editing: withItem(state.editing, key, false) }))
          drafts.clear(key)
          return
        }
        store.update((state) => ({ busy: withItem(state.busy, key, true) }))
        mutations.current.edit.mutate({ thread, comment, content })
      },
      remove(thread, comment) {
        const key = threadKey(thread.id)
        if (store.get().busy.has(key) || !isMine(comment)) return
        store.update((state) => ({ busy: withItem(state.busy, key, true) }))
        mutations.current.remove.mutate({ thread, comment })
      },
      setStatus(thread, next) {
        const key = threadKey(thread.id)
        if (store.get().busy.has(key) || thread.status === next) return
        store.update((state) => ({ busy: withItem(state.busy, key, true) }))
        mutations.current.status.mutate({ thread, status: next, previous: thread.status })
      },
      clearError(key) {
        store.update((state) => ({ errors: withError(state.errors, key, null) }))
      },
    }
  }, [store, drafts, me, scope.organization, since, comparison])
}
