// One comment thread: its comments (mentions shown by name), and, inside a review, a reply
// box, edit and delete on the user's own comments, and the status control. Plan 007 shows
// pull-request-level threads with the same card.
import type { CommentThread, ThreadComment, ThreadStatus } from '@azdiffs/azure-devops'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type CodeBlockInfo, Markdown } from '../../../components/markdown.tsx'
import { Avatar, SMALL_BUTTON as SMALL_BUTTON_FRAMED } from '../../../components/ui/controls.tsx'
import { ChevronDownIcon, ChevronRightIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { absoluteTime, relativeTime } from '../../../lib/relative-time.ts'
import { anchorThread, isResolved, visibleComments } from '../../pr-files/thread-anchors.ts'
import { editKey, replyKey, threadKey } from '../anchors.ts'
import { withMentionNames } from '../mentions.ts'
import { type ReviewController, useReview } from '../review-controller.tsx'
import { useReviewUi } from '../review-store.ts'
import { useSuggestions } from '../suggestion-context.tsx'
import { isTemporary } from '../thread-cache.ts'
import { CommentSuggestion } from './comment-suggestion.tsx'
import { Composer } from './composer.tsx'
import { ProblemNote } from './problem-note.tsx'

const STATUS_CLASS: Record<string, string> = {
  active: 'text-accent',
  pending: 'text-accent',
}

/** What the status control offers; "By design" is shown but not offered. */
export const STATUS_CHOICES: readonly ThreadStatus[] = [
  'active',
  'pending',
  'fixed',
  'wontFix',
  'closed',
]

const SMALL_BUTTON =
  'rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-50'

function StatusChip({ thread }: { thread: CommentThread }) {
  const statuses = useT().review.thread.statuses
  if (thread.status === null) return null
  const resolved = isResolved(thread.status)
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-raised px-2 text-xs leading-5 shadow-[0_0_0_1px_var(--azd-border)] ${STATUS_CLASS[thread.status] ?? 'text-muted'}`}
      data-testid="thread-status"
    >
      <span aria-hidden="true">{resolved ? '✓' : '●'}</span>
      {statuses[thread.status]}
    </span>
  )
}

/** One thread: its first comment, replies indented. Resolved threads start as one line. */
export function ThreadCard({ thread, label }: { thread: CommentThread; label?: string }) {
  const words = useT().review.thread
  const review = useReview()
  const comments = visibleComments(thread)
  const [expanded, setExpanded] = useState(() => !isResolved(thread.status))
  const first = comments[0]
  if (first === undefined) return null
  const replies = comments.slice(1)
  const sending = isTemporary(thread.id)
  return (
    <article
      className="max-w-3xl overflow-hidden rounded-[10px] border border-border bg-surface text-[13px] text-fg"
      data-testid="thread"
      data-thread-id={sending ? undefined : thread.id}
      data-sending={sending ? 'true' : undefined}
      aria-label={label ?? words.threadBy(first.author.displayName)}
      aria-busy={sending}
    >
      <header className="flex min-w-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span aria-hidden="true" className="shrink-0 text-muted">
            {expanded ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )}
          </span>
          <span className="sr-only">{expanded ? words.collapse : words.expand}</span>
          <Avatar name={first.author.displayName} size="sm" />
          <span className="shrink-0 font-medium">{first.author.displayName}</span>
          <time
            className="shrink-0 text-xs text-muted"
            dateTime={first.publishedDate ?? undefined}
            title={absoluteTime(first.publishedDate)}
          >
            {relativeTime(first.publishedDate)}
          </time>
          {!expanded && (
            <span className="min-w-0 truncate text-muted">
              {plainSummary(withMentionNames(first.content, thread.identities))}
              {replies.length > 0 ? ` · ${words.replyCount(replies.length)}` : ''}
            </span>
          )}
        </button>
        {sending ? (
          <span className="text-xs text-muted">{words.sending}</span>
        ) : (
          <StatusChip thread={thread} />
        )}
      </header>
      {expanded && (
        <div className="border-t border-border px-3 pt-2.5 pb-3">
          <CommentBody thread={thread} comment={first} review={review} />
          {replies.length > 0 && (
            <ol className="mt-3 space-y-3 border-l-2 border-border pl-3">
              {replies.map((reply) => (
                <li key={reply.id}>
                  <CommentMeta comment={reply} thread={thread} review={review} />
                  <CommentBody thread={thread} comment={reply} review={review} />
                </li>
              ))}
            </ol>
          )}
          {review !== null && !sending && <ThreadFooter thread={thread} review={review} />}
        </div>
      )}
    </article>
  )
}

function CommentMeta({
  comment,
  thread,
  review,
}: {
  comment: ThreadComment
  thread: CommentThread
  review: ReviewController | null
}) {
  const words = useT().review.thread
  return (
    <p className="mb-1 flex items-center gap-2">
      <Avatar name={comment.author.displayName} size="sm" />
      <span className="font-medium">{comment.author.displayName}</span>
      <time
        className="text-xs text-muted"
        dateTime={comment.publishedDate ?? undefined}
        title={absoluteTime(comment.publishedDate)}
      >
        {relativeTime(comment.publishedDate)}
      </time>
      {isTemporary(comment.id) && <span className="text-xs text-muted">{words.sending}</span>}
      {review !== null && <OwnCommentActions thread={thread} comment={comment} review={review} />}
    </p>
  )
}

/** The comment's text, or its editor while the user edits it. The first comment's actions sit in its own row. */
function CommentBody({
  thread,
  comment,
  review,
}: {
  thread: CommentThread
  comment: ThreadComment
  review: ReviewController | null
}) {
  const key = editKey(thread.id, comment.id)
  const editing = useReviewUi(
    review?.store ?? NO_STORE,
    (state) => review !== null && state.editing.has(key),
  )
  const isFirst = thread.comments.find((entry) => !entry.isDeleted)?.id === comment.id
  // ```suggestion blocks show as a "Suggested change" box (with Apply for the author).
  const codeBlock = useCallback(
    (block: CodeBlockInfo) =>
      block.language === 'suggestion' ? (
        <CommentSuggestion thread={thread} comment={comment} block={block} />
      ) : null,
    [thread, comment],
  )
  if (review !== null && editing) {
    return <CommentEditor thread={thread} comment={comment} review={review} />
  }
  return (
    <div className="group/comment relative">
      <Markdown
        source={withMentionNames(comment.content, thread.identities)}
        codeBlock={codeBlock}
      />
      {isFirst && review !== null && (
        <div className="mt-0.5 flex justify-end">
          <OwnCommentActions thread={thread} comment={comment} review={review} />
        </div>
      )}
    </div>
  )
}

function CommentEditor({
  thread,
  comment,
  review,
}: {
  thread: CommentThread
  comment: ThreadComment
  review: ReviewController
}) {
  const words = useT().review.thread
  const key = editKey(thread.id, comment.id)
  const busy = useReviewUi(review.store, (state) => state.busy.has(key))
  const error = useReviewUi(review.store, (state) => state.errors.get(key))
  const focus = useReviewUi(review.store, (state) => state.focus === key)
  const suggestion = useThreadSuggestion(thread)
  return (
    <div className="my-1">
      <Composer
        suggestion={suggestion}
        images={review.images}
        drafts={review.drafts}
        draftKey={key}
        label={words.editComment}
        initialText={comment.content}
        submitLabel={words.save}
        busy={busy}
        autoFocus={focus}
        onFocused={() => review.store.update(() => ({ focus: null }))}
        onSubmit={(text) => review.edit(thread, comment, text)}
        onCancel={() => review.setEditing(thread.id, comment.id, false)}
        problem={
          error === undefined ? null : (
            <ProblemNote
              review={review}
              errorKey={key}
              error={error}
              organization={review.organization}
            />
          )
        }
        testId="comment-editor"
      />
    </div>
  )
}

/** Edit and Delete, only on the signed-in user's own comments (decided by user id). */
function OwnCommentActions({
  thread,
  comment,
  review,
}: {
  thread: CommentThread
  comment: ThreadComment
  review: ReviewController
}) {
  const words = useT().review.thread
  const [confirming, setConfirming] = useState(false)
  const busy = useReviewUi(review.store, (state) => state.busy.has(threadKey(thread.id)))
  const deleteButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirming) confirmButton.current?.focus()
  }, [confirming])
  if (
    !review.isMine(comment) ||
    isTemporary(comment.id) ||
    isTemporary(thread.id) ||
    comment.commentType !== 'text'
  ) {
    return null
  }
  if (confirming) {
    return (
      <span className="ml-auto flex items-center gap-1.5 text-xs">
        <span role="alert">{words.deleteQuestion}</span>
        <button
          ref={confirmButton}
          type="button"
          className={`${SMALL_BUTTON} text-danger`}
          onClick={() => {
            setConfirming(false)
            review.remove(thread, comment)
          }}
        >
          {words.delete}
        </button>
        <button
          type="button"
          className={SMALL_BUTTON}
          onClick={() => {
            setConfirming(false)
            requestAnimationFrame(() => deleteButton.current?.focus())
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setConfirming(false)
          }}
        >
          {words.cancel}
        </button>
      </span>
    )
  }
  return (
    <span className="ml-auto flex items-center gap-0.5">
      <button
        type="button"
        className={SMALL_BUTTON}
        disabled={busy}
        aria-label={words.editComment}
        onClick={() => review.setEditing(thread.id, comment.id, true)}
      >
        {words.edit}
      </button>
      <button
        ref={deleteButton}
        type="button"
        className={SMALL_BUTTON}
        disabled={busy}
        aria-label={words.deleteComment}
        onClick={() => setConfirming(true)}
      >
        {words.delete}
      </button>
    </span>
  )
}

