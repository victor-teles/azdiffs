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
import { type Messages, messages, useT } from '../../../i18n/index.ts'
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
import { type FillAllResult, fillAll } from '../fill-all.ts'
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
  const t = useT()
  const [helpOpen, setHelpOpen] = useState(false)
  /** The branch new commits were pushed to. */
  const [staleBranch, setStaleBranch] = useState<string | null>(null)
  /** Files left after the last save, for the announcer. */
  const [filesLeft, setFilesLeft] = useState<number | null>(null)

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
  const [fillResult, setFillResult] = useState<FillAllResult | 'failed' | null>(null)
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
      setFillResult(outcome)
      // The open file reads its draft again.
      setFillVersion((version) => version + 1)
    } catch {
      setFillResult('failed')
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
      setFilesLeft(left.length)
      const next = ordered(left).find((conflict) => conflict.kind !== 'unsupported')
      if (next !== undefined) onFileChange(next.path)
    },
    onStale: setStaleBranch,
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
          {t.conflicts.page.back}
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
        aria-label={t.conflicts.page.files}
        className="azd-scrollbar min-h-0 flex-1 overflow-y-auto pb-3"
      >
        <ConflictList conflicts={conflicts} current={current} names={names} onSelect={select} />
      </nav>
    </SidebarLayout>
  )

  let body: ReactNode
  if (pullRequest.status !== 'active') {
    body = (
      <PageMessage title={t.conflicts.page.notActiveTitle}>
        <p>{t.conflicts.page.notActive(pullRequest.status)}</p>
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
        <PageMessage title={t.conflicts.page.notListedTitle}>
          <p>{t.conflicts.page.notListed(pullRequest.targetBranch)}</p>
          <button type="button" onClick={() => void query.refetch()} className={SECONDARY_BUTTON}>
            {t.conflicts.page.checkAgain}
          </button>
        </PageMessage>
      ) : (
        <PageMessage title={t.conflicts.page.noneTitle}>
          <p>{t.conflicts.page.none(pullRequest.sourceBranch, pullRequest.targetBranch)}</p>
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
            {t.conflicts.page.banner(
              <span className="font-mono font-medium">{pullRequest.targetBranch}</span>,
              <span className="font-mono">{pullRequest.sourceBranch}</span>,
            )}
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
              {filling ? t.conflicts.fill.filling : t.conflicts.fill.all}
            </button>
            <span className="text-xs text-muted" data-testid="fill-safe-all-result" role="status">
              {fillText(t, fillResult)}
            </span>
          </div>
        )}
        {staleBranch !== null && (
          <p
            role="status"
            className="rounded-[10px] border border-border bg-raised px-3 py-2 text-[13px] text-fg"
            data-testid="conflicts-notice"
          >
            {t.conflicts.page.stale(staleBranch)}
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
      sidebarLabel={t.conflicts.page.sidebar}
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
        {filesLeft === null
          ? ''
          : filesLeft === 0
            ? t.conflicts.page.announceDone
            : t.conflicts.page.announceLeft(filesLeft)}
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

function fillText(t: Messages, result: FillAllResult | 'failed' | null): string {
  if (result === null) return t.conflicts.fill.hint
  if (result === 'failed') return t.conflicts.fill.failed
  if (result.filled === 0) return t.conflicts.fill.nothing
  return t.conflicts.fill.filled(result.filled, result.files, result.left)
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
  const t = useT()
  const groups = (['open', 'resolved', 'elsewhere'] as const)
    .map((group) => ({ group, items: conflicts.filter((conflict) => groupOf(conflict) === group) }))
    .filter((entry) => entry.items.length > 0)
  return (
    <div className="space-y-1">
      {groups.map(({ group, items }) => (
        <section
          key={group}
          aria-label={t.conflicts.groups[group]}
          data-testid={`conflict-group-${group}`}
        >
          <h2 className="flex items-center justify-between px-4 pt-2.5 pb-1 text-xs text-muted">
            {t.conflicts.groups[group]}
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
                          ? resolvedLine(t, conflict)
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

function resolvedLine(t: Messages, conflict: Conflict): string {
  const who = conflict.resolvedBy?.displayName
  const when = ago(conflict.resolvedDate)
  const words = t.conflicts.resolution
  return [words.resolved, who === undefined ? null : words.by(who), when.length > 0 ? when : null]
    .filter((part) => part !== null)
    .join(' · ')
}

function StateGlyph({ group }: { group: Group }) {
  const label = useT().conflicts.groups[group]
  if (group === 'resolved') {
    return (
      <span className="mt-0.5 grid size-3.5 place-items-center rounded-full bg-added" title={label}>
        <CheckIcon className="size-2.5 text-[var(--azd-canvas)]" />
        <span className="sr-only">{label}: </span>
      </span>
    )
  }
  if (group === 'elsewhere') {
    return (
      <span
        className="mt-0.5 size-3.5 rounded-full border-[1.5px] border-dashed border-muted"
        title={label}
      >
        <span className="sr-only">{label}: </span>
      </span>
    )
  }
  return (
    <span className="mt-0.5 size-3.5 rounded-full border-[1.5px] border-warning" title={label}>
      <span className="sr-only">{label}: </span>
    </span>
  )
}

/** "1 / 5 resolved" with a ring, in the top bar. */
function ResolvedRing({ resolved, total }: { resolved: number; total: number }) {
  const t = useT()
  const radius = 6
  const circumference = 2 * Math.PI * radius
  const fraction = total === 0 ? 0 : resolved / total
  const done = total > 0 && resolved === total
  return (
    <span
      className="ml-1 flex h-8 shrink-0 items-center gap-2 rounded-[7px] px-2 text-[13px] text-muted"
      data-testid="resolved-count"
      title={t.conflicts.page.resolvedTitle(resolved, total)}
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
        <span className="ml-1">{t.conflicts.page.resolvedCount}</span>
      </span>
    </span>
  )
}

function ListSkeleton() {
  const t = useT()
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-3 px-5 pt-4" aria-busy="true">
      <span className="sr-only">{t.conflicts.page.loading}</span>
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
  const t = useT()
  const words = t.conflicts.finish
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
        {total === 1 ? words.one : words.all(total)}
      </h2>
      <p role="status" className="text-[13px] text-muted">
        {state === 'ready' && words.ready(<span className="font-mono">{names.target}</span>)}
        {state === 'waiting' && words.waiting}
        {state === 'timed-out' && words.timedOut}
        {state === 'failed' && (pullRequest.mergeFailureMessage ?? words.failed)}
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
            {words.complete}
          </button>
        )}
        {state === 'ready' && merge?.actions?.primary === 'set-auto-complete' && (
          <button
            type="button"
            onClick={(event) => merge.run('set-auto-complete', event.currentTarget)}
            className={PRIMARY_BUTTON}
          >
            {words.autoComplete}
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
            {t.conflicts.page.checkAgain}
          </button>
        )}
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'overview' }}
          className={SECONDARY_BUTTON}
        >
          {words.overview}
        </PullRequestLink>
      </div>
      {state === 'ready' && <p className="text-xs text-muted">{words.mergeTypes}</p>}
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
  const t = useT()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  /** The last refusal; its words are read while rendering (they follow the language). */
  const [problem, setProblem] = useState<{ conflictId: number; text: () => string } | null>(null)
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
    return described.kind === 'sign-in' ? messages().conflicts.save.signIn : described.message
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
        // Read the list again: the sidebar shows what Azure DevOps stored, not only the answer.
        void queryClient.invalidateQueries({ queryKey: listKey, exact: true })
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
          text: () => messages().conflicts.save.gone,
        })
        void queryClient.invalidateQueries({ queryKey: conflictKeys.all(scope) })
        return
      case 'failed':
        setProblem({
          conflictId: conflict.conflictId,
          text: () =>
            failureText(outcome, { method: credentialMethod(scope.organization), describe }),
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
            {t.conflicts.save.replaceTitle(confirm.by)}
          </h2>
          <p className="text-[13px] text-muted">
            {t.conflicts.save.replaceBody(
              confirm.by,
              fileName(confirm.conflict.path).name,
              confirm.date === null ? null : ago(confirm.date),
              <span className="font-mono">{names.target}</span>,
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className={SECONDARY_BUTTON}>
              {t.conflicts.save.keepTheirs}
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
              {t.conflicts.save.replace}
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
      problem: problem?.conflictId === conflict.conflictId ? problem.text() : null,
      run: (resolution) => void run(conflict, resolution, false),
    }),
  }
}
