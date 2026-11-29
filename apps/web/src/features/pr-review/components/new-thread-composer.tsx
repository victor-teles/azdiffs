// The composer of a new thread, rendered in the diff as an annotation under its line (or
// above the file for a file comment).

import { useT } from '../../../i18n/index.ts'
import type { ComposerEntry } from '../anchors.ts'
import { describeAnchor } from '../anchors.ts'
import { useReview } from '../review-controller.tsx'
import { useReviewUi } from '../review-store.ts'
import { useSuggestions } from '../suggestion-context.tsx'
import { Composer } from './composer.tsx'
import { ProblemNote } from './problem-note.tsx'

export function NewThreadComposer({
  entry,
  returnFocus,
}: {
  entry: ComposerEntry
  returnFocus?(): void
}) {
  const review = useReview()
  if (review === null) return null
  return <NewThreadComposerBody entry={entry} review={review} returnFocus={returnFocus} />
}

function NewThreadComposerBody({
  entry,
  review,
  returnFocus,
}: {
  entry: ComposerEntry
  review: NonNullable<ReturnType<typeof useReview>>
  returnFocus: (() => void) | undefined
}) {
  const t = useT()
  const busy = useReviewUi(review.store, (state) => state.busy.has(entry.key))
  const error = useReviewUi(review.store, (state) => state.errors.get(entry.key))
  const focus = useReviewUi(review.store, (state) => state.focus === entry.key)
  const suggestions = useSuggestions()
  const { anchor } = entry
  // Suggestions replace right-side lines only (as in Azure DevOps).
  const original =
    suggestions !== null && anchor.kind === 'line' && anchor.side === 'additions'
      ? suggestions.newSideLines(anchor.path, anchor.startLine, anchor.endLine)
      : null
  return (
    <div data-composer-key={entry.key}>
      <Composer
        drafts={review.drafts}
        images={review.images}
        draftKey={entry.key}
        label={describeAnchor(entry.anchor)}
        submitLabel={t.review.newThread.submit}
        busy={busy}
        autoFocus={focus}
        onFocused={() => review.store.update(() => ({ focus: null }))}
        onSubmit={(text) => review.submitComposer(entry, text)}
        onCancel={() => review.closeComposer(entry.key)}
        {...(returnFocus === undefined ? {} : { returnFocus })}
        problem={
          error === undefined ? null : (
            <ProblemNote
              review={review}
              errorKey={entry.key}
              error={error}
              organization={review.organization}
            />
          )
        }
        testId="new-thread-composer"
        suggestion={original === null ? undefined : { original }}
      />
    </div>
  )
}
