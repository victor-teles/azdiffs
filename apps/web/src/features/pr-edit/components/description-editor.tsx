// The pull request description, edited with the comment composer (Plan 020): the same
// toolbar, preview, shortcuts and image upload. The text is a draft until it is saved, so a
// reload reopens the editor with it. The description it was started from is kept beside it,
// so a restored draft still notices someone else's edit. Over 4,000 characters it cannot be
// saved.
import type { PullRequest } from '@azdiffs/azure-devops'
import { useEffect, useState } from 'react'
import { useLocale, useT } from '../../../i18n/index.ts'
import { DESCRIPTION_BASE_KEY, DESCRIPTION_DRAFT_KEY } from '../../pr-review/anchors.ts'
import { Composer } from '../../pr-review/components/composer.tsx'
import type { ReviewController } from '../../pr-review/review-controller.tsx'
import { usePullRequestPage } from '../../pull-request/pull-request-layout.tsx'
import { credentialMethod } from '../../session/session.ts'
import { descriptionCount } from '../edit-text.ts'
import { useSaveText } from '../use-save-text.ts'
import { describeEditError } from '../write-problems.ts'
import { ChangedNotice } from './changed-notice.tsx'

/** Whether a description draft from before a reload is waiting. */
export function hasDescriptionDraft(review: ReviewController): boolean {
  return review.drafts.read(DESCRIPTION_DRAFT_KEY).length > 0
}

export function DescriptionEditor({
  pullRequest,
  review,
  onClose,
}: {
  pullRequest: PullRequest
  review: ReviewController
  /** After a save or a cancel; focus goes back to the opener. */
  onClose(): void
}) {
  const words = useT().overview.edit
  const { location, scope } = usePullRequestPage()
  const saver = useSaveText(location, scope)
  // The description the edit started from: what decision 6 compares with. For a restored
  // draft that is the one kept with it, not today's, which may already be someone else's.
  // A draft with none kept reads as '', so a save asks instead of overwriting.
  const [base] = useState(() =>
    hasDescriptionDraft(review)
      ? review.drafts.read(DESCRIPTION_BASE_KEY)
      : pullRequest.description,
  )
  useEffect(() => review.drafts.write(DESCRIPTION_BASE_KEY, base), [review.drafts, base])
  const [problem, setProblem] = useState<(() => string) | null>(null)
  const [theirs, setTheirs] = useState<string | null>(null)

  const close = () => {
    review.drafts.clear(DESCRIPTION_DRAFT_KEY)
    review.drafts.clear(DESCRIPTION_BASE_KEY)
    onClose()
  }

  const submit = (text: string, force: boolean) => {
    if (descriptionCount(text).over) return
    setProblem(null)
    saver.save(
      { field: 'description', base, next: text, force },
      {
        onSuccess: (outcome) => {
          if (outcome.kind === 'changed') {
            setTheirs(outcome.theirs)
            return
          }
          close()
        },
        onError: (error) => {
          const method = credentialMethod(location.organization)
          setProblem(
            () => () =>
              describeEditError(error, { repository: pullRequest.repository.name, method }),
          )
        },
      },
    )
  }

  return (
    <Composer
      drafts={review.drafts}
      draftKey={DESCRIPTION_DRAFT_KEY}
      label={words.descriptionLabel}
      initialText={base}
      submitLabel={words.save}
      secondary={
        theirs === null
          ? undefined
          : { label: words.saveAnyway, onSubmit: (text) => submit(text, true) }
      }
      onSubmit={(text) => submit(text, false)}
      onCancel={close}
      busy={saver.busy}
      problem={
        problem !== null ? (
          <p role="alert" className="text-xs text-danger" data-testid="description-problem">
            {problem()}
          </p>
        ) : theirs !== null ? (
          <ChangedNotice theirs={theirs} />
        ) : null
      }
      autoFocus={true}
      testId="description-composer"
      images={review.images}
      allowEmpty={true}
      canSubmit={(text) => !descriptionCount(text).over}
      footer={(text) => <DescriptionCount text={text} />}
    />
  )
}

function DescriptionCount({ text }: { text: string }) {
  const words = useT().overview.edit
  const locale = useLocale()
  const count = descriptionCount(text)
  if (!count.near) return null
  const format = new Intl.NumberFormat(locale)
  return (
    <span
      className={`text-xs tabular-nums ${count.over ? 'font-medium text-danger' : 'text-muted'}`}
      data-testid="description-count"
    >
      {words.count(format.format(count.length), format.format(count.limit))}
      {count.over && ` · ${words.tooLong}`}
    </span>
  )
}
