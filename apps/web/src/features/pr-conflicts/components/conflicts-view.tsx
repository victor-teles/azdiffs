// The Conflicts tab (Plan 013): the conflicted files grouped by what is left to do, one file
// at a time on the right, a "n / m resolved" ring in the top bar, and the finish state with
// Complete. Resolutions go into the merge into the target; the source branch is never written.
import {
  type Conflict,
  type ConflictResolution,
  getPullRequest,
  listConflicts,
  type PullRequest,
  resolveConflict,
} from '@azdiffs/azure-devops'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AppFrame, PageMessage, SidebarLayout } from '../../../app/shell.tsx'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { ArrowLeftIcon, CheckIcon, InfoIcon, SparkIcon } from '../../../components/ui/icons.tsx'
import { clientFor } from '../../../lib/azure-devops.ts'
import { ReviewTabs } from '../../pr-files/components/review-sidebar.tsx'
import { ShortcutHelp } from '../../pr-files/components/shortcut-help.tsx'
import { CONFLICT_SHORTCUTS, useShortcuts } from '../../pr-files/keyboard.ts'
import type { FilesScope } from '../../pr-files/queries.ts'
import { useMerge } from '../../pr-merge/components/merge-controls.tsx'
import { Modal } from '../../pr-merge/components/modal.tsx'
import { describeWriteError } from '../../pr-review/write-errors.ts'
import { PullRequestLink, usePullRequestNavigate } from '../../pull-request/links.tsx'
import { PullRequestTopBar, usePullRequestPage } from '../../pull-request/pull-request-layout.tsx'
import { pullRequestKeys } from '../../pull-request/queries.ts'
import { useCurrentUser } from '../../session/queries.ts'
import { credentialMethod } from '../../session/session.ts'
import { SessionProblem } from '../../session/sign-in-state.tsx'
import { createConflictDraftStore, localStorageOrNull } from '../drafts.ts'
import { fillAll } from '../fill-all.ts'
import { blobTextQuery, conflictKeys, conflictProgress, useConflicts } from '../queries.ts'
import { failureText, runSave, type SaveOutcome } from '../save.ts'
import { ago, type BranchNames, branchNames, conflictTypeText } from '../wording.ts'
import { ConflictFile } from './conflict-file.tsx'
import { fileName, type SaveControl } from './file-card.tsx'

/** How often, and how long, to wait for Azure DevOps to merge again after the last save. */
const REMERGE_POLL_MS = 2_000
const REMERGE_LIMIT_MS = 120_000

type Group = 'open' | 'resolved' | 'elsewhere'

function groupOf(conflict: Conflict): Group {
  if (conflict.resolutionStatus === 'resolved') return 'resolved'
  return conflict.kind === 'unsupported' ? 'elsewhere' : 'open'
}

const GROUP_TITLES: Readonly<Record<Group, string>> = {
  open: 'To resolve',
  resolved: 'Resolved',
  elsewhere: 'Resolve in Azure DevOps',
}

/** The files in sidebar order: to resolve, resolved, elsewhere; by path within each. */
function ordered(conflicts: readonly Conflict[]): Conflict[] {
  const rank: Record<Group, number> = { open: 0, resolved: 1, elsewhere: 2 }
  return [...conflicts].sort(
    (a, b) => rank[groupOf(a)] - rank[groupOf(b)] || a.path.localeCompare(b.path),
  )
}

