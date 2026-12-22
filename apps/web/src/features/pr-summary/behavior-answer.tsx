// The reviewer's answer for one behavior: it looks right, they tried it, or they asked the
// author. An answer is a note for this analysis only: it is no vote and writes nothing.
// "Ask the author" puts the question in the discussion's draft; the reviewer edits and sends
// it, and only a comment that was published counts as asked.
import { useEffect, useState } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { PULL_REQUEST_COMPOSER_KEY } from '../pr-review/anchors.ts'
import { type ReviewController, useReview } from '../pr-review/review-controller.tsx'
import { useReviewUi } from '../pr-review/review-store.ts'
import { usePullRequestNavigate } from '../pull-request/links.tsx'
import { usePullRequestPage } from '../pull-request/pull-request-layout.tsx'
import { askText } from './ask-author.ts'
import type { GuideGroup } from './guide.ts'
import {
  type Answer,
  answerBehavior,
  type GuideRecord,
  updateGuideSession,
  useGuideSession,
} from './guide-store.ts'

const ANSWER_BUTTON = `${SMALL_BUTTON} aria-pressed:border-border-strong aria-pressed:bg-[var(--azd-selected)] aria-pressed:text-fg-strong`

export function BehaviorAnswer({
  record,
  group,
  unopened,
}: {
  record: GuideRecord
  group: GuideGroup
  /** Entries of "Read this in code" that were not opened from here. */
  unopened: number
}) {
  const words = useT().guide.answer
  const review = useReview()
  const { answers } = useGuideSession(record)
  const answer = answers.get(group.id)
  const total = record.guide.groups.length
  const toggle = (value: Exclude<Answer, 'asked'>) =>
    answerBehavior(record, group.id, answer === value ? null : value)
  return (
    <div className="mt-3 border-t border-border pt-3" data-testid="answer">
      <div className="flex flex-wrap items-center gap-1.5">
        {/* biome-ignore lint/a11y/useSemanticElements: toolbar-sized toggles, not a form fieldset. */}
        <div role="group" aria-label={words.label} className="flex flex-wrap gap-1.5">
          {(['right', 'tried'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={answer === value}
              onClick={() => toggle(value)}
              title={words.note}
              className={ANSWER_BUTTON}
              data-testid={`answer-${value}`}
            >
              {words[value]}
            </button>
          ))}
          {review !== null && (
            <AskAuthor key={group.id} record={record} group={group} review={review} />
          )}
        </div>
        <p role="status" className="ml-auto text-xs tabular-nums text-muted" data-testid="answered">
          {answers.size === total ? words.all(unopened) : words.progress(answers.size, total)}
        </p>
      </div>
    </div>
  )
}

function AskAuthor({
  record,
  group,
  review,
}: {
  record: GuideRecord
  group: GuideGroup
  review: ReviewController
}) {
  const words = useT().guide.answer
  const { location, shortForm } = usePullRequestPage()
  const go = usePullRequestNavigate(location, shortForm)
  const { answers, asking } = useGuideSession(record)
  const [blocked, setBlocked] = useState(false)
  const sending = useReviewUi(review.store, (state) => state.busy.has(PULL_REQUEST_COMPOSER_KEY))
  const openDiscussion = () => {
    setBlocked(false)
    review.store.update((state) => ({
      focus: PULL_REQUEST_COMPOSER_KEY,
      prefilled: state.prefilled + 1,
    }))
    go({ tab: 'discussion' })
  }
  const ask = () => {
    const unsent = review.drafts.read(PULL_REQUEST_COMPOSER_KEY).length > 0
    // Another comment is being written: it stays as it is, and the reviewer decides.
    if (unsent && asking !== group.id) {
      setBlocked(true)
      return
    }
    if (!unsent) {
      review.drafts.write(PULL_REQUEST_COMPOSER_KEY, askText(group))
      updateGuideSession(record, { asking: group.id })
    }
    openDiscussion()
  }
  return (
    <>
      <button
        type="button"
        disabled={sending}
        onClick={ask}
        className={SMALL_BUTTON}
        data-testid="answer-ask"
      >
        {answers.get(group.id) === 'asked' ? words.askAgain : words.ask}
      </button>
      {blocked && (
        <p
          role="alert"
          className="flex w-full flex-wrap items-center gap-2 text-xs text-fg"
          data-testid="ask-blocked"
        >
          {words.unsent}
          <button type="button" className={SMALL_BUTTON} onClick={openDiscussion}>
            {words.openUnsent}
          </button>
        </p>
      )}
    </>
  )
}

/**
 * Marks the behavior that is being asked about as asked once the comment is published. A
 * failed one keeps waiting with its text; a discarded one was not asked.
 */
export function useAskedAnswer(record: GuideRecord): void {
  const review = useReview()
  const { asking } = useGuideSession(record)
  useEffect(() => {
    if (review === null || asking === null) return
    const { store, drafts } = review
    let sending = false
    return store.subscribe(() => {
      const { busy, errors } = store.get()
      if (busy.has(PULL_REQUEST_COMPOSER_KEY)) {
        sending = true
        return
      }
      const published = sending && !errors.has(PULL_REQUEST_COMPOSER_KEY)
      sending = false
      if (published) answerBehavior(record, asking, 'asked')
      if (published || drafts.read(PULL_REQUEST_COMPOSER_KEY).length === 0) {
        updateGuideSession(record, { asking: null })
      }
    })
  }, [record, review, asking])
}
