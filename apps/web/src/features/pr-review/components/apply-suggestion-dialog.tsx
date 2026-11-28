// The confirmation before a suggestion is committed: what changes where, the commit
// message, and whether the thread is resolved. One submit per confirmation.
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { useT } from '../../../i18n/index.ts'
import { Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../pr-merge/components/modal.tsx'

export function ApplySuggestionDialog({
  path,
  where,
  branch,
  defaultMessage,
  canResolve,
  busy,
  problem,
  onConfirm,
  onClose,
}: {
  path: string
  /** "Line 30", "Lines 30–32". */
  where: string
  branch: string
  defaultMessage: string
  /** The thread is not resolved yet. */
  canResolve: boolean
  busy: boolean
  problem: ReactNode
  onConfirm(choices: { message: string; resolve: boolean }): void
  onClose(): void
}) {
  const words = useT().review.applyDialog
  const titleId = useId()
  const messageId = useId()
  const [message, setMessage] = useState(defaultMessage)
  const [resolve, setResolve] = useState(true)
  const empty = message.trim().length === 0

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || empty) return
    onConfirm({ message: message.trim(), resolve: canResolve && resolve })
  }

  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose} testId="apply-suggestion-dialog">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 id={titleId} className="text-[16px] font-semibold text-fg-strong">
            {words.title}
          </h2>
          <p className="mt-1 text-[13px] text-muted">{words.intro}</p>
        </div>

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-[8px] bg-raised px-3 py-2 text-[13px]">
          <dt className="text-muted">{words.file}</dt>
          <dd className="truncate font-mono text-xs leading-5 text-fg" title={path}>
            {path}
          </dd>
          <dt className="text-muted">{words.lines}</dt>
          <dd className="tabular-nums text-fg">{where}</dd>
          <dt className="text-muted">{words.branch}</dt>
          <dd className="truncate font-mono text-xs leading-5 text-fg" title={branch}>
            {branch}
          </dd>
        </dl>

        <div className="space-y-1">
          <label htmlFor={messageId} className="block text-xs font-medium text-muted">
            {words.message}
          </label>
          <textarea
            id={messageId}
            value={message}
            disabled={busy}
            onChange={(event) => setMessage(event.target.value)}
            rows={4}
            className="w-full resize-y rounded-[8px] border border-border bg-canvas px-2.5 py-2 font-mono text-xs text-fg focus:border-[var(--azd-focus)] focus:outline-none disabled:opacity-60"
          />
        </div>

        {canResolve && (
          <label className="flex items-start gap-2.5 text-[13px] text-fg">
            <input
              type="checkbox"
              checked={resolve}
              disabled={busy}
              onChange={(event) => setResolve(event.target.checked)}
              className="mt-0.5 accent-[var(--azd-accent)]"
            />
            {words.resolveThread}
          </label>
        )}

        {problem}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
            {words.cancel}
          </button>
          <button
            type="submit"
            disabled={busy || empty}
            className={PRIMARY_BUTTON}
            data-testid="apply-suggestion-confirm"
          >
            {busy ? words.committing : words.confirm}
          </button>
        </div>
      </form>
    </Modal>
  )
}