export function ConflictsView({
  file,
  onFileChange,
}: {
  file: string | null
  onFileChange(path: string): void
}) {
  const { location, shortForm, pullRequest, scope } = usePullRequestPage()
  const filesScope = useMemo<FilesScope>(
    () => ({
      organization: scope.organization,
      project: scope.project,
      repositoryId: scope.repositoryId,
      pullRequestId: scope.pullRequestId,
    }),
    [scope],
  )
  const names = useMemo(
    () => branchNames(pullRequest.sourceBranch, pullRequest.targetBranch),
    [pullRequest.sourceBranch, pullRequest.targetBranch],
  )
  const query = useConflicts(filesScope, pullRequest)
  const conflicts = useMemo(() => ordered(query.data ?? []), [query.data])
  const current =
    conflicts.find((conflict) => conflict.path === file) ??
    conflicts.find((conflict) => groupOf(conflict) === 'open') ??
    conflicts[0] ??
    null
  const progress = conflictProgress(conflicts)
  const go = usePullRequestNavigate(location, shortForm)
  const [helpOpen, setHelpOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const index = current === null ? -1 : conflicts.indexOf(current)
  const select = (conflict: Conflict | undefined) => {
    if (conflict !== undefined) onFileChange(conflict.path)
  }
  useShortcuts({
    j: () => select(conflicts[index + 1]),
    k: () => select(conflicts[index - 1]),
    '?': () => setHelpOpen(true),
  })

  const queryClient = useQueryClient()
  const [filling, setFilling] = useState(false)
  const [fillResult, setFillResult] = useState<string | null>(null)
  const [fillVersion, setFillVersion] = useState(0)
  const fillable = conflicts.filter(
    (conflict) => conflict.kind === 'content' && conflict.resolutionStatus !== 'resolved',
  ).length
  const runFillAll = async () => {
    if (filling) return
    setFilling(true)
    try {
      const outcome = await fillAll(
        conflicts,
        (objectId) => queryClient.fetchQuery(blobTextQuery(filesScope, objectId)),
        save.store,
      )
      setFillResult(
        outcome.filled === 0
          ? 'Nothing safe to fill: every remaining conflict needs your choice.'
          : `Filled ${outcome.filled} ${outcome.filled === 1 ? 'block' : 'blocks'} in ${outcome.files} ${outcome.files === 1 ? 'file' : 'files'}. ${outcome.left === 0 ? 'Review them, then Mark resolved.' : `${outcome.left} ${outcome.left === 1 ? 'block is' : 'blocks are'} left to you.`}`,
      )
      // The open file reads its draft again.
      setFillVersion((version) => version + 1)
    } catch {
      setFillResult('Some file versions could not be loaded; nothing was filled for them.')
    } finally {
      setFilling(false)
    }
  }
  const save = useSave(filesScope, pullRequest, names, {
    onSaved: (saved) => {
      const left = (query.data ?? []).filter(
        (conflict) =>
          conflict.conflictId !== saved.conflictId && conflict.resolutionStatus !== 'resolved',
      )
      setAnnouncement(
        left.length === 0
          ? 'File resolved. No conflicts left.'
          : `File resolved. ${left.length} ${left.length === 1 ? 'file' : 'files'} left.`,
      )
      const next = ordered(left).find((conflict) => conflict.kind !== 'unsupported')
      if (next !== undefined) onFileChange(next.path)
    },
    onStale: (branch) =>
      setNotice(`New commits were pushed to ${branch}. The conflicts were recalculated.`),
  })

  const sidebar = (
    <SidebarLayout
      top={
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'overview' }}
          className="flex h-8 items-center gap-1.5 rounded-[7px] px-2 text-[13px] text-muted hover:bg-hover hover:text-fg"
          testId="back-to-overview"
        >
          <ArrowLeftIcon className="size-3.5" />
          Back
        </PullRequestLink>
      }
    >
      <div className="shrink-0 px-3 pb-2">
        <ReviewTabs
          value="conflicts"
          filesCount={null}
          onChange={(panel) => go(panel === 'files' ? { tab: 'files' } : { tab: 'files-commits' })}
        />
      </div>
      <nav
        aria-label="Conflicted files"
        className="azd-scrollbar min-h-0 flex-1 overflow-y-auto pb-3"
      >
        <ConflictList conflicts={conflicts} current={current} names={names} onSelect={select} />
      </nav>
    </SidebarLayout>
  )

  let body: ReactNode
  if (pullRequest.status !== 'active') {
    body = (
      <PageMessage title="Nothing to resolve">
        <p>
          This pull request is {pullRequest.status}. Conflicts are resolved on active pull requests.
        </p>
      </PageMessage>
    )
  } else if (query.isPending) {
    body = <ListSkeleton />
  } else if (query.data === undefined) {
    body = (
      <SessionProblem
        error={query.error}
        organization={location.organization}
        onRetry={() => void query.refetch()}
      />
    )
  } else if (conflicts.length === 0) {
    body =
      pullRequest.mergeStatus === 'conflicts' ? (
        <PageMessage title="Azure DevOps lists no conflicts yet">
          <p>
            It reports conflicts with {pullRequest.targetBranch} but has not listed them. This can
            take a moment after a push.
          </p>
          <button type="button" onClick={() => void query.refetch()} className={SECONDARY_BUTTON}>
            Check again
          </button>
        </PageMessage>
      ) : (
        <PageMessage title="No conflicts">
          <p>
            {pullRequest.sourceBranch} merges into {pullRequest.targetBranch} without conflicts.
          </p>
        </PageMessage>
      )
  } else {
    body = (
      <div className="mx-auto w-full max-w-[1100px] space-y-3 px-5 pt-4 pb-10">
        <p
          className="flex items-start gap-2.5 rounded-[10px] border border-border bg-surface px-3 py-2.5 text-[13px] leading-snug text-fg"
          data-testid="conflicts-banner"
        >
          <InfoIcon className="mt-0.5 size-4 text-accent" />
          <span>
            Your resolutions go into the merge into{' '}
            <span className="font-mono font-medium">{pullRequest.targetBranch}</span> when this pull
            request completes. <span className="font-mono">{pullRequest.sourceBranch}</span> isn't
            changed, so the same conflict can come back if it merges anywhere else.
          </span>
        </p>
        {!progress.done && fillable > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <button
              type="button"
              onClick={() => void runFillAll()}
              disabled={filling}
              className={SECONDARY_BUTTON}
              data-testid="fill-safe-all"
            >
              <SparkIcon className="size-3.5" />
              {filling ? 'Filling…' : 'Fill safe choices in all files'}
            </button>
            <span className="text-xs text-muted" data-testid="fill-safe-all-result" role="status">
              {fillResult ??
                'Pre-fills only blocks one rule can decide. You review each file before saving.'}
            </span>
          </div>
        )}
        {notice !== null && (
          <p
            role="status"
            className="rounded-[10px] border border-border bg-raised px-3 py-2 text-[13px] text-fg"
            data-testid="conflicts-notice"
          >
            {notice}
          </p>
        )}
        {progress.done ? (
          <FinishCard pullRequest={pullRequest} total={conflicts.length} names={names} />
        ) : (
          current !== null && (
            <ConflictFile
              key={`${current.conflictId}:${current.mergeSourceCommit}:${current.mergeTargetCommit}:${fillVersion}`}
              conflict={current}
              scope={filesScope}
              location={location}
              names={names}
              store={save.store}
              save={save.control(current)}
              footer={{
                regionKeys: false,
                next: nextOpen(conflicts, current, select),
              }}
            />
          )
        )}
      </div>
    )
  }

  return (
    <AppFrame
      sidebar={sidebar}
      sidebarLabel="Conflicts"
      sidebarWidth={280}
      topBar={
        <PullRequestTopBar
          mode="review"
          merge={false}
          tools={
            conflicts.length > 0 ? (
              <ResolvedRing resolved={progress.resolved} total={conflicts.length} />
            ) : undefined
          }
        />
      }
    >
      <div className="azd-scrollbar min-h-0 flex-1 overflow-y-auto">{body}</div>
      <p aria-live="polite" className="sr-only" data-testid="conflicts-announcer">
        {announcement}
      </p>
      <ShortcutHelp
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        shortcuts={CONFLICT_SHORTCUTS}
      />
      {save.dialog}
    </AppFrame>
  )
}

