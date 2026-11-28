// The dialog behind Complete and Set auto-complete: merge type (only what the branch
// policy allows), delete the source branch, complete linked work items, commit message.
import {
  type CompletionChoices,
  defaultMergeCommitMessage,
  type MergeStrategy,
  type PullRequest,
  strategyTakesCommitMessage,
} from '@azdiffs/azure-devops'
import { type FormEvent, useId, useState } from 'react'
import { STALE_COMMIT_MESSAGE, shortCommit } from '../completion-state.ts'
import {
  initialMergeStrategy,
  MERGE_STRATEGY_LABELS,
  MERGE_STRATEGY_PHRASES,
} from '../strategies.ts'
import { Modal, PRIMARY_BUTTON, SECONDARY_BUTTON } from './modal.tsx'

export type CompletionMode = 'complete' | 'auto-complete'

const DELETE_BRANCH_KEY = 'azdiffs.merge.deleteSourceBranch:'

/** The last "delete the source branch" choice for a repository (default off). */
function readDeleteBranch(repositoryId: string): boolean {
  try {
    return window.localStorage.getItem(`${DELETE_BRANCH_KEY}${repositoryId}`) === '1'
  } catch {
    return false
  }
}

function saveDeleteBranch(repositoryId: string, value: boolean): void {
  try {
    window.localStorage.setItem(`${DELETE_BRANCH_KEY}${repositoryId}`, value ? '1' : '0')
  } catch {
    // Storage disabled: the choice is simply not remembered.
  }
}

