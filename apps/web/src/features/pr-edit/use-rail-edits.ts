// Labels and work item links from the Overview's side rail (Plan 020). Nothing is shown as
// done before Azure DevOps says so: a row reads "Adding…" / "Removing…" until the list was
// read again. One write per label or work item at a time, sent once.
import {
  addPullRequestLabel,
  linkWorkItem,
  type PullRequest,
  removePullRequestLabel,
  unlinkWorkItem,
} from '@azdiffs/azure-devops'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { clientFor } from '../../lib/azure-devops.ts'
import { type LinkedWorkItems, type OverviewScope, overviewKeys } from '../pr-overview/queries.ts'
import { type PullRequestLocation, pullRequestKeys } from '../pull-request/queries.ts'
import { credentialMethod } from '../session/session.ts'
import { describeEditError, describeWorkItemWriteError } from './write-problems.ts'

/** Worded when shown, so a language change words it again. */
export type EditProblem = (() => string) | null

/** Adds the key to the set unless it is there; answers whether it was added. */
function claim<T>(set: Set<T>, key: T): boolean {
  if (set.has(key)) return false
  set.add(key)
  return true
}

export interface PendingLabel {
  kind: 'adding' | 'removing'
  /** As typed. */
  name: string
}

export interface LabelEdits {
  /** Lower-cased label name → what is in flight for it. */
  pending: ReadonlyMap<string, PendingLabel>
  problem: EditProblem
  /** 'duplicate': already on the pull request (compared without case); nothing sent. */
  add(name: string): 'sent' | 'duplicate' | 'empty' | 'busy'
  remove(name: string): void
  dismiss(): void
}

export function useLabelEdits(
  location: PullRequestLocation,
  scope: OverviewScope,
  pullRequest: PullRequest,
): LabelEdits {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<ReadonlyMap<string, PendingLabel>>(new Map())
  const [problem, setProblem] = useState<EditProblem>(null)
  const inFlight = useRef(new Set<string>())
  const repository = pullRequest.repository.name

  const run = useCallback(
    (name: string, kind: 'adding' | 'removing') => {
      const id = name.toLowerCase()
      if (!claim(inFlight.current, id)) return false
      setProblem(null)
      setPending((map) => new Map(map).set(id, { kind, name }))
      const target = {
        project: scope.project,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
        name,
      }
      const client = clientFor(location.organization)
      const write =
        kind === 'adding'
          ? addPullRequestLabel(client, target)
          : removePullRequestLabel(client, target)
      void write
        .then(
          // The chip changes when the pull request was read again.
          () => queryClient.invalidateQueries({ queryKey: pullRequestKeys.detail(location) }),
          (error: unknown) => {
            const method = credentialMethod(location.organization)
            setProblem(() => () => describeEditError(error, { repository, method }))
          },
        )
        .finally(() => {
          inFlight.current.delete(id)
          setPending((map) => {
            const next = new Map(map)
            next.delete(id)
            return next
          })
        })
      return true
    },
    [location, scope, repository, queryClient],
  )

  return {
    pending,
    problem,
    add(raw) {
      const name = raw.trim()
      if (name.length === 0) return 'empty'
      const lower = name.toLowerCase()
      if (pullRequest.labels.some((label) => label.toLowerCase() === lower)) return 'duplicate'
      return run(name, 'adding') ? 'sent' : 'busy'
    },
    remove(name) {
      run(name, 'removing')
    },
    dismiss: () => setProblem(null),
  }
}

export interface WorkItemEdits {
  pending: ReadonlyMap<number, 'linking' | 'unlinking'>
  problem: EditProblem
  link(id: number): void
  unlink(id: number): void
}

export function useWorkItemEdits(
  location: PullRequestLocation,
  scope: OverviewScope,
  pullRequest: PullRequest,
): WorkItemEdits {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<ReadonlyMap<number, 'linking' | 'unlinking'>>(new Map())
  const [problem, setProblem] = useState<EditProblem>(null)
  const inFlight = useRef(new Set<number>())
  const repository = pullRequest.repository.name
  const key = overviewKeys.workItems(scope)

  const run = (workItemId: number, kind: 'linking' | 'unlinking') => {
    if (!claim(inFlight.current, workItemId)) return
    setProblem(null)
    setPending((map) => new Map(map).set(workItemId, kind))
    // A refusal here says nothing about the sign-in (decision 14): keep the session.
    const client = clientFor(location.organization, { keepSessionOnUnauthorized: true })
    const target = {
      workItemId,
      projectId: scope.projectId,
      repositoryId: scope.repositoryId,
      pullRequestId: scope.pullRequestId,
    }
    const write = kind === 'linking' ? linkWorkItem(client, target) : unlinkWorkItem(client, target)
    const settle = async (error: unknown | null) => {
      // The list says what happened: an "already linked" refusal is a success, decided by
      // reading, never by the error's words (Azure DevOps words them in the user's language).
      await queryClient.invalidateQueries({ queryKey: key })
      if (error === null) return
      const linked = queryClient.getQueryData<LinkedWorkItems>(key)?.ids.includes(workItemId)
      if (linked === (kind === 'linking')) return
      const method = credentialMethod(location.organization)
      setProblem(() => () => describeWorkItemWriteError(error, { repository, method }))
    }
    void write
      .then(
        () => settle(null),
        (error: unknown) => settle(error),
      )
      .finally(() => {
        inFlight.current.delete(workItemId)
        setPending((map) => {
          const next = new Map(map)
          next.delete(workItemId)
          return next
        })
      })
  }

  return {
    pending,
    problem,
    link: (id) => run(id, 'linking'),
    unlink: (id) => run(id, 'unlinking'),
  }
}