/** Reply box, Resolve / Reopen, and the status control. */
function ThreadFooter({ thread, review }: { thread: CommentThread; review: ReviewController }) {
  const words = useT().review.thread
  const key = replyKey(thread.id)
  const open = useReviewUi(review.store, (state) => state.replies.has(thread.id))
  const replyBusy = useReviewUi(review.store, (state) => state.busy.has(key))
  const replyError = useReviewUi(review.store, (state) => state.errors.get(key))
  const focus = useReviewUi(review.store, (state) => state.focus === key)
  const statusBusy = useReviewUi(review.store, (state) => state.busy.has(threadKey(thread.id)))
  const statusError = useReviewUi(review.store, (state) => state.errors.get(threadKey(thread.id)))
  const opener = useRef<HTMLButtonElement>(null)
  const hasDraft = review.drafts.read(key).length > 0
  const resolved = isResolved(thread.status)
  const full = thread.comments.length >= 500

  // A reply box with unsent text (after a reload) stays open. While a reply is sending,
  // its optimistic comment stands in for the box.
  const showComposer = open || (hasDraft && !replyBusy)
  const suggestion = useThreadSuggestion(thread)
  return (
    <div className="mt-3 space-y-2">
      {showComposer ? (
        <Composer
          suggestion={suggestion}
          images={review.images}
          drafts={review.drafts}
          draftKey={key}
          label={words.reply}
          placeholder={words.replyPlaceholder}
          submitLabel={words.reply}
          secondary={
            resolved
              ? undefined
              : {
                  label: words.replyAndResolve,
                  onSubmit: (text) => review.reply(thread, text, { resolve: true }),
                }
          }
          busy={replyBusy}
          autoFocus={focus}
          onFocused={() => review.store.update(() => ({ focus: null }))}
          onSubmit={(text) => review.reply(thread, text)}
          onCancel={() => review.setReplyOpen(thread.id, false)}
          returnFocus={() => requestAnimationFrame(() => opener.current?.focus())}
          problem={
            replyError === undefined ? null : (
              <ProblemNote
                review={review}
                errorKey={key}
                error={replyError}
                organization={review.organization}
              />
            )
          }
          testId="reply-composer"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {!showComposer && (
          <button
            ref={opener}
            type="button"
            disabled={full}
            title={full ? words.full : undefined}
            onClick={() => review.setReplyOpen(thread.id, true)}
            className="h-7 min-w-0 flex-1 rounded-[7px] border border-border bg-canvas px-2.5 text-left text-xs text-muted hover:border-border-strong hover:text-fg disabled:opacity-50"
          >
            {words.replyOpener}
          </button>
        )}
        <span className={`flex items-center gap-2 ${showComposer ? 'ml-auto' : ''}`}>
          <button
            type="button"
            className={SMALL_BUTTON_FRAMED}
            disabled={statusBusy}
            onClick={() => review.setStatus(thread, resolved ? 'active' : 'fixed')}
          >
            {resolved ? words.reopen : words.resolve}
          </button>
          <label className="sr-only" htmlFor={`status-${thread.id}`}>
            {words.status}
          </label>
          <select
            id={`status-${thread.id}`}
            value={thread.status ?? 'unknown'}
            disabled={statusBusy}
            onChange={(event) =>
              review.setStatus(thread, event.currentTarget.value as ThreadStatus)
            }
            className="h-6 rounded-md border border-border bg-raised px-1.5 text-xs text-fg hover:border-border-strong disabled:opacity-50"
            data-testid="status-select"
          >
            {thread.status !== null && !STATUS_CHOICES.includes(thread.status) && (
              <option value={thread.status} disabled>
                {words.statuses[thread.status]}
              </option>
            )}
            {STATUS_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {words.statuses[choice]}
              </option>
            ))}
          </select>
        </span>
      </div>
      {statusError !== undefined && (
        <ProblemNote
          review={review}
          errorKey={threadKey(thread.id)}
          error={statusError}
          organization={review.organization}
        />
      )}
    </div>
  )
}

/** "Suggest change" in a reply or edit: the thread's right-side lines, when known. */
function useThreadSuggestion(thread: CommentThread): { original: readonly string[] } | undefined {
  const suggestions = useSuggestions()
  const anchor = anchorThread(thread)
  if (suggestions === null || anchor.kind !== 'line' || anchor.side !== 'additions')
    return undefined
  const original = suggestions.newSideLines(anchor.path, anchor.startLineNumber, anchor.lineNumber)
  return original === null ? undefined : { original }
}

/** A store that never changes, for read-only rendering outside a review. */
const NO_STORE = {
  get: () => EMPTY_STATE,
  update: () => {},
  subscribe: () => () => {},
}
const EMPTY_STATE = {
  composers: [],
  replies: new Set<number>(),
  editing: new Set<string>(),
  busy: new Set<string>(),
  errors: new Map<string, unknown>(),
  focus: null,
  prefilled: 0,
}

/** The first line of a comment without Markdown punctuation, for a collapsed thread. */
function plainSummary(content: string): string {
  const line = content.split('\n').find((text) => text.trim().length > 0) ?? ''
  return line
    .replace(/[`*_#>[\]()!\\]/g, '')
    .trim()
    .slice(0, 140)
}