function nextOpen(
  conflicts: readonly Conflict[],
  current: Conflict,
  select: (conflict: Conflict) => void,
) {
  const start = conflicts.indexOf(current)
  const next = [...conflicts.slice(start + 1), ...conflicts.slice(0, start)].find(
    (conflict) => groupOf(conflict) === 'open',
  )
  return next === undefined ? null : { path: next.path, onSelect: () => select(next) }
}

function ConflictList({
  conflicts,
  current,
  names,
  onSelect,
}: {
  conflicts: readonly Conflict[]
  current: Conflict | null
  names: BranchNames
  onSelect(conflict: Conflict): void
}) {
  const groups = (['open', 'resolved', 'elsewhere'] as const)
    .map((group) => ({ group, items: conflicts.filter((conflict) => groupOf(conflict) === group) }))
    .filter((entry) => entry.items.length > 0)
  return (
    <div className="space-y-1">
      {groups.map(({ group, items }) => (
        <section
          key={group}
          aria-label={GROUP_TITLES[group]}
          data-testid={`conflict-group-${group}`}
        >
          <h2 className="flex items-center justify-between px-4 pt-2.5 pb-1 text-xs text-muted">
            {GROUP_TITLES[group]}
            <span className="tabular-nums">{items.length}</span>
          </h2>
          <ul>
            {items.map((conflict) => {
              const { name, folder } = fileName(conflict.path)
              const selected = conflict === current
              return (
                <li key={conflict.conflictId}>
                  <button
                    type="button"
                    onClick={() => onSelect(conflict)}
                    aria-current={selected ? 'true' : undefined}
                    className="grid w-full grid-cols-[1rem_minmax(0,1fr)] items-start gap-2.5 px-4 py-1.5 text-left hover:bg-hover aria-[current]:bg-[var(--azd-selected)]"
                    data-testid="conflict-row"
                    data-path={conflict.path}
                  >
                    <StateGlyph group={group} />
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-baseline gap-1.5 text-[13px]">
                        <span className="truncate font-medium text-fg">{name}</span>
                        {folder.length > 0 && (
                          <span className="truncate text-xs text-muted">{folder}</span>
                        )}
                      </span>
                      <span className="line-clamp-2 text-xs text-muted">
                        {group === 'resolved'
                          ? resolvedLine(conflict)
                          : conflictTypeText(conflict, names)}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function resolvedLine(conflict: Conflict): string {
  const who = conflict.resolvedBy?.displayName
  const when = ago(conflict.resolvedDate)
  return ['Resolved', who === undefined ? null : `by ${who}`, when.length > 0 ? when : null]
    .filter((part) => part !== null)
    .join(' · ')
}

function StateGlyph({ group }: { group: Group }) {
  if (group === 'resolved') {
    return (
      <span
        className="mt-0.5 grid size-3.5 place-items-center rounded-full bg-added"
        title="Resolved"
      >
        <CheckIcon className="size-2.5 text-[var(--azd-canvas)]" />
        <span className="sr-only">Resolved: </span>
      </span>
    )
  }
  if (group === 'elsewhere') {
    return (
      <span
        className="mt-0.5 size-3.5 rounded-full border-[1.5px] border-dashed border-muted"
        title="Resolve in Azure DevOps"
      >
        <span className="sr-only">Resolve in Azure DevOps: </span>
      </span>
    )
  }
  return (
    <span className="mt-0.5 size-3.5 rounded-full border-[1.5px] border-warning" title="To resolve">
      <span className="sr-only">To resolve: </span>
    </span>
  )
}

/** "1 / 5 resolved" with a ring, in the top bar. */
function ResolvedRing({ resolved, total }: { resolved: number; total: number }) {
  const radius = 6
  const circumference = 2 * Math.PI * radius
  const fraction = total === 0 ? 0 : resolved / total
  const done = total > 0 && resolved === total
  return (
    <span
      className="ml-1 flex h-8 shrink-0 items-center gap-2 rounded-[7px] px-2 text-[13px] text-muted"
      data-testid="resolved-count"
      title={`${resolved} of ${total} conflicted files resolved`}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 -rotate-90">
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="var(--azd-border-strong)"
          strokeWidth="2"
        />
        {/* Nothing at zero (a round cap would draw a dot), a closed ring when done. */}
        {resolved > 0 && (
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke={done ? 'var(--azd-added)' : 'var(--azd-fg)'}
            strokeWidth="2"
            strokeLinecap={done ? 'butt' : 'round'}
            {...(done ? {} : { strokeDasharray: `${fraction * circumference} ${circumference}` })}
            className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
          />
        )}
      </svg>
      <span className="tabular-nums">
        <span className="font-medium text-fg">{resolved}</span> / {total}
        <span className="ml-1">resolved</span>
      </span>
    </span>
  )
}

function ListSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-3 px-5 pt-4" aria-busy="true">
      <span className="sr-only">Loading the conflicts</span>
      <div className="azd-pulse h-11 rounded-[10px] bg-raised" />
      <div className="azd-pulse h-64 rounded-[10px] bg-raised" />
    </div>
  )
}

type Remerge = 'waiting' | 'ready' | 'conflicts' | 'timed-out' | 'failed'

/** All conflicts resolved: wait for Azure DevOps to merge again, then offer Complete. */
function FinishCard({
  pullRequest,
  total,
  names,
}: {
  pullRequest: PullRequest
  total: number
  names: BranchNames
}) {
  const { location, shortForm } = usePullRequestPage()
  const queryClient = useQueryClient()
  const merge = useMerge()
  const started = useRef(Date.now())
  const [timedOut, setTimedOut] = useState(false)
  const status = pullRequest.mergeStatus
  const state: Remerge =
    status === 'succeeded'
      ? 'ready'
      : status === 'failure' || status === 'rejectedByPolicy'
        ? 'failed'
        : timedOut
          ? 'timed-out'
          : 'waiting'

  useEffect(() => {
    if (state !== 'waiting') return
    const timer = window.setInterval(() => {
      if (Date.now() - started.current > REMERGE_LIMIT_MS) {
        setTimedOut(true)
        return
      }
      void queryClient.invalidateQueries({
        queryKey: pullRequestKeys.detail(location),
        exact: true,
      })
    }, REMERGE_POLL_MS)
    return () => window.clearInterval(timer)
  }, [state, queryClient, location])

  const completeRef = useRef<HTMLButtonElement>(null)
  return (
    <section
      aria-labelledby="azd-finish-title"
      className="flex flex-col items-start gap-2.5 rounded-[10px] bg-surface p-5 shadow-[0_0_0_1px_var(--azd-border)]"
      data-testid="conflicts-finish"
      data-state={state}
    >
      {state === 'ready' ? (
        <span className="grid size-7 place-items-center rounded-full border-2 border-added">
          <CheckIcon className="size-4 text-added" />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={`size-2.5 rounded-full ${state === 'waiting' ? 'azd-pulse bg-accent' : 'bg-warning'}`}
        />
      )}
      <h2 id="azd-finish-title" className="text-[16px] font-semibold text-fg-strong">
        {total === 1 ? 'The conflict is resolved' : `All ${total} conflicts resolved`}
      </h2>
      <p role="status" className="text-[13px] text-muted">
        {state === 'ready' && (
          <>
            Azure DevOps merged again with your resolutions. No conflicts with{' '}
            <span className="font-mono">{names.target}</span>.
          </>
        )}
        {state === 'waiting' && 'Azure DevOps is merging again with your resolutions…'}
        {state === 'timed-out' &&
          'Azure DevOps has not finished merging again after two minutes. Check again in a moment.'}
        {state === 'failed' &&
          (pullRequest.mergeFailureMessage ??
            'Azure DevOps could not merge with these resolutions.')}
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {state === 'ready' && merge?.actions?.primary === 'complete' && (
          <button
            ref={completeRef}
            type="button"
            onClick={(event) => merge.run('complete', event.currentTarget)}
            className={PRIMARY_BUTTON}
            data-testid="finish-complete"
          >
            Complete
          </button>
        )}
        {state === 'ready' && merge?.actions?.primary === 'set-auto-complete' && (
          <button
            type="button"
            onClick={(event) => merge.run('set-auto-complete', event.currentTarget)}
            className={PRIMARY_BUTTON}
          >
            Set auto-complete
          </button>
        )}
        {(state === 'timed-out' || state === 'failed') && (
          <button
            type="button"
            onClick={() => {
              started.current = Date.now()
              setTimedOut(false)
              void queryClient.invalidateQueries({
                queryKey: pullRequestKeys.detail(location),
                exact: true,
              })
            }}
            className={SECONDARY_BUTTON}
          >
            Check again
          </button>
        )}
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'overview' }}
          className={SECONDARY_BUTTON}
        >
          Back to the Overview
        </PullRequestLink>
      </div>
      {state === 'ready' && (
        <p className="text-xs text-muted">
          Merge commit or squash only: rebase can't keep conflict resolutions.
        </p>
      )}
    </section>
  )
}

/** Mark resolved for the page: one save at a time, the guards, and the confirmation dialog. */
function useSave(
  scope: FilesScope,
  pullRequest: PullRequest,
  names: BranchNames,
  handlers: { onSaved(conflict: Conflict): void; onStale(branch: string): void },
) {
  const queryClient = useQueryClient()
  const { location } = usePullRequestPage()
  const user = useCurrentUser(scope.organization)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ conflictId: number; text: string } | null>(null)
  const [confirm, setConfirm] = useState<{
    conflict: Conflict
    resolution: ConflictResolution
    by: string
    date: string | null
  } | null>(null)
  const store = useMemo(
    () =>
      createConflictDraftStore(localStorageOrNull(), {
        organization: scope.organization,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
      }),
    [scope.organization, scope.repositoryId, scope.pullRequestId],
  )
  const listKey = conflictKeys.list(
    scope,
    pullRequest.lastMergeSourceCommit,
    pullRequest.lastMergeTargetCommit,
  )

  const describe = (error: unknown): string => {
    const described = describeWriteError(error, {
      repository: pullRequest.repository.name,
      method: credentialMethod(scope.organization),
    })
    return described.kind === 'sign-in'
      ? 'Azure DevOps did not accept the sign-in. Reload to sign in again; your choices are kept.'
      : described.message
  }

  const run = async (
    conflict: Conflict,
    resolution: ConflictResolution,
    replaceConfirmed: boolean,
  ) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setProblem(null)
    const client = clientFor(scope.organization)
    let outcome: SaveOutcome
    try {
      outcome = await runSave(
        {
          pullRequest: () =>
            getPullRequest(client, { project: scope.project, pullRequestId: scope.pullRequestId }),
          conflicts: () =>
            listConflicts(client, {
              project: scope.project,
              repositoryId: scope.repositoryId,
              pullRequestId: scope.pullRequestId,
            }),
          // A token that can read but not write gets 401 here: that says nothing about the
          // sign-in, so the session keeps its credential (the guard reads just succeeded).
          resolve: (chosen) =>
            resolveConflict(clientFor(scope.organization, { keepSessionOnUnauthorized: true }), {
              project: scope.project,
              repositoryId: scope.repositoryId,
              pullRequestId: scope.pullRequestId,
              conflictId: conflict.conflictId,
              conflictType: conflict.type,
              resolution: chosen,
            }),
        },
        { conflict, resolution, currentUserId: user.data?.id ?? null, replaceConfirmed },
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
    switch (outcome.kind) {
      case 'saved':
        store.write(conflict.path, null)
        queryClient.setQueryData<Conflict[]>(listKey, (previous) =>
          previous?.map((entry) =>
            entry.conflictId === conflict.conflictId ? outcome.conflict : entry,
          ),
        )
        void queryClient.invalidateQueries({
          queryKey: pullRequestKeys.detail(location),
          exact: true,
        })
        handlers.onSaved(outcome.conflict)
        return
      case 'stale':
        queryClient.setQueryData<PullRequest>(pullRequestKeys.detail(location), outcome.pullRequest)
        handlers.onStale(outcome.branch)
        return
      case 'confirm-replace':
        setConfirm({ conflict, resolution, by: outcome.by.displayName, date: outcome.date })
        return
      case 'gone':
        setProblem({
          conflictId: conflict.conflictId,
          text: 'Azure DevOps no longer lists this conflict. The list was reloaded.',
        })
        void queryClient.invalidateQueries({ queryKey: conflictKeys.all(scope) })
        return
      case 'failed':
        setProblem({
          conflictId: conflict.conflictId,
          text: failureText(outcome, { method: credentialMethod(scope.organization), describe }),
        })
        if (outcome.sent) void queryClient.invalidateQueries({ queryKey: conflictKeys.all(scope) })
        return
    }
  }

  const titleId = useId()
  const dialog =
    confirm === null ? null : (
      <Modal titleId={titleId} busy={busy} onClose={() => setConfirm(null)} testId="replace-dialog">
        <div className="space-y-3">
          <h2 id={titleId} className="text-[16px] font-semibold text-fg-strong">
            Replace {confirm.by}'s resolution?
          </h2>
          <p className="text-[13px] text-muted">
            {confirm.by} resolved {fileName(confirm.conflict.path).name}
            {confirm.date === null ? '' : ` ${ago(confirm.date)}`} while you were working on it.
            Yours replaces theirs in the merge into{' '}
            <span className="font-mono">{names.target}</span>.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className={SECONDARY_BUTTON}>
              Keep theirs
            </button>
            <button
              type="button"
              onClick={() => {
                const pending = confirm
                setConfirm(null)
                void run(pending.conflict, pending.resolution, true)
              }}
              className={PRIMARY_BUTTON}
              data-testid="replace-confirm"
            >
              Replace with mine
            </button>
          </div>
        </div>
      </Modal>
    )

  return {
    store,
    dialog,
    control: (conflict: Conflict): SaveControl => ({
      busy,
      problem: problem?.conflictId === conflict.conflictId ? problem.text : null,
      run: (resolution) => void run(conflict, resolution, false),
    }),
  }
}
