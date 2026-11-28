// What suggestions need from the Files view: the new-side text of anchored lines (to
// pre-fill "Suggest change" and to show the before/after), whether the viewer may apply
// one now, and the apply action itself with its per-comment state. Outside the Files view
// (the Overview, commit diffs) there is no provider: suggestions show as text only.
import {
  type CommentThread,
  getBranchHead,
  getItemBytesAtCommit,
  type Iteration,
  isAzureDevOpsError,
  type PullRequest,
  pullRequestWebUrl,
  pushFileEdit,
} from '@azdiffs/azure-devops'
import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import { messages } from '../../i18n/index.ts'
import { clientFor } from '../../lib/azure-devops.ts'
import { type FilesScope, filesKeys } from '../pr-files/queries.ts'
import type { DiffSide } from '../pr-files/thread-anchors.ts'
import { pullRequestKeys } from '../pull-request/queries.ts'
import { isSessionError } from '../session/session-error.ts'
import { type ApplyProblem, runApplySuggestion } from './apply-suggestion.ts'
import type { ReviewController } from './review-controller.tsx'

export type ApplyState =
  | { phase: 'busy' }
  | { phase: 'done'; commitId: string; url: string }
  /** Worded while rendering, through `SuggestionEnvironment.explain`. */
  | { phase: 'error'; problem: ApplyProblem; pushed: boolean }

/** Why the author cannot apply a suggestion now (worded while rendering). */
export type BlockedReason =
  | { kind: 'inactive'; status: string }
  | { kind: 'loading' }
  | { kind: 'newer' }
  | { kind: 'since' }

/** A failed apply in words; `signIn`: the error to show as the sign-in state instead. */
export interface ApplyProblemText {
  message: string
  signIn: unknown | null
}

export interface ApplyRequest {
  /** One per comment: `${threadId}:${commentId}`. */
  key: string
  thread: CommentThread
  /** Display path (no leading `/`). */
  path: string
  startLine: number
  endLine: number
  original: readonly string[]
  suggestion: readonly string[]
  message: string
  resolve: boolean
}

export interface SuggestionEnvironment {
  /** The current new-side text of lines `start..end` of a file in the diff; null when unknown. */
  newSideLines(path: string, startLine: number, endLine: number): string[] | null
  /** The signed-in user created the pull request (only they apply suggestions). */
  viewerIsAuthor: boolean
  /** Why the author cannot apply now; null when they can. */
  blocked: BlockedReason | null
  organization: string
  pullRequestId: number
  /** The source branch, without `refs/heads/`. */
  branch: string
  /** The pull request in Azure DevOps (for comments azdiffs cannot apply). */
  pullRequestUrl: string
  state(key: string): ApplyState | undefined
  /** A failed apply in the page's language (call it while rendering). */
  explain(problem: ApplyProblem, pushed: boolean): ApplyProblemText
  subscribe(listener: () => void): () => void
  /** Runs the apply flow once; a second call for a key in flight is ignored. */
  apply(request: ApplyRequest): void
  clear(key: string): void
}

const SuggestionContext = createContext<SuggestionEnvironment | null>(null)

export function SuggestionProvider({
  value,
  children,
}: {
  value: SuggestionEnvironment
  children: ReactNode
}) {
  return <SuggestionContext.Provider value={value}>{children}</SuggestionContext.Provider>
}

export function useSuggestions(): SuggestionEnvironment | null {
  return useContext(SuggestionContext)
}

const NOTHING = () => undefined
const NO_SUBSCRIBE = () => () => {}

/** The apply state of one comment (re-renders when it changes). */
export function useApplyState(
  environment: SuggestionEnvironment | null,
  key: string,
): ApplyState | undefined {
  return useSyncExternalStore(
    environment?.subscribe ?? NO_SUBSCRIBE,
    environment === null ? NOTHING : () => environment.state(key),
  )
}

export function commitWebUrl(
  location: { organization: string; project: string; repository: string },
  commitId: string,
): string {
  const parts = [location.organization, location.project, '_git', location.repository, 'commit']
  return `https://dev.azure.com/${parts.map(encodeURIComponent).join('/')}/${commitId}`
}

export interface SuggestionEnvironmentInput {
  scope: FilesScope
  /** Names for URLs and the pull request query. */
  location: { organization: string; project: string; repository: string; pullRequestId: number }
  pullRequest: PullRequest
  /** The latest iteration (the right side of the diff); null while loading. */
  latest: Iteration | null
  /** "Since update k" on screen. */
  since: number | null
  lineText(path: string, side: DiffSide, line: number): string | null
  review: ReviewController
}

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** What decides whether applying is blocked, as plain values (stable between renders). */
interface BlockFacts {
  status: string
  head: string | null
  mergeSource: string | null
  since: number | null
}

function blockFacts(input: SuggestionEnvironmentInput): BlockFacts {
  return {
    status: input.pullRequest.status,
    head: input.latest?.sourceCommit ?? null,
    mergeSource: input.pullRequest.lastMergeSourceCommit,
    since: input.since,
  }
}

function blockedReason({ status, head, mergeSource, since }: BlockFacts): BlockedReason | null {
  if (status !== 'active') return { kind: 'inactive', status }
  if (head === null) return { kind: 'loading' }
  if (mergeSource !== null && !sameId(mergeSource, head)) return { kind: 'newer' }
  if (since !== null) return { kind: 'since' }
  return null
}

