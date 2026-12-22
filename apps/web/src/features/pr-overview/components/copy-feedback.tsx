// "Copy feedback" in the Discussion: the reviewer picks open threads and copies exactly the
// text in the preview, for the author's coding assistant. Nothing is selected for them,
// nothing is sent, and a discussion that changes underneath must be read again first.
import type { CommentThread } from '@azdiffs/azure-devops'
import { useIsMutating } from '@tanstack/react-query'
import { useId, useMemo, useRef, useState } from 'react'
import { GHOST_BUTTON, PRIMARY_BUTTON, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'
import { type FilesScope, filesKeys, useIterations } from '../../pr-files/queries.ts'
import { anchorThread } from '../../pr-files/thread-anchors.ts'
import {
  type FeedbackSource,
  feedbackPrompt,
  firstLine,
  openThreads,
  publishedComments,
  reportedPosition,
} from '../../pr-review/feedback.ts'
import { repositoryLabel, usePullRequestPage } from '../../pull-request/pull-request-layout.tsx'
import { WideDialog } from './wide-dialog.tsx'

const NO_THREADS: readonly never[] = []

export function CopyFeedback({
  scope,
  threads = NO_THREADS,
}: {
  scope: FilesScope
  /** Every thread of the pull request, file threads included; undefined until loaded. */
  threads: readonly CommentThread[] | undefined
}) {
  const words = useT().feedback
  const [open, setOpen] = useState(false)
  const available = useMemo(() => openThreads(threads), [threads])
  if (available.length === 0 && !open) return null
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={SMALL_BUTTON}
        data-testid="copy-feedback"
      >
        {words.open}
      </button>
      {open && <FeedbackDialog scope={scope} threads={available} onClose={() => setOpen(false)} />}
    </>
  )
}

function FeedbackDialog({
  scope,
  threads,
  onClose,
}: {
  scope: FilesScope
  threads: readonly CommentThread[]
  onClose(): void
}) {
  const t = useT()
  const words = t.feedback
  const { pullRequest } = usePullRequestPage()
  const latest = useIterations(pullRequest.supportsIterations ? scope : null).data?.at(-1)
  // A comment being sent, edited or resolved here would change the text right after.
  const saving = useIsMutating({ mutationKey: filesKeys.allThreads(scope) }) > 0
  const preview = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const previewId = useId()
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  /** What the reviewer last chose or read: another text since then is one they did not see. */
  const [read, setRead] = useState('')
  const [copy, setCopy] = useState<{ text: string; done: boolean } | null>(null)

  const source: FeedbackSource = {
    repository: repositoryLabel(pullRequest),
    pullRequestId: pullRequest.pullRequestId,
    sourceBranch: pullRequest.sourceBranch,
    update: latest === undefined ? null : { id: latest.id, commit: latest.sourceCommit },
  }
  const among = (ids: ReadonlySet<number>) => threads.filter((thread) => ids.has(thread.id))
  const chosen = among(selected)
  const text = chosen.length === 0 ? '' : feedbackPrompt(source, chosen, words)
  /** The text and what it does not say: each thread's status. */
  const versionOf = (ids: ReadonlySet<number>) => {
    const list = among(ids)
    return list.length === 0
      ? ''
      : JSON.stringify([feedbackPrompt(source, list, words), list.map((entry) => entry.status)])
  }
  const changed = versionOf(selected) !== read
  const removed = selected.size - chosen.length
  const choose = (ids: ReadonlySet<number>) => {
    // Threads that left the discussion are dropped with the next choice.
    const present = new Set(among(ids).map((thread) => thread.id))
    setSelected(present)
    setRead(versionOf(present))
    setCopy(null)
  }
  const toggle = (id: number) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    choose(next)
  }
  const copyText = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopy({ text, done: true }),
      () => {
        setCopy({ text, done: false })
        preview.current?.focus()
        preview.current?.select()
      },
    )
  const copied = copy !== null && copy.text === text ? copy : null

  return (
    <WideDialog
      title={words.open}
      note={words.note}
      closeLabel={words.close}
      width="64rem"
      onClose={onClose}
      testId="feedback-dialog"
    >
      <div className="azd-scrollbar grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby={listId} className="flex min-w-0 flex-col">
          <p className="mb-3 text-muted">{words.intro}</p>
          <div className="flex items-center gap-2">
            <h3 id={listId} className="font-medium text-fg">
              {words.threads}
            </h3>
            <span className="text-xs tabular-nums text-muted" data-testid="feedback-count">
              {words.selected(chosen.length, threads.length)}
            </span>
            {threads.length > 1 && (
              <button
                type="button"
                className={`${GHOST_BUTTON} ml-auto`}
                onClick={() =>
                  choose(
                    chosen.length === threads.length
                      ? new Set()
                      : new Set(threads.map((thread) => thread.id)),
                  )
                }
              >
                {chosen.length === threads.length ? words.selectNone : words.selectAll}
              </button>
            )}
          </div>
          {threads.length === 0 ? (
            <p className="mt-2 text-muted">{words.noneLeft}</p>
          ) : (
            <ul className="azd-scrollbar mt-2 max-h-[min(46dvh,30rem)] overflow-y-auto rounded-[10px] border border-border">
              {threads.map((thread) => (
                <li key={thread.id} className="border-t border-border first:border-t-0">
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-hover has-focus-visible:bg-hover">
                    <input
                      type="checkbox"
                      checked={selected.has(thread.id)}
                      onChange={() => toggle(thread.id)}
                      className="mt-[3px] size-3.5 shrink-0 accent-[var(--azd-accent)]"
                      data-testid="feedback-thread"
                      data-thread={thread.id}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-fg">{firstLine(thread)}</span>
                      <span className="block text-xs break-words text-muted">
                        {reportedPosition(anchorThread(thread), words.position)} ·{' '}
                        {words.comments(publishedComments(thread).length)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex min-w-0 flex-col">
          <label htmlFor={previewId} className="font-medium text-fg">
            {words.preview}
          </label>
          <textarea
            ref={preview}
            id={previewId}
            readOnly={true}
            value={text}
            placeholder={words.empty}
            className="azd-scrollbar mt-2 h-[min(52dvh,34rem)] w-full resize-none rounded-[10px] border border-border bg-canvas px-3 py-2.5 font-mono text-xs leading-[1.6] text-fg focus:border-[var(--azd-focus)] focus:outline-none"
            data-testid="feedback-preview"
          />
        </section>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-5 py-3">
        <div role="status" className="min-w-0 flex-1 basis-72 text-xs text-muted">
          {changed ? (
            <p className="text-warning">
              {removed > 0 && `${words.removed(removed)} `}
              {words.changed}
            </p>
          ) : copied !== null ? (
            <p className={copied.done ? 'text-added' : 'text-warning'}>
              {copied.done ? words.copied : words.copyFailed}
            </p>
          ) : saving ? (
            <p>{words.paused}</p>
          ) : (
            <p>{words.reminder}</p>
          )}
        </div>
        {changed && (
          <button
            type="button"
            className={SMALL_BUTTON}
            onClick={() => choose(selected)}
            data-testid="feedback-confirm"
          >
            {words.confirm}
          </button>
        )}
        <button
          type="button"
          className={PRIMARY_BUTTON}
          disabled={chosen.length === 0 || changed || saving}
          onClick={() => void copyText()}
          data-testid="copy-prompt"
        >
          {words.copy}
        </button>
      </footer>
    </WideDialog>
  )
}
