// One point of a review: a changed line, what may be wrong with it and how to check, and the
// way to tell the author: a comment on that line, written in advance for the reviewer to
// edit. Nothing is published without their click, and no point is presented as confirmed.
import { useRef } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { describeAnchor, newThreadKey } from '../pr-review/anchors.ts'
import { Composer } from '../pr-review/components/composer.tsx'
import { ProblemNote } from '../pr-review/components/problem-note.tsx'
import { type ReviewController, useReview } from '../pr-review/review-controller.tsx'
import { useReviewUi } from '../pr-review/review-store.ts'
import { commentDraft } from './comment-draft.ts'
import type { Impact } from './guide.ts'
import { type GuideRecord, toggleMark } from './guide-store.ts'
import type { Point } from './points.ts'
import { GuideLinkButton } from './review-map-view.tsx'
import { TEXT_LINK } from './story-view.tsx'

export const IMPACT_TONE: Readonly<Record<Impact, string>> = {
  high: 'text-danger',
  medium: 'text-warning',
  low: 'text-muted',
}

export type PointState = 'open' | 'commented' | 'dismissed'

export function ReviewPoint({
  record,
  point,
  state,
}: {
  record: GuideRecord
  point: Point
  state: PointState
}) {
  const words = useT().guide.points
  const review = useReview()
  const card = useRef<HTMLLIElement>(null)
  const { line } = point
  // The pressed button goes away with the change: the focus stays on its point.
  const keepFocus = () => requestAnimationFrame(() => card.current?.focus())
  const toggle = () => {
    toggleMark(record, 'dismissed', point.id)
    keepFocus()
  }
  return (
    <li
      ref={card}
      tabIndex={-1}
      className="rounded-[10px] border border-border px-3 py-2.5"
      data-testid="point"
      data-state={state}
    >
      {state === 'open' ? (
        <OpenPoint
          point={point}
          actions={
            review === null ? null : (
              <CommentOnLine review={review} point={point} onSent={keepFocus}>
                <GuideLinkButton
                  record={record}
                  target={{ kind: 'line', line }}
                  testId="point-code"
                >
                  {words.viewCode}
                </GuideLinkButton>
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={toggle}
                  data-testid="point-dismiss"
                >
                  {words.dismiss}
                </button>
              </CommentOnLine>
            )
          }
        />
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
            <span className="font-medium">
              {state === 'commented' ? `✓ ${words.commented}` : words.dismissed}
            </span>
            <Place point={point} />
          </p>
          <p className="mt-0.5 text-[13px] break-words text-fg">{titleOf(point)}</p>
          <p className="mt-0.5 text-xs">
            {state === 'commented' ? (
              <GuideLinkButton
                record={record}
                target={{ kind: 'line', line }}
                className={TEXT_LINK}
                testId="point-comment-link"
              >
                {words.viewComment}
              </GuideLinkButton>
            ) : (
              <button
                type="button"
                className={TEXT_LINK}
                onClick={toggle}
                data-testid="point-reopen"
              >
                {words.reopen}
              </button>
            )}
          </p>
        </>
      )}
    </li>
  )
}

function titleOf({ findings, toRead }: Point): string {
  return findings[0]?.title ?? toRead?.why ?? ''
}

function Place({ point: { line } }: { point: Point }) {
  const name = line.path.slice(line.path.lastIndexOf('/') + 1)
  return (
    <span className="min-w-0 font-mono text-xs break-all text-muted" title={line.path}>
      {name}:{line.line}
    </span>
  )
}

/** What the analysis says about the line, the line itself, and `actions`. */
function OpenPoint({ point, actions }: { point: Point; actions: React.ReactNode }) {
  const t = useT().guide
  const words = t.points
  const { findings, toRead, line } = point
  return (
    <>
      {findings.map((finding, index) => (
        <div key={finding.id} className={index === 0 ? '' : 'mt-2.5'}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className={`font-medium ${IMPACT_TONE[finding.impact]}`}>
              {t.impact[finding.impact]}
            </span>
            <span className="text-muted">{t.category[finding.category]}</span>
            {index === 0 && <Place point={point} />}
          </p>
          <h5 className="mt-0.5 text-[13px] font-medium break-words text-fg-strong">
            {finding.title}
          </h5>
          <p className="mt-0.5 text-[13px] break-words text-fg">
            {finding.trigger} {finding.consequence}
          </p>
          <p className="mt-0.5 text-[13px] break-words text-muted">
            {words.verify}: {finding.verify}
          </p>
        </div>
      ))}
      {toRead !== null && (
        <div className={findings.length === 0 ? '' : 'mt-2.5'}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="font-medium text-warning">{words.toRead}</span>
            <span className="text-muted">{words.topic[toRead.topic]}</span>
            {findings.length === 0 && <Place point={point} />}
          </p>
          <h5 className="mt-0.5 text-[13px] font-medium break-words text-fg-strong">
            {toRead.why}
          </h5>
        </div>
      )}
      <pre
        className="azd-scrollbar mt-2 overflow-x-auto rounded-[7px] border border-border bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg"
        data-testid="point-quote"
      >
        <span
          aria-hidden="true"
          className={line.side === 'additions' ? 'text-added' : 'text-deleted'}
        >
          {line.side === 'additions' ? '+ ' : '− '}
        </span>
        {line.quote.trim()}
      </pre>
      {actions}
    </>
  )
}

/** "Comment on the line" beside the point's other actions, or the comment being written. */
function CommentOnLine({
  review,
  point,
  onSent,
  children,
}: {
  review: ReviewController
  point: Point
  onSent(): void
  children: React.ReactNode
}) {
  const t = useT()
  const words = t.guide.points
  const { path, side, line, quote } = point.line
  const anchor = { kind: 'line', path, side, startLine: line, endLine: line } as const
  // The same draft as in Files: a text that was edited there or here is found in both.
  const key = newThreadKey(anchor, 0)
  const { store } = review
  const writing = useReviewUi(store, (state) => state.composers.some((open) => open.key === key))
  const sending = useReviewUi(store, (state) => state.busy.has(key))
  const error = useReviewUi(store, (state) => state.errors.get(key))
  const focus = useReviewUi(store, (state) => state.focus === key)
  const opener = useRef<HTMLButtonElement>(null)
  if (sending) {
    return (
      <p role="status" className="mt-2 text-xs text-muted">
        {words.sending}
      </p>
    )
  }
  if (!writing) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          ref={opener}
          type="button"
          className={`${SMALL_BUTTON} font-medium`}
          disabled={review.me === null}
          onClick={() => review.openComposer(anchor)}
          data-testid="point-comment"
        >
          {words.comment}
        </button>
        {children}
      </div>
    )
  }
  return (
    <div className="mt-2">
      <p className="mb-1.5 text-xs text-muted">{words.suggested}</p>
      <Composer
        drafts={review.drafts}
        images={review.images}
        draftKey={key}
        label={describeAnchor(anchor)}
        initialText={commentDraft(point)}
        submitLabel={t.review.newThread.submit}
        busy={false}
        autoFocus={focus}
        onFocused={() => store.update(() => ({ focus: null }))}
        onSubmit={(text) => {
          review.submitComposer({ key, anchor }, text, quote)
          onSent()
        }}
        onCancel={() => review.closeComposer(key)}
        returnFocus={() => requestAnimationFrame(() => opener.current?.focus())}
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
        testId="point-composer"
      />
    </div>
  )
}