/** The blocked reason in the page's language (call it while rendering). */
export function blockedText(reason: BlockedReason): string {
  const words = messages().review.blocked
  return reason.kind === 'inactive' ? words.inactive(reason.status) : words[reason.kind]
}

export function useSuggestionEnvironment(input: SuggestionEnvironmentInput): SuggestionEnvironment {
  const queryClient = useQueryClient()
  const latestInput = useRef(input)
  latestInput.current = input
  const store = useMemo(() => {
    const states = new Map<string, ApplyState>()
    const listeners = new Set<() => void>()
    return {
      get: (key: string) => states.get(key),
      set(key: string, state: ApplyState | null) {
        if (state === null) states.delete(key)
        else states.set(key, state)
        for (const listener of listeners) listener()
      },
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
  }, [])
  // Keys with a run in flight: refused synchronously, before any state update renders.
  const inFlight = useRef(new Set<string>())

  const { pullRequest, review, scope, location } = input
  const me = review.me
  const viewerIsAuthor = me !== null && sameId(me.id, pullRequest.author.id)
  const facts = blockFacts(input)
  const { status, mergeSource, since } = facts
  const latestHead = facts.head
  const blocked = useMemo(
    () => blockedReason({ status, head: latestHead, mergeSource, since }),
    [status, latestHead, mergeSource, since],
  )

  return useMemo<SuggestionEnvironment>(() => {
    const explain = (problem: ApplyProblem, pushed: boolean): ApplyProblemText => {
      const branch = pullRequest.sourceBranch
      const words = messages().review.suggestion
      const text = (message: string): ApplyProblemText => ({ message, signIn: null })
      switch (problem.kind) {
        case 'stale':
          return text(words.stale(branch))
        case 'branch-gone':
          return text(words.branchGone(branch))
        case 'lines-changed':
          return text(words.linesChanged)
        case 'not-text':
          return text(words.notText)
        case 'failed': {
          const { error } = problem
          if (isSessionError(error) || isAzureDevOpsError(error, 'unauthorized')) {
            return { message: '', signIn: error }
          }
          if (pushed && isAzureDevOpsError(error, 'network')) return text(words.mayHaveLanded)
          const described = review.describe(error)
          return {
            message: described.kind === 'message' ? described.message : '',
            signIn: described.kind === 'sign-in' ? error : null,
          }
        }
      }
    }

    const refresh = (includeThreads: boolean) => {
      void queryClient.invalidateQueries({
        queryKey: pullRequestKeys.detail(location),
      })
      void queryClient.invalidateQueries({ queryKey: filesKeys.iterations(scope) })
      if (includeThreads)
        void queryClient.invalidateQueries({ queryKey: filesKeys.allThreads(scope) })
    }

    return {
      newSideLines(path, startLine, endLine) {
        if (startLine < 1 || endLine < startLine) return null
        const lines: string[] = []
        for (let line = startLine; line <= endLine; line++) {
          const text = latestInput.current.lineText(path, 'additions', line)
          if (text === null) return null
          lines.push(text)
        }
        return lines
      },
      viewerIsAuthor,
      blocked,
      organization: scope.organization,
      pullRequestId: pullRequest.pullRequestId,
      branch: pullRequest.sourceBranch,
      pullRequestUrl: pullRequestWebUrl(location),
      state: store.get,
      explain,
      subscribe: store.subscribe,
      clear: (key) => {
        if (!inFlight.current.has(key)) store.set(key, null)
      },
      apply(request) {
        const current = latestInput.current
        const head = current.latest?.sourceCommit ?? null
        if (
          inFlight.current.has(request.key) ||
          blockedReason(blockFacts(current)) !== null ||
          head === null
        )
          return
        if (store.get(request.key)?.phase === 'done') return
        inFlight.current.add(request.key)
        store.set(request.key, { phase: 'busy' })
        const client = clientFor(scope.organization)
        const repository = { project: scope.project, repositoryId: scope.repositoryId }
        const repositoryPath = `/${request.path.replace(/^\/+/, '')}`
        void runApplySuggestion(
          {
            branchHead: () =>
              getBranchHead(client, { ...repository, branch: pullRequest.sourceRefName }),
            readFile: async (commitId) =>
              new Uint8Array(
                (
                  await getItemBytesAtCommit(client, {
                    ...repository,
                    path: repositoryPath,
                    commitId,
                  })
                ).bytes,
              ),
            push: (change) =>
              pushFileEdit(client, {
                ...repository,
                branch: pullRequest.sourceRefName,
                path: repositoryPath,
                ...change,
              }),
          },
          {
            path: repositoryPath,
            startLine: request.startLine,
            endLine: request.endLine,
            original: request.original,
            suggestion: request.suggestion,
            expectedHead: head,
            message: request.message,
          },
        )
          .then((outcome) => {
            if (outcome.ok) {
              store.set(request.key, {
                phase: 'done',
                commitId: outcome.commitId,
                url: commitWebUrl(location, outcome.commitId),
              })
              const resolving = request.resolve && request.thread.status !== 'fixed'
              if (resolving) review.setStatus(request.thread, 'fixed')
              // The status write refreshes the threads once it settles.
              refresh(!resolving)
              return
            }
            store.set(request.key, {
              phase: 'error',
              problem: outcome.problem,
              pushed: outcome.pushed,
            })
            if (outcome.pushed || outcome.problem.kind === 'stale') refresh(true)
          })
          .finally(() => {
            inFlight.current.delete(request.key)
          })
      },
    }
  }, [blocked, viewerIsAuthor, pullRequest, review, scope, location, store, queryClient])
}
