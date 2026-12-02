// Completion actions (the top bar's Merge button, the Overview's merge section): Complete,
// Set / Cancel auto-complete, Abandon, Reactivate, Publish and Mark as draft (Plan 020). Irreversible-action discipline: every
// write is sent at most once per confirmation (a lock plus a disabled button, `retry: false`), nothing is shown as
// completed before Azure DevOps says so, and the commit id sent is the one the dialog
// displayed.
import {
  abandonPullRequest,
  type CompletionChoices,
  cancelAutoComplete,
  completePullRequest,
  getPullRequest,
  type PolicyEvaluation,
  type PullRequest,
  reactivatePullRequest,
  setAutoComplete,
  setPullRequestDraft,
} from '@azdiffs/azure-devops'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import {
  DANGER_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from '../../../components/ui/controls.tsx'
import { ChevronDownIcon, ConflictIcon, MergedIcon } from '../../../components/ui/icons.tsx'
import { MenuButton, type MenuEntry } from '../../../components/ui/menu.tsx'
import { messages, useLocale, useT } from '../../../i18n/index.ts'
import { clientFor } from '../../../lib/azure-devops.ts'
import type { Check } from '../../pr-overview/checks.ts'
import type { OverviewScope } from '../../pr-overview/queries.ts'
import { describeWriteError } from '../../pr-review/write-errors.ts'
import type { ConflictCounts } from '../../pull-request/pull-request-layout.tsx'
import { type PullRequestLocation, pullRequestKeys } from '../../pull-request/queries.ts'
import { useCurrentUser } from '../../session/queries.ts'
import { credentialMethod } from '../../session/session.ts'
import {
  COMPLETION_POLL_LIMIT_MS,
  COMPLETION_POLL_MS,
  completionOutcome,
  staleCommitMessage,
} from '../completion-state.ts'
import {
  type MergeAction,
  type MergeActions,
  mergeActionLabel,
  mergeActions,
} from '../merge-actions.ts'
import { allowedMergeStrategies, strategiesWithResolutions } from '../strategies.ts'
import { CompletionDialog, type CompletionMode } from './completion-dialog.tsx'
import { Modal } from './modal.tsx'

type Write =
  | { action: 'complete'; commitId: string; choices: CompletionChoices }
  | { action: 'set-auto-complete'; userId: string; choices: CompletionChoices }
  | { action: 'cancel-auto-complete' | 'abandon' | 'reactivate' | 'publish' | 'mark-draft' }

type Phase =
  | { kind: 'idle' }
  | { kind: 'completing'; since: number }
  | { kind: 'merged' }
  | { kind: 'timed-out' }

/** `text` is worded when shown, so it follows the page's language. */
type Notice = { tone: 'error' | 'info'; text: () => string } | null

type Dialog =
  | { kind: CompletionMode; commitId: string | null }
  | { kind: 'abandon' | 'mark-draft' }
  | null

/** The writes that need nothing but a confirmation (or not even that). */
type SimpleAction = 'cancel-auto-complete' | 'abandon' | 'reactivate' | 'publish' | 'mark-draft'

/** Their dialogs, when they have one. */
const CONFIRMED: ReadonlySet<SimpleAction> = new Set(['abandon', 'mark-draft'])

export interface MergeController {
  /** Null while the first checks answer is pending (actions are not decided yet). */
  actions: MergeActions | null
  busy: boolean
  phase: Phase
  notice: Notice
  run(action: MergeAction, target: HTMLElement): void
  targetBranch: string
}

const MergeContext = createContext<MergeController | null>(null)

/** The merge state and actions of the pull request on screen (null outside one). */
export function useMerge(): MergeController | null {
  return useContext(MergeContext)
}

/**
 * Owns completion for the pull request pages: the actions the state allows, the write
 * (one at a time), the dialogs, and polling after Complete. The top bar's Merge button
 * and the Overview's merge section read it through `useMerge`.
 */
export function MergeProvider({
  location,
  scope,
  pullRequest,
  checks,
  checksPending,
  evaluations,
  hasWorkItems,
  conflicts = null,
  onResolveConflicts = () => {},
  children,
}: {
  location: PullRequestLocation
  scope: OverviewScope
  pullRequest: PullRequest
  checks: readonly Check[]
  checksPending: boolean
  evaluations: readonly PolicyEvaluation[] | undefined
  hasWorkItems: boolean
  /** The pull request's conflicts, when read (Plan 013). */
  conflicts?: ConflictCounts | null
  /** Opens the Conflicts tab. */
  onResolveConflicts?(): void
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  // The explanation of the actions is worded here: a new language words it again.
  useLocale()
  const user = useCurrentUser(location.organization)
  const key = pullRequestKeys.detail(location)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [notice, setNotice] = useState<Notice>(null)
  const opener = useRef<HTMLElement | null>(null)
  // One write at a time, released only when it settled: a double click cannot send twice.
  const lock = useRef(false)

  const repositoryScope = {
    project: scope.project,
    repositoryId: scope.repositoryId,
    pullRequestId: scope.pullRequestId,
  }

  const store = useCallback(
    (updated: PullRequest | null) => {
      if (updated !== null) queryClient.setQueryData<PullRequest>(key, updated)
      void queryClient.invalidateQueries({ queryKey: key })
    },
    [queryClient, key],
  )

  const closeDialog = useCallback(() => {
    setDialog(null)
    const previous = opener.current
    window.setTimeout(() => {
      if (previous?.isConnected) previous.focus()
    }, 0)
  }, [])

  const mutation = useMutation<PullRequest | null, unknown, Write>({
    retry: false,
    mutationFn: (write) => {
      const client = clientFor(location.organization)
      switch (write.action) {
        case 'complete':
          return completePullRequest(client, {
            ...repositoryScope,
            lastMergeSourceCommit: write.commitId,
            options: write.choices,
          })
        case 'set-auto-complete':
          return setAutoComplete(client, {
            ...repositoryScope,
            userId: write.userId,
            options: write.choices,
          })
        case 'cancel-auto-complete':
          return cancelAutoComplete(client, repositoryScope)
        case 'abandon':
          return abandonPullRequest(client, repositoryScope)
        case 'reactivate':
          return reactivatePullRequest(client, repositoryScope)
        case 'publish':
        case 'mark-draft':
          return setPullRequestDraft(client, {
            ...repositoryScope,
            isDraft: write.action === 'mark-draft',
          })
      }
    },
    onSettled: () => {
      lock.current = false
    },
  })

  const explain = (error: unknown): string => {
    const problem = describeWriteError(error, {
      repository: pullRequest.repository.name,
      method: credentialMethod(location.organization),
    })
    return problem.kind === 'sign-in' ? messages().merge.status.signInRejected : problem.message
  }

  const send = (
    write: Write,
    handlers: { onSuccess(updated: PullRequest | null): void; onError(error: unknown): void },
  ) => {
    if (lock.current) return
    lock.current = true
    setNotice(null)
    mutation.mutate(write, handlers)
  }

  const confirmCompletion = (
    mode: CompletionMode,
    commitId: string | null,
    choices: CompletionChoices,
  ) => {
    if (mode === 'complete') {
      if (commitId === null) return
      send(
        { action: 'complete', commitId, choices },
        {
          onSuccess: (updated) => {
            closeDialog()
            if (updated !== null) queryClient.setQueryData<PullRequest>(key, updated)
            // Only Azure DevOps' own word counts: completed now, or poll until it says.
            if (updated?.status === 'completed') setPhase({ kind: 'merged' })
            else setPhase({ kind: 'completing', since: Date.now() })
          },
          onError: (error) => {
            closeDialog()
            void reportCompletionRefusal(error, commitId)
          },
        },
      )
      return
    }
    const userId = user.data?.id
    if (userId === undefined) return
    send(
      { action: 'set-auto-complete', userId, choices },
      {
        onSuccess: (updated) => {
          closeDialog()
          store(updated)
        },
        onError: (error) => {
          closeDialog()
          setNotice({ tone: 'error', text: () => explain(error) })
        },
      },
    )
  }

  /** A refused completion: if the source branch moved, say so; otherwise the reason. */
  const reportCompletionRefusal = async (error: unknown, sentCommit: string) => {
    let latest: PullRequest | null = null
    try {
      latest = await getPullRequest(clientFor(location.organization), {
        project: location.project,
        pullRequestId: location.pullRequestId,
      })
      queryClient.setQueryData<PullRequest>(key, latest)
    } catch {
      // Keep the page as it is; the API message below still explains.
    }
    if (latest !== null && latest.lastMergeSourceCommit !== sentCommit) {
      setNotice({ tone: 'error', text: staleCommitMessage })
    } else {
      setNotice({ tone: 'error', text: () => explain(error) })
    }
  }

  const simple = (action: SimpleAction) => {
    send(
      { action },
      {
        onSuccess: (updated) => {
          if (CONFIRMED.has(action)) closeDialog()
          setPhase({ kind: 'idle' })
          store(updated)
        },
        onError: (error) => {
          if (CONFIRMED.has(action)) closeDialog()
          setNotice({ tone: 'error', text: () => explain(error) })
        },
      },
    )
  }

  useCompletionPolling(phase, location, key, setPhase, setNotice)

  const actions =
    checksPending && pullRequest.status === 'active'
      ? null
      : mergeActions({
          pullRequest,
          checks,
          currentUserId: user.data?.id ?? null,
          conflictCount: conflicts?.unresolved ?? null,
        })
  const busy = mutation.isPending
  const policyAllowed = allowedMergeStrategies(evaluations)
  const resolutionsRestrict = conflicts?.anyResolved === true
  const allowed = strategiesWithResolutions(policyAllowed, resolutionsRestrict)
  const policyRestricts = policyAllowed.length < 4

  const run = (action: MergeAction, target: HTMLElement) => {
    if (busy || lock.current) return
    opener.current = target
    setNotice(null)
    switch (action) {
      case 'resolve-conflicts':
        onResolveConflicts()
        return
      case 'complete':
        setDialog({ kind: 'complete', commitId: pullRequest.lastMergeSourceCommit })
        return
      case 'set-auto-complete':
        setDialog({ kind: 'auto-complete', commitId: pullRequest.lastMergeSourceCommit })
        return
      case 'abandon':
      case 'mark-draft':
        setDialog({ kind: action })
        return
      case 'cancel-auto-complete':
      case 'reactivate':
      case 'publish':
        simple(action)
        return
    }
  }

  const controller: MergeController = {
    actions,
    busy,
    phase,
    notice,
    run,
    targetBranch: pullRequest.targetBranch,
  }

  return (
    <MergeContext.Provider value={controller}>
      {children}
      {dialog !== null && 'commitId' in dialog && (
        <CompletionDialog
          mode={dialog.kind}
          pullRequest={pullRequest}
          commitId={dialog.commitId}
          allowed={allowed}
          policyRestricts={policyRestricts}
          resolutionsRestrict={resolutionsRestrict && allowed.length < policyAllowed.length}
          hasWorkItems={hasWorkItems}
          busy={busy}
          onConfirm={(choices) => confirmCompletion(dialog.kind, dialog.commitId, choices)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'abandon' && (
        <AbandonDialog
          pullRequestId={pullRequest.pullRequestId}
          busy={busy}
          onConfirm={() => simple('abandon')}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'mark-draft' && (
        <MarkDraftDialog
          pullRequestId={pullRequest.pullRequestId}
          busy={busy}
          onConfirm={() => simple('mark-draft')}
          onClose={closeDialog}
        />
      )}
    </MergeContext.Provider>
  )
}

/** The merge section's text: why actions are limited, progress, and refusals. */
export function MergeStatus() {
  const words = useT().merge.status
  const merge = useMerge()
  if (merge === null || merge.actions === null) return null
  const { actions, phase, notice } = merge
  // While (or after) a completion is under way, nothing else is offered: a second
  // completion must never be sent for the same confirmation.
  const showActions = phase.kind === 'idle'
  return (
    <div className="space-y-1.5" data-testid="merge-controls">
      {phase.kind === 'completing' && (
        <p
          role="status"
          className="flex items-center gap-1.5 text-[13px] text-fg"
          data-testid="merge-progress"
        >
          <span aria-hidden="true" className="azd-pulse size-2 rounded-full bg-accent" />
          {words.completing}
        </p>
      )}
      {phase.kind === 'merged' && (
        <p
          role="status"
          className="text-[13px] font-medium text-added"
          data-testid="merge-progress"
        >
          {words.mergedInto(merge.targetBranch)}
        </p>
      )}
      {phase.kind === 'timed-out' && (
        <p role="status" className="text-[13px] text-muted" data-testid="merge-progress">
          {words.stillCompleting}
        </p>
      )}
      {showActions && actions.explanation !== undefined && (
        <p className="text-[13px] leading-snug text-muted" data-testid="merge-explanation">
          {actions.explanation}
        </p>
      )}
      {notice !== null && (
        <p
          role="alert"
          className={`text-[13px] leading-snug ${notice.tone === 'error' ? 'text-danger' : 'text-muted'}`}
          data-testid="merge-notice"
        >
          {notice.text()}
        </p>
      )}
    </div>
  )
}

/**
 * The top bar's merge control: the primary action with the others in a menu ("Complete ▾"),
 * or "Merge ▾" when only secondary actions remain. Hidden when nothing can be done.
 */
export function MergeButton({ showNotice = false }: { showNotice?: boolean }) {
  const t = useT()
  const merge = useMerge()
  if (merge === null || merge.actions === null) return null
  const { actions, busy, phase, notice, run } = merge
  if (phase.kind === 'completing') {
    return (
      <span
        className={`${SECONDARY_BUTTON} pointer-events-none gap-2`}
        data-testid="merge-button-progress"
      >
        <span aria-hidden="true" className="azd-pulse size-2 rounded-full bg-accent" />
        {t.merge.status.completing}
      </span>
    )
  }
  if (phase.kind === 'merged' || phase.kind === 'timed-out') return null
  const { primary, secondary } = actions
  if (primary === null && secondary.length === 0) return null
  const menu: MenuEntry[] = secondary.map((action) => ({
    label: mergeActionLabel(action),
    onSelect: () => {
      const button = document.querySelector<HTMLElement>('[data-testid="merge-menu-button"]')
      if (button !== null) run(action, button)
    },
    disabled: busy,
    danger: action === 'abandon',
    testId: `merge-action-${action}`,
  }))
  return (
    <div className="flex min-w-0 items-center gap-2">
      {showNotice && notice !== null && (
        <p
          role="alert"
          className="max-w-xs truncate text-xs text-danger"
          title={notice.text()}
          data-testid="merge-notice"
        >
          {notice.text()}
        </p>
      )}
      <div className="flex items-center" data-testid="merge-button">
        {primary !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={(event) => run(primary, event.currentTarget)}
            className={`${PRIMARY_BUTTON} ${secondary.length > 0 ? 'rounded-r-none' : ''}`}
            data-testid={`merge-action-${primary}`}
            data-kind="primary"
          >
            {primary === 'resolve-conflicts' ? (
              <ConflictIcon className="size-3.5" />
            ) : (
              <MergedIcon className="size-3.5" />
            )}
            {mergeActionLabel(primary)}
          </button>
        )}
        {secondary.length > 0 && (
          <MenuButton
            label={t.merge.button.menu}
            entries={menu}
            trigger={(props) => (
              <button
                type="button"
                {...props}
                ref={props.ref}
                aria-label={primary === null ? undefined : t.merge.button.more}
                title={primary === null ? actions.explanation : t.merge.button.more}
                className={
                  primary === null
                    ? `${SECONDARY_BUTTON} gap-1.5`
                    : `${PRIMARY_BUTTON} rounded-l-none border-l border-[color-mix(in_srgb,var(--azd-primary-fg)_18%,transparent)] px-2`
                }
                data-testid="merge-menu-button"
              >
                {primary === null && (
                  <>
                    <MergedIcon className="size-3.5" />
                    {t.merge.button.merge}
                  </>
                )}
                <ChevronDownIcon className="size-3.5" />
              </button>
            )}
          />
        )}
      </div>
    </div>
  )
}

function AbandonDialog({
  pullRequestId,
  busy,
  onConfirm,
  onClose,
}: {
  pullRequestId: number
  busy: boolean
  onConfirm(): void
  onClose(): void
}) {
  const words = useT().merge.abandon
  const titleId = useId()
  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose} testId="abandon-dialog">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) onConfirm()
        }}
        className="space-y-3"
      >
        <h2 id={titleId} className="text-[16px] font-semibold text-fg-strong">
          {words.title(pullRequestId)}
        </h2>
        <p className="text-[13px] text-muted">{words.note}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
            {words.cancel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className={DANGER_BUTTON}
            data-testid="abandon-confirm"
          >
            {busy ? words.abandoning : words.confirm}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Marking as draft resets every reviewer's vote (Azure DevOps does it), so it asks first. */
function MarkDraftDialog({
  pullRequestId,
  busy,
  onConfirm,
  onClose,
}: {
  pullRequestId: number
  busy: boolean
  onConfirm(): void
  onClose(): void
}) {
  const words = useT().merge.markDraft
  const titleId = useId()
  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose} testId="mark-draft-dialog">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) onConfirm()
        }}
        className="space-y-3"
      >
        <h2 id={titleId} className="text-[16px] font-semibold text-fg-strong">
          {words.title(pullRequestId)}
        </h2>
        <p className="text-[13px] text-muted">{words.note}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
            {words.cancel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className={PRIMARY_BUTTON}
            data-testid="mark-draft-confirm"
          >
            {busy ? words.working : words.confirm}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * While completing: re-read the pull request every COMPLETION_POLL_MS until it is
 * completed, the merge fails, or COMPLETION_POLL_LIMIT_MS pass. Stops on unmount.
 */
function useCompletionPolling(
  phase: Phase,
  location: PullRequestLocation,
  key: readonly unknown[],
  setPhase: (phase: Phase) => void,
  setNotice: (notice: Notice) => void,
): void {
  const queryClient = useQueryClient()
  const since = phase.kind === 'completing' ? phase.since : null
  const { organization, project, pullRequestId } = location
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is derived from `location`.
  useEffect(() => {
    if (since === null) return
    const controller = new AbortController()
    let timer: number | undefined
    const tick = async () => {
      if (Date.now() - since >= COMPLETION_POLL_LIMIT_MS) {
        setPhase({ kind: 'timed-out' })
        return
      }
      try {
        const latest = await getPullRequest(clientFor(organization), {
          project,
          pullRequestId,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        queryClient.setQueryData<PullRequest>(key, latest)
        const outcome = completionOutcome(latest)
        if (outcome.kind === 'merged') {
          setPhase({ kind: 'merged' })
          return
        }
        if (outcome.kind === 'failed') {
          setPhase({ kind: 'idle' })
          const reason = () => {
            const again = completionOutcome(latest)
            return again.kind === 'failed' ? again.reason : outcome.reason
          }
          setNotice({ tone: 'error', text: reason })
          return
        }
      } catch {
        if (controller.signal.aborted) return
        // A failed read is not an outcome: try again on the next tick.
      }
      timer = window.setTimeout(() => void tick(), COMPLETION_POLL_MS)
    }
    timer = window.setTimeout(() => void tick(), COMPLETION_POLL_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [since, organization, project, pullRequestId, queryClient])
}