export function CompletionDialog({
  mode,
  pullRequest,
  commitId,
  allowed,
  policyRestricts,
  resolutionsRestrict = false,
  hasWorkItems,
  busy,
  onConfirm,
  onClose,
}: {
  mode: CompletionMode
  /** The pull request as last read: a newer source commit makes completion stale. */
  pullRequest: PullRequest
  /** The source commit shown when the dialog opened; the only one ever sent. */
  commitId: string | null
  allowed: readonly MergeStrategy[]
  /** The branch policy limits the merge types. */
  policyRestricts: boolean
  /** Conflict resolutions are saved: only merge types that keep them are offered. */
  resolutionsRestrict?: boolean
  hasWorkItems: boolean
  busy: boolean
  onConfirm(choices: CompletionChoices): void
  onClose(): void
}) {
  const titleId = useId()
  const messageId = useId()
  const [strategy, setStrategy] = useState<MergeStrategy>(() =>
    initialMergeStrategy(allowed, pullRequest.completionOptions?.mergeStrategy ?? null),
  )
  const [deleteBranch, setDeleteBranch] = useState(() =>
    readDeleteBranch(pullRequest.repository.id),
  )
  const [transition, setTransition] = useState(false)
  const [message, setMessage] = useState(() =>
    defaultMergeCommitMessage(pullRequest.pullRequestId, pullRequest.title),
  )

  const complete = mode === 'complete'
  const missingCommit = complete && commitId === null
  const stale = complete && commitId !== null && pullRequest.lastMergeSourceCommit !== commitId
  const noStrategy = allowed.length === 0
  const source = pullRequest.sourceBranch
  const target = pullRequest.targetBranch

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || stale || missingCommit || noStrategy) return
    saveDeleteBranch(pullRequest.repository.id, deleteBranch)
    onConfirm({
      mergeStrategy: strategy,
      deleteSourceBranch: deleteBranch,
      transitionWorkItems: hasWorkItems && transition,
      mergeCommitMessage: strategyTakesCommitMessage(strategy) ? message : null,
    })
  }

  const summary = `Merge ${source} into ${target} with ${MERGE_STRATEGY_PHRASES[strategy]}.`
  return (
    <Modal
      titleId={titleId}
      busy={busy}
      onClose={onClose}
      testId={complete ? 'complete-dialog' : 'auto-complete-dialog'}
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 id={titleId} className="text-[16px] font-semibold text-fg-strong">
            {complete ? 'Complete pull request' : 'Set auto-complete'}
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            {complete
              ? 'Merging cannot be undone.'
              : 'Azure DevOps completes the pull request once every required check passes.'}
          </p>
        </div>

        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-xs font-medium text-muted">Merge type</legend>
          {allowed.map((option) => (
            <label
              key={option}
              className="flex h-9 items-center gap-2.5 rounded-[8px] border border-border px-3 text-[13px] text-fg hover:bg-hover has-[:checked]:border-border-strong has-[:checked]:bg-[var(--azd-selected)]"
            >
              <input
                type="radio"
                name="merge-strategy"
                value={option}
                checked={strategy === option}
                onChange={() => setStrategy(option)}
                className="accent-[var(--azd-accent)]"
              />
              {MERGE_STRATEGY_LABELS[option]}
            </label>
          ))}
          {resolutionsRestrict && !noStrategy && (
            <p className="pt-0.5 text-xs text-muted" data-testid="strategy-resolutions-note">
              Rebase can't keep conflict resolutions, so it isn't offered.
            </p>
          )}
          {noStrategy && (
            <p role="alert" className="text-[13px] text-danger" data-testid="strategy-none">
              The branch policy for {target} allows only rebase, which can't keep conflict
              resolutions. Complete this pull request in Azure DevOps or resolve the conflicts in a
              branch instead.
            </p>
          )}
          {policyRestricts && !noStrategy && (
            <p className="pt-0.5 text-xs text-muted" data-testid="strategy-policy-note">
              The branch policy for {target} allows{' '}
              {allowed.length === 1 ? 'only this merge type' : 'only these merge types'}.
            </p>
          )}
        </fieldset>

        <div className="space-y-1.5">
          <label className="flex items-start gap-2.5 text-[13px] text-fg">
            <input
              type="checkbox"
              checked={deleteBranch}
              onChange={(event) => setDeleteBranch(event.target.checked)}
              className="mt-0.5 accent-[var(--azd-accent)]"
            />
            <span>
              Delete <span className="font-mono">{source}</span> after merging
            </span>
          </label>
          {hasWorkItems && (
            <label className="flex items-start gap-2.5 text-[13px] text-fg">
              <input
                type="checkbox"
                checked={transition}
                onChange={(event) => setTransition(event.target.checked)}
                className="mt-0.5 accent-[var(--azd-accent)]"
              />
              Complete linked work items after merging
            </label>
          )}
        </div>

        {strategyTakesCommitMessage(strategy) && (
          <div className="space-y-1">
            <label htmlFor={messageId} className="block text-xs font-medium text-muted">
              Commit message
            </label>
            <textarea
              id={messageId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={3}
              className="w-full resize-y rounded-[8px] border border-border bg-canvas px-2.5 py-2 font-mono text-xs text-fg focus:border-[var(--azd-focus)] focus:outline-none"
            />
          </div>
        )}

        <p
          className="rounded-[8px] bg-raised px-3 py-2 text-[13px] text-fg"
          data-testid="completion-summary"
        >
          {summary}
        </p>
        {complete && commitId !== null && (
          <p className="text-xs text-muted">
            Source commit{' '}
            <span className="font-mono text-fg" data-testid="completion-commit">
              {shortCommit(commitId)}
            </span>
          </p>
        )}
        {missingCommit && (
          <p role="alert" className="text-[13px] text-danger">
            Azure DevOps has not reported the source commit yet. Close this, wait a moment, and try
            again.
          </p>
        )}
        {stale && (
          <p role="alert" className="text-[13px] text-danger" data-testid="completion-stale">
            {STALE_COMMIT_MESSAGE}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || stale || missingCommit || noStrategy}
            className={PRIMARY_BUTTON}
            data-testid="completion-confirm"
          >
            {busy
              ? complete
                ? 'Completing…'
                : 'Setting…'
              : complete
                ? 'Complete merge'
                : 'Set auto-complete'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
