// The Overview's title, edited in place (Plan 020): a pencil next to the heading turns it
// into a field with the same type, so the page does not jump. Enter saves, Esc cancels.
// The heading shows what Azure DevOps answered, never the text before it did.
import type { PullRequest } from '@azdiffs/azure-devops'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  IconButton,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SMALL_BUTTON,
} from '../../../components/ui/controls.tsx'
import { PencilIcon } from '../../../components/ui/icons.tsx'
import { messages, useT } from '../../../i18n/index.ts'
import { usePullRequestPage } from '../../pull-request/pull-request-layout.tsx'
import { credentialMethod } from '../../session/session.ts'
import { normalizeTitle } from '../edit-text.ts'
import { useSaveText } from '../use-save-text.ts'
import { describeEditError } from '../write-problems.ts'
import { ChangedNotice } from './changed-notice.tsx'

const HEADING =
  'text-[28px] leading-[1.2] font-semibold tracking-[-0.02em] text-fg-strong [text-wrap:balance]'

export function PullRequestTitle({
  pullRequest,
  editable,
}: {
  pullRequest: PullRequest
  editable: boolean
}) {
  const words = useT().overview.edit
  const [editing, setEditing] = useState(false)
  const pencil = useRef<HTMLButtonElement>(null)
  const id = (
    <span className="font-normal text-muted tabular-nums">#{pullRequest.pullRequestId}</span>
  )

  if (editing && editable) {
    return (
      <TitleForm
        pullRequest={pullRequest}
        idTag={id}
        onClose={() => {
          setEditing(false)
          requestAnimationFrame(() => pencil.current?.focus())
        }}
      />
    )
  }
  return (
    <div className="flex items-start gap-2">
      <h1 className={`min-w-0 flex-1 ${HEADING}`}>
        {pullRequest.title} {id}
      </h1>
      {editable && (
        <IconButton
          ref={pencil}
          label={words.editTitle}
          size="sm"
          className="mt-1"
          onClick={() => setEditing(true)}
          data-testid="edit-title"
        >
          <PencilIcon className="size-4" />
        </IconButton>
      )}
    </div>
  )
}

function TitleForm({
  pullRequest,
  idTag,
  onClose,
}: {
  pullRequest: PullRequest
  idTag: ReactNode
  onClose(): void
}) {
  const words = useT().overview.edit
  const { location, scope } = usePullRequestPage()
  const saver = useSaveText(location, scope)
  // The title the edit started from: what decision 6 compares with.
  const [base] = useState(pullRequest.title)
  const [text, setText] = useState(pullRequest.title)
  const [problem, setProblem] = useState<(() => string) | null>(null)
  const [theirs, setTheirs] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])

  const submit = (force: boolean) => {
    if (saver.busy) return
    const next = normalizeTitle(text)
    if (next.length === 0) {
      setProblem(() => () => messages().overview.edit.titleRequired)
      return
    }
    if (next === normalizeTitle(base) && !force) {
      onClose()
      return
    }
    setProblem(null)
    saver.save(
      { field: 'title', base, next, force },
      {
        onSuccess: (outcome) => {
          if (outcome.kind === 'changed') setTheirs(outcome.theirs)
          else onClose()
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
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saver.busy) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
      className="space-y-2"
      data-testid="title-editor"
    >
      <div className="flex items-baseline gap-2">
        <input
          ref={field}
          aria-label={words.titleLabel}
          aria-invalid={problem !== null}
          value={text}
          disabled={saver.busy}
          onChange={(event) => {
            setText(event.currentTarget.value)
            setProblem(null)
          }}
          className={`min-w-0 flex-1 rounded-[7px] border border-border bg-surface px-2 ${HEADING} focus:border-[var(--azd-focus)] focus:outline-none disabled:opacity-60`}
          data-testid="title-field"
        />
        {idTag}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saver.busy} className={PRIMARY_BUTTON}>
          {saver.busy ? words.saving : words.save}
        </button>
        <button type="button" disabled={saver.busy} onClick={onClose} className={SECONDARY_BUTTON}>
          {words.cancel}
        </button>
        {saver.busy && (
          <span role="status" className="sr-only">
            {words.saving}
          </span>
        )}
      </div>
      {problem !== null && (
        <p role="alert" className="text-[13px] text-danger" data-testid="title-problem">
          {problem()}
        </p>
      )}
      {theirs !== null && (
        <ChangedNotice
          theirs={theirs}
          saveAnyway={
            <button
              type="button"
              className={SMALL_BUTTON}
              disabled={saver.busy}
              onClick={() => submit(true)}
              data-testid="save-anyway"
            >
              {words.saveAnyway}
            </button>
          }
        />
      )}
    </form>
  )
}
